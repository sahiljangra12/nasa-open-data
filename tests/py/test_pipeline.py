import copy, datetime as dt, json, os, statistics
import pytest
from fakes import NOW, World, ago, cad_row, cme, event, exo_csv, flr, gistemp_csv, gst, Z
from atlas import run as R, sources as S, validate as V
from atlas.http import FetchError


@pytest.fixture
def w(monkeypatch):
    world = World()
    monkeypatch.setattr(S, "fetch", world)
    return world


@pytest.fixture
def go(w, tmp_path):
    d = str(tmp_path / "data")
    f = lambda now=NOW, **k: R.run(d, now=now, **k)
    f.load = lambda n: json.load(open(f"{d}/{n}.json"))
    f.dir = d
    return f


def test_healthy_run_publishes_everything(go):
    status, man = go()
    assert set(status.values()) == {"ok"}
    assert set(status) == set(R.CATALOG)
    for e in man.values():
        for k in ("source", "url", "retrieved", "checked", "sha256", "transform", "latest", "cadence", "units", "expect"):
            assert e.get(k) is not None, (e["title"], k)


def test_old_keys_still_present(go):
    go()
    g, c, f, x, d, s = (go.load(n) for n in ("gistemp", "closeapproach", "fireballs", "exoplanets", "donki", "snapshot"))
    assert {"source", "baseline", "annual", "monthly", "_updated"} <= set(g)
    assert {"name", "des", "date", "au", "ld", "v", "h", "diam_km"} <= set(c["rows"][0]) and {"window_days", "max_ld"} <= set(c)
    assert {"date", "lat", "lon", "e", "kt", "alt", "vel"} <= set(f["rows"][0])
    assert x["cols"][:8] == ["pl_name", "disc_year", "discoverymethod", "pl_rade", "pl_bmasse", "pl_orbper", "sy_dist", "pl_eqt"] and x["count"] == len(x["rows"])
    assert {"t", "cls", "loc", "link"} <= set(d["flr"][0]) and {"t", "speed", "type", "link"} <= set(d["cme"][0]) and {"t", "kp", "link"} <= set(d["gst"][0])
    assert {"updated", "exoplanets", "apod", "donki"} <= set(s)


# ---- one source failing must not touch the others, nor its own last good file
@pytest.mark.parametrize("part,name", [("gistemp", "gistemp"), ("cad.api", "closeapproach"), ("fireball", "fireballs"), ("TAP/sync", "exoplanets"), ("eonet", "eonet"), ("DONKI-API", "donki"), ("swpc", "swpc")])
@pytest.mark.parametrize("err", [FetchError("HTTP 429", 429), FetchError("HTTP 500", 500), FetchError("TimeoutError: timed out"), b"{not json", b"", b"[]", b"{}"], ids=["429", "500", "timeout", "malformed", "blank", "empty-list", "empty-object"])
def test_failure_keeps_last_good(go, w, part, name, err):
    go()
    before = {n: go.load(n) for n in R.CATALOG}
    w.fail = {part: err}
    later = NOW + dt.timedelta(hours=13)
    status, man = go(now=later)
    others = [k for k in status if k != name]
    assert all(status[k] == "ok" for k in others), status
    after = go.load(name)
    strip = lambda o: {k: v for k, v in o.items() if not k.endswith("_stale") and k != "_updated"}
    if name == "donki" and err == b"[]":           # a valid, empty answer: busy CME feed refused, quiet feeds believed
        assert "cme" in status[name] and after["cme"] == before[name]["cme"] and after["gst"] == []
        return
    if name == "swpc" and err == b"[]":
        assert after["kp"] == before[name]["kp"]
        return
    assert status[name].startswith("error") and man[name]["ok"] is False and man[name]["error"]
    assert strip(after) == strip(before[name])
    assert man[name]["retrieved"] == R.stamp(NOW) and man[name]["checked"] == R.stamp(later)   # not marked as refreshed


def test_total_outage(go, w, monkeypatch):
    go()
    before = go.load("gistemp")
    w.fail = {"http": FetchError("network down")}
    status, _ = go(now=NOW + dt.timedelta(days=2))
    assert all(v.startswith("error") for v in status.values()) and go.load("gistemp") == before


def test_first_run_outage_invents_nothing(go, w):
    w.fail = {"http": FetchError("network down")}
    status, man = go()
    assert not os.path.exists(go.dir + "/donki.json") and man["donki"].get("retrieved") is None
    assert go.load("snapshot")["donki"] == {"flr": None, "cme": None, "gst": None}


def test_recovery_after_failure(go, w):
    go(); w.fail = {"DONKI": FetchError("down")}
    _, m = go(now=NOW + dt.timedelta(hours=1)); assert m["donki"]["failures"] == 1
    _, m = go(now=NOW + dt.timedelta(hours=2)); assert m["donki"]["failures"] == 2
    w.fail = {}
    s, m = go(now=NOW + dt.timedelta(hours=3)); assert s["donki"] == "ok" and m["donki"]["failures"] == 0 and "error" not in m["donki"]


def test_interrupted_write_leaves_old_file(go, monkeypatch):
    go()
    before = go.load("fireballs")
    monkeypatch.setattr(R.os, "replace", lambda *a: (_ for _ in ()).throw(OSError("disk full")))
    with pytest.raises(OSError):
        R.write(go.dir + "/fireballs.json", {"rows": []})
    assert go.load("fireballs") == before


def test_unchanged_download_does_not_rewrite(go):
    go(); a = go.load("fireballs")["_updated"]
    _, m = go(now=NOW + dt.timedelta(hours=8))
    assert go.load("fireballs")["_updated"] == a and m["fireballs"]["retrieved"] > a


def test_conditional_request_304(go, w):
    w.gis_etag = '"abc"'
    go()
    s, m = go(now=NOW + dt.timedelta(hours=7))
    assert s["gistemp"] == "ok" and m["gistemp"]["retrieved"] == R.stamp(NOW + dt.timedelta(hours=7)) and m["gistemp"]["latest"] == "2026-11"


def test_slow_sources_are_not_redownloaded(go, w):
    go(); w.calls.clear(); go(now=NOW + dt.timedelta(hours=1))
    assert not any("TAP" in c or "gistemp" in c for c in w.calls) and any("DONKI" in c for c in w.calls)


# ---- temperature
def test_gistemp_incomplete_year_is_not_annual(go):
    go(); g = go.load("gistemp")
    assert g["annual"][-1][0] == 2025 and g["monthly"][-1][0] == "2026-11"


def test_gistemp_annual_with_missing_month_dropped(go, w):
    w.gis = gistemp_csv(tweak=lambda s: s.replace("2025,.90,", "2025,***,"))
    _, m = go()
    assert go.load("gistemp")["annual"][-1][0] == 2024
    assert any(c["result"] == "warn" and "complete years" in c["check"] for c in m["gistemp"]["validation"])


def test_gistemp_wrong_baseline_rejected(go, w):
    w.gis = "\n".join(l.replace(",.00", ",.30").replace(",0.00", ",0.30") for l in gistemp_csv().split("\n"))
    s, _ = go(); assert "baseline" in s["gistemp"]


def test_gistemp_revision_is_recorded(go, w):
    go(); w.gis = gistemp_csv(tweak=lambda s: s.replace("2025,.90,", "2025,.95,"))
    go(now=NOW + dt.timedelta(hours=7))
    assert go.load("gistemp")["revision"] == {"months_changed": 1, "largest_change_C": 0.05}


def test_gistemp_shrinking_record_rejected(go, w):
    go(); w.gis = gistemp_csv(last=2020, months=12)
    s, _ = go(now=NOW + dt.timedelta(hours=7)); assert "reduced" in s["gistemp"]


def test_missing_is_never_zero():
    assert V.num("***") is None and V.num("") is None and V.num(None) is None and V.num("0") == 0.0
    for bad in ("nan", "inf"):
        with pytest.raises(ValueError):
            V.num(bad)


# ---- asteroids
def test_tdb_to_utc():
    # J2000.0 is 2000-01-01 12:00:00 TDB; with today's 37 leap seconds the offset is 69.184 s
    assert S.jd_to_utc("2451545.0") == "2000-01-01T11:58:51Z"
    # Apophis, JPL's own documented example: 2029-Apr-13 21:46 TDB
    assert S.jd_to_utc("2462240.407091595") == "2029-04-13T21:45:04Z"


def test_utc_day_rollover():
    assert S.jd_to_utc("2461403.5003472") == "2026-12-28T23:59:21Z"   # 00:00:30 TDB on the 29th is still the 28th in UTC


def test_lunar_distance_constant():
    assert S.LD_PER_AU == pytest.approx(389.1724, abs=1e-3)


def test_hazard_and_sentry_flags_come_from_jpl(go):
    go(); r = {x["des"]: x for x in go.load("closeapproach")["rows"]}
    assert r["2026 AB"]["pha"] is True and r["2026 AA"]["pha"] is False and r["2026 AC"]["sentry"] is True
    assert r["2026 AA"]["ld"] == round(.001 * S.LD_PER_AU, 2)


def test_flags_unknown_when_list_unavailable(go, w):
    w.fail = {"pha=true": FetchError("x"), "sentry": FetchError("x")}
    s, _ = go(); r = go.load("closeapproach")["rows"]
    assert s["closeapproach"] == "ok" and all(x["pha"] is None and x["sentry"] is None for x in r)


def test_same_object_twice_is_two_events_but_repeat_row_is_one(go, w):
    w.cad_rows += [cad_row("2026 AA", ago(days=-30), .03), copy.deepcopy(w.cad_rows[0])]
    _, m = go(); rows = go.load("closeapproach")["rows"]
    assert sum(r["des"] == "2026 AA" for r in rows) == 2 and m["closeapproach"]["duplicates"] == 1


def test_truncated_table_rejected():
    with pytest.raises(V.Rejected):
        S.cad_table({"signature": {}, "count": 5, "fields": ["a"], "data": [["1"]]})
    assert S.cad_table({"signature": {}, "count": 0}) == []


# ---- fireballs
def test_unlocated_fireballs_kept_apart(go):
    _, m = go(); f = go.load("fireballs")
    assert len(f["rows"]) == 2 and len(f["rows_unlocated"]) == 1 and m["fireballs"]["missing"]["location"] == 1
    assert f["rows"][0]["lat"] == -41.8 and f["rows"][0]["lon"] == -173.1


def test_extreme_but_real_event_is_kept_and_flagged(go, w):
    w.fire.append(["2026-10-10 00:00:00", "9e5", "9000", "1", "N", "1", "E", "150", "76"])
    _, m = go(); assert any(r["kt"] == 9000 for r in go.load("fireballs")["rows"]) and m["fireballs"]["review"]


def test_bad_coordinates_left_out_and_reported(go, w):
    w.fire += [["2026-10-10 00:00:00", "1", "1", "91", "N", "1", "E", None, None]] + [[f"2020-01-{d:02d} 00:00:00", "1", "1", "1", "N", "1", "E", None, None] for d in range(1, 29)] * 1
    w.fire += [[f"2021-{m:02d}-{d:02d} 00:00:00", "1", "1", "1", "N", "1", "E", None, None] for m in (1, 2) for d in range(1, 29)]
    _, m = go(); assert not any(abs(r["lat"]) > 90 for r in go.load("fireballs")["rows"]) and "out of range" in m["fireballs"]["review"][0]


# ---- exoplanets
def test_estimated_radius_and_mass_origin(go, w):
    w.exo = exo_csv(extra=['Q b,2026,Radial Velocity,12.0,300,400,5,,Q,2,Msini,"<a refstr=CALCULATED_VALUE href=/docs/pscp_calc.html>Calculated Value</a>",1'])
    w.exo_n = 5101
    _, m = go(); x = go.load("exoplanets"); q = dict(zip(x["cols"], next(r for r in x["rows"] if r[0] == "Q b")))
    assert q["rade_calc"] == 1 and q["mass_prov"] == "Msini" and q["controversial"] == 1 and q["pl_eqt"] is None
    assert not [c for c in m["exoplanets"]["validation"] if c["result"] != "pass"]


def test_repeated_planet_counted_once(go, w):
    w.exo = exo_csv(extra=[exo_csv().split("\n")[1]])
    _, m = go(); assert go.load("exoplanets")["count"] == 5100 and m["exoplanets"]["duplicates"] == 1


# ---- space weather
def test_donki_requests_stay_under_60_days(go, w):
    go()
    import urllib.parse as u
    spans = [dict(u.parse_qsl(u.urlsplit(c).query)) for c in w.calls if "DONKI-API" in c]
    assert all((dt.date.fromisoformat(p["endDate"]) - dt.date.fromisoformat(p["startDate"])).days < 60 for p in spans)
    days = sorted({p["startDate"] for p in spans}); assert days[0] == "2026-09-30" and max(p["endDate"] for p in spans) == "2026-12-29"


def test_one_feed_down(go, w):
    go(); w.fail = {"DONKI-API/get/FLR": FetchError("HTTP 503", 503)}
    s, m = go(now=NOW + dt.timedelta(hours=1)); d = go.load("donki")
    assert s["donki"].startswith("partial: flr") and d["flr_stale"] is True and len(d["flr"]) == 3 and "cme_stale" not in d
    assert m["donki"]["feeds"]["flr"]["ok"] is False and m["donki"]["feeds"]["cme"]["ok"] is True


def test_failed_feed_never_becomes_zero(go, w):
    w.fail = {"DONKI-API/get/FLR": FetchError("down")}
    go(); d = go.load("donki"); assert "flr" not in d and go.load("snapshot")["donki"]["flr"] is None


def test_quiet_sun_is_a_real_zero(go, w):
    w.flr = []; s, m = go(); assert go.load("donki")["flr"] == [] and s["donki"] == "ok" and m["donki"]["feeds"]["flr"]["valid"] == 0


def test_newest_version_of_an_event_wins(go, w):
    w.cme.append(cme(1, ago(days=3), 999.0, ver=2)); go()
    c = [r for r in go.load("donki")["cme"] if r["id"] == "C1"]; assert len(c) == 1 and c[0]["speed"] == 999.0


def test_cme_without_speed_is_missing_not_zero(go):
    _, m = go(); assert next(r for r in go.load("donki")["cme"] if r["id"] == "C99")["speed"] is None and m["donki"]["feeds"]["cme"]["missing"]["speed"] == 1


def test_storm_without_kp_is_missing(go, w):
    w.gst.append(gst(2, ago(days=1), [])); go(); assert go.load("donki")["gst"][-1]["kp"] is None


def test_out_of_order_records_sorted(go, w):
    w.cme.reverse(); go(); t = [r["t"] for r in go.load("donki")["cme"]]; assert t == sorted(t)


def test_kp_forecast_kept_apart_and_history_grows(go, w):
    go(); s = go.load("swpc"); n = len(s["kp"]); assert all(len(r) == 2 for r in s["kp"]) and all(r[2] == "predicted" for r in s["kp_forecast"])
    w.kp = [{"time_tag": "2026-12-29T09:00:00", "kp": 7.0, "observed": "observed"}]
    go(now=NOW + dt.timedelta(hours=3)); k = go.load("swpc")["kp"]; assert len(k) == n + 1 and k[-1] == ["2026-12-29T09:00Z", 7.0]


# ---- Earth events
def test_event_digest(go):
    _, m = go(); e = go.load("eonet"); r = {x[0]: dict(zip(e["cols"], x)) for x in e["rows"]}
    assert r["EONET_1"]["observations"] == 3 and r["EONET_1"]["closed"] is None and r["EONET_1"]["first"] < r["EONET_1"]["last"]
    assert r["EONET_2"]["categories"] == ["wildfires", "dustHaze"] and r["EONET_2"]["closed"]
    assert (r["EONET_3"]["lon"], r["EONET_3"]["lat"]) == (2.0, 1.0)      # mean of the ring without its closing vertex
    assert r["EONET_4"]["observations"] == 2                             # same instant twice is one observation


def test_incomplete_event_window_rejected(go, w, monkeypatch):
    go(); real = w.__call__
    w.events += [event(i, ["floods"], [5]) for i in range(10, 40)]
    monkeypatch.setattr(S, "fetch", lambda url, **k: World.__call__(w, url, **k) if "days=30" in url or "eonet" not in url else World()(url, **k))
    s, _ = go(now=NOW + dt.timedelta(hours=9)); assert "30-day request" in s["eonet"]


def test_reversed_coordinates_keep_the_event_without_a_position(go, w):
    e = event(77, ["floods"], [5]); e["geometry"] = [{"date": e["geometry"][0]["date"], "type": "Polygon", "coordinates": [[[17.6, -101.6], [17.7, -101.6], [17.7, -101.7], [17.6, -101.6]]]}]
    w.events.append(e); _, m = go(); r = next(x for x in go.load("eonet")["rows"] if x[0] == "EONET_77")
    assert r[7] is None and r[8] is None and m["eonet"]["missing"]["usable position"] == 1 and "EONET_77" in m["eonet"]["review"][0]


def test_one_record_per_line_is_the_same_json(go):
    go(); t = open(go.dir + "/eonet.json").read(); assert t.count("\n") > 5
    o = {"a": [], "b": [[1, None]], "c": "x\ny", "d": {"k": [1]}}; assert json.loads(R.by_line(o)) == o


def test_event_without_geometry_reported(go, w):
    w.events += [event(i, ["floods"], [5]) for i in range(10, 60)] + [{**event(99, ["floods"], [5]), "geometry": []}]
    s, m = go(); assert s["eonet"] == "ok" and any("EONET_99" in x for x in m["eonet"]["review"])


# ---- shared
def test_iso_and_leap_day():
    assert V.iso("2024-02-29") == "2024-02-29T00:00Z" and V.iso("2026-12-31T23:30:00-01:00") == "2027-01-01T00:30Z" and V.iso("2026-10-04 03:14:45") == "2026-10-04T03:14:45Z"
    with pytest.raises(ValueError):
        V.iso("2026-02-29")


def test_no_secret_in_output(go, w, monkeypatch, capsys):
    monkeypatch.setenv("NASA_API_KEY", "s3cr3tkey")
    w.fail = {"feed/apod": FetchError("x"), "planetary/apod": FetchError("HTTP 403 for https://api.nasa.gov/?api_key=s3cr3tkey")}
    go(); c = capsys.readouterr()
    assert "s3cr3tkey" not in c.out + c.err + "".join(open(f"{go.dir}/{f}").read() for f in os.listdir(go.dir))


def test_checksum_ignores_write_time():
    assert R.checksum({"a": 1, "_updated": "x"}) == R.checksum({"a": 1, "_updated": "y"}) != R.checksum({"a": 2})


def test_summary_mentions_failures(go, w):
    w.fail = {"cad.api": FetchError("HTTP 500")}; s, m = go(); assert "HTTP 500" in R.summary(s, m)
