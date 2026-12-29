"""One collector per dataset. Each returns (payload, Report, info) or raises.

payload keeps every key and row field that existed before version 2, so older consumers
still work; new fields are additions.
"""
import csv, datetime as dt, html, io, os, re, statistics, urllib.parse
import xml.etree.ElementTree as ET

from .http import FetchError, fetch
from .validate import Rejected, Report, coords_ok, dedupe, iso, num, shrink_check

MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
AU_KM, LD_KM = 149597870.7, 384400.0   # IAU 2012 au; lunar distance used by JPL CNEOS
LD_PER_AU = AU_KM / LD_KM
TDB_MINUS_UTC = 69.184                 # 32.184 s + 37 leap seconds (in force since 2017)


class Unchanged(Exception):
    """The source answered 304 Not Modified."""


def q(base, **params):
    return base + "?" + urllib.parse.urlencode(params)


# ------------------------------------------------------------------ global temperature
GISTEMP_URL = "https://data.giss.nasa.gov/gistemp/tabledata_v4/GLB.Ts+dSST.csv"


def parse_gistemp(text, rep):
    lines = text.splitlines()
    start = next((i for i, l in enumerate(lines) if l.startswith("Year,")), None)
    if start is None:
        raise Rejected("no 'Year,' header row in the GISTEMP table")
    rows = list(csv.DictReader(io.StringIO("\n".join(lines[start:]))))
    rep.check("expected columns", bool(rows) and set(MONTHS + ["Year", "J-D"]) <= set(rows[0]))
    rep.raise_if_failed()
    annual, monthly, missing = [], [], 0
    for r in rows:
        y, vals = int(r["Year"]), [num(r[m]) for m in MONTHS]
        monthly += [[f"{y}-{i + 1:02d}", v] for i, v in enumerate(vals) if v is not None]
        missing += vals.count(None)
        a = num(r["J-D"])
        if a is None:
            continue
        # a calendar year is complete only when all twelve months are present
        if None in vals:
            rep.check("annual value only for complete years", False, f"{y} has J-D but only {12 - vals.count(None)} months", "warn")
            continue
        annual.append([y, a])
        if abs(statistics.fmean(vals) - a) > 0.02:
            rep.flag(f"{y}: published annual {a} vs mean of months {statistics.fmean(vals):.3f}")
    return annual, monthly, missing


def gistemp(prev, now, cond):
    r = fetch(GISTEMP_URL, headers=cond)
    if r.not_modified:
        raise Unchanged
    rep = Report()
    annual, monthly, missing = parse_gistemp(r.text, rep)
    rep.records, rep.valid = len(monthly) + missing, len(monthly)
    rep.missing = {"months not yet published": missing}
    years = [y for y, _ in annual]
    rep.check("years consecutive from 1880", years == list(range(1880, 1880 + len(years))), years[:1] + years[-1:])
    ms = [m for m, _ in monthly]
    rep.check("months unique and in order", ms == sorted(set(ms)))
    rep.check("no month in the future", not ms or ms[-1] <= now.strftime("%Y-%m"), ms[-1:])
    rep.check("anomalies physically plausible", all(abs(v) < 4 for _, v in annual + monthly))
    base = [v for y, v in annual if 1951 <= y <= 1980]
    rep.check("1951-1980 mean is zero (baseline)", len(base) == 30 and abs(statistics.fmean(base)) < 0.02,
              f"mean {statistics.fmean(base):.3f}" if base else "no baseline years")
    old = dict(map(tuple, (prev or {}).get("monthly", [])))
    shrink_check(rep, len(monthly), len(old), 1.0, "months")
    diffs = [abs(v - old[m]) for m, v in monthly if m in old and v != old[m]]
    rep.check("revisions to past months are small", not diffs or max(diffs) <= 0.2, f"largest {max(diffs or [0]):.2f} °C", "warn")
    out = {"source": "NASA GISS Surface Temperature Analysis v4 (GISTEMP)", "baseline": "1951-1980",
           "annual": annual, "monthly": monthly,
           "revision": {"months_changed": len(diffs), "largest_change_C": round(max(diffs), 2) if diffs else 0} if old
           else (prev or {}).get("revision")}
    return out, rep, {"obs": [monthly[0][0], monthly[-1][0]], "headers": r.headers, "version": "GISTEMP v4"}


# ------------------------------------------------------------------ asteroid close approaches
def jd_to_utc(jd_tdb):
    """Close-approach time: JPL gives Julian date in TDB; clocks run on UTC, 69.184 s behind."""
    d = dt.datetime(2000, 1, 1, 12, tzinfo=dt.timezone.utc) + dt.timedelta(days=float(jd_tdb) - 2451545.0, seconds=-TDB_MINUS_UTC)
    return (d + dt.timedelta(microseconds=500000)).strftime("%Y-%m-%dT%H:%M:%SZ")


def cad_table(j):
    if "signature" not in j:
        raise Rejected("no API signature in the JPL answer")
    n = int(j.get("count", 0))
    rows = [dict(zip(j.get("fields", []), d)) for d in j.get("data", [])]
    if len(rows) != n:
        raise Rejected(f"count says {n}, received {len(rows)} rows")
    return rows


def closeapproach(prev, now, cond):
    base, today = "https://ssd-api.jpl.nasa.gov/cad.api", now.date()
    # one day of margin at each end: windows are cut exactly, in UTC, when the page is viewed
    p = {"date-min": str(today - dt.timedelta(days=31)), "date-max": str(today + dt.timedelta(days=62)),
         "dist-max": "0.05", "diameter": "true", "fullname": "true", "sort": "date"}
    j = fetch(q(base, **p)).json()
    rep, raw = Report(), cad_table(j)
    rep.check("API version 1.5", j["signature"].get("version") == "1.5", j["signature"].get("version"), "warn")
    pha = sentry = None
    try:
        pha = {r["des"] for r in cad_table(fetch(q(base, **p, pha="true")).json())}
    except (FetchError, Rejected) as e:
        rep.check("hazard-class list available", False, e, "warn")
    try:
        s = fetch("https://ssd-api.jpl.nasa.gov/sentry.api").json()
        if len(s.get("data", [])) != int(s.get("count", -1)):
            raise Rejected("Sentry count does not match its rows")
        sentry = {r["des"]: r for r in s["data"]}
    except (FetchError, Rejected) as e:
        rep.check("Sentry risk list available", False, e, "warn")
    rows = []
    for r in raw:
        try:
            au, lo, hi = num(r["dist"]), num(r["dist_min"]), num(r["dist_max"])
            row = {"name": (r.get("fullname") or r["des"]).strip(), "des": r["des"], "date": r["cd"], "au": au,
                   "ld": round(au * LD_PER_AU, 2), "v": round(num(r["v_rel"]), 2), "h": num(r.get("h")),
                   "diam_km": num(r.get("diameter")), "diam_sigma_km": num(r.get("diameter_sigma")),
                   "utc": jd_to_utc(r["jd"]), "jd_tdb": num(r["jd"]), "au_min": lo, "au_max": hi,
                   "t_sigma": (r.get("t_sigma_f") or "").strip() or None,
                   "pha": None if pha is None else r["des"] in pha,
                   "sentry": None if sentry is None else r["des"] in sentry}
        except (KeyError, TypeError, ValueError) as e:
            rep.flag(f"unreadable row {r.get('des')}: {e}")
            continue
        if not (0 < au <= 0.0501 and lo <= au * 1.000001 and hi >= au * 0.999999 and 0 < row["v"] < 75):
            rep.flag(f"{row['des']}: au {au}, range {lo}-{hi}, v {row['v']}")
        rows.append(row)
    rep.records = len(raw)
    rows, rep.duplicates = dedupe(rows, lambda r: (r["des"], round(r["jd_tdb"], 3)))
    rows.sort(key=lambda r: r["jd_tdb"])
    rep.valid = len(rows)
    rep.missing = {k: sum(r[k] is None for r in rows) for k in ("h", "diam_km", "t_sigma")}
    rep.check("rows readable", rep.valid + rep.duplicates >= 0.98 * rep.records, f"{rep.valid} of {rep.records}")
    rep.check("not empty", rep.valid > 0, "JPL lists passes within 0.05 au in every 90-day window")
    shrink_check(rep, rep.valid, len((prev or {}).get("rows", [])), 0.4)
    out = {"source": "JPL CNEOS close-approach data (cad.api)", "window_days": [-30, 60], "max_ld": round(0.05 * LD_PER_AU, 1),
           "time_note": "date is TDB as published by JPL; utc is converted (TDB - 69.184 s)",
           "sentry_listed": None if sentry is None else len(sentry), "rows": rows}
    return out, rep, {"obs": [rows[0]["utc"], rows[-1]["utc"]] if rows else None, "version": "cad.api " + str(j["signature"].get("version"))}


# ------------------------------------------------------------------ fireballs
def fireballs(prev, now, cond):
    j = fetch("https://ssd-api.jpl.nasa.gov/fireball.api").json()   # no filter: unlocated events count too
    rep, raw = Report(), cad_table(j)
    rows, unlocated = [], []
    for r in raw:
        try:
            lat, lon = num(r.get("lat")), num(r.get("lon"))
            row = {"date": r["date"], "e": num(r.get("energy")), "kt": num(r.get("impact-e")),
                   "alt": num(r.get("alt")), "vel": num(r.get("vel"))}
            iso(row["date"])
        except (KeyError, ValueError, TypeError) as e:
            rep.flag(f"unreadable row {r}: {e}")
            continue
        if lat is not None and lon is not None and r.get("lat-dir") in ("N", "S") and r.get("lon-dir") in ("E", "W"):
            row = {"date": row["date"], "lat": lat if r["lat-dir"] == "N" else -lat,
                   "lon": lon if r["lon-dir"] == "E" else -lon, **{k: row[k] for k in ("e", "kt", "alt", "vel")}}
            if not coords_ok(row["lat"], row["lon"]):
                rep.flag(f"coordinates out of range: {row}")
                continue
            rows.append(row)
        else:
            unlocated.append(row)
        if (row["kt"] is not None and row["kt"] <= 0) or (row["vel"] is not None and not 5 <= row["vel"] <= 75) \
                or (row["alt"] is not None and not 0 < row["alt"] <= 120):
            rep.flag(f"unusual measurement: {row}")
    rep.records = len(raw)
    key = lambda r: (r["date"], r["e"], r.get("lat"), r.get("lon"))
    rows, d1 = dedupe(rows, key)
    unlocated, d2 = dedupe(unlocated, key)
    rep.duplicates, everything = d1 + d2, rows + unlocated
    rep.valid = len(everything)
    rep.missing = {"location": len(unlocated), **{k: sum(r[k] is None for r in everything) for k in ("e", "kt", "alt", "vel")}}
    rep.check("rows readable", rep.valid + rep.duplicates >= 0.98 * rep.records, f"{rep.valid} of {rep.records}")
    rep.check("not empty", bool(rows))
    ts = sorted(iso(r["date"]) for r in everything)
    rep.check("no event in the future", not ts or ts[-1] <= (now + dt.timedelta(days=1)).strftime("%Y-%m-%dT%H:%MZ"), ts[-1:])
    shrink_check(rep, len(rows), len((prev or {}).get("rows", [])), 0.98)
    rows.sort(key=lambda r: r["date"], reverse=True)
    unlocated.sort(key=lambda r: r["date"], reverse=True)
    return {"source": "JPL CNEOS fireball data (fireball.api)", "rows": rows, "rows_unlocated": unlocated}, rep, \
        {"obs": [ts[0], ts[-1]] if ts else None, "version": "fireball.api " + str(j["signature"].get("version"))}


# ------------------------------------------------------------------ exoplanets
TAP = "https://exoplanetarchive.ipac.caltech.edu/TAP/sync"
EXO_Q = ("select pl_name,disc_year,discoverymethod,pl_rade,pl_bmasse,pl_orbper,sy_dist,pl_eqt,"
         "hostname,sy_pnum,pl_bmassprov,pl_rade_reflink,pl_controv_flag from pscomppars")
EXO_COLS = ["pl_name", "disc_year", "discoverymethod", "pl_rade", "pl_bmasse", "pl_orbper", "sy_dist", "pl_eqt",
            "hostname", "sy_pnum", "mass_prov", "rade_calc", "controversial"]
PROV = {"Mass": "Mass", "Msini": "Msini", "Msin(i)/sin(i)": "Msin(i)/sin(i)", "M-R relationship": "M-R"}


def exoplanets(prev, now, cond):
    r = fetch(q(TAP, query=EXO_Q, format="csv"), timeout=180)
    if not r.text.startswith("pl_name"):
        raise Rejected("Exoplanet Archive did not return the expected CSV: " + r.text[:120])
    rep, raw, data = Report(), list(csv.DictReader(io.StringIO(r.text))), []
    rnd = lambda v: None if (x := num(v)) is None else round(x, 4)
    for p in raw:
        try:
            row = [p["pl_name"], int(p["disc_year"]) if p["disc_year"] else None, p["discoverymethod"],
                   rnd(p["pl_rade"]), rnd(p["pl_bmasse"]), rnd(p["pl_orbper"]), rnd(p["sy_dist"]), rnd(p["pl_eqt"]),
                   p["hostname"], int(num(p["sy_pnum"]) or 0) or None, PROV.get(p["pl_bmassprov"], p["pl_bmassprov"] or None),
                   # 1 = the archive estimated this radius from the mass; it was not measured
                   (1 if "CALCULATED" in p["pl_rade_reflink"].upper() else 0) if p["pl_rade"] else None,
                   int(num(p["pl_controv_flag"]) or 0)]
        except (KeyError, ValueError, TypeError) as e:
            rep.flag(f"unreadable row {p.get('pl_name')}: {e}")
            continue
        if any(v is not None and v <= 0 for v in row[3:7]) or not (row[1] is None or 1985 <= row[1] <= now.year + 1):
            rep.flag(f"unusual value: {row}")
        data.append(row)
    rep.records = len(raw)
    data, rep.duplicates = dedupe(data, lambda r: r[0])
    rep.valid = len(data)
    rep.missing = {c: sum(r[i] is None for r in data) for i, c in enumerate(EXO_COLS[:8])}
    rep.check("one row per planet", rep.duplicates == 0, f"{rep.duplicates} repeated names", "warn")
    rep.check("rows readable", rep.valid >= 0.99 * rep.records, f"{rep.valid} of {rep.records}")
    rep.check("not empty", rep.valid > 5000, f"{rep.valid} planets")
    shrink_check(rep, rep.valid, len((prev or {}).get("rows", [])), 0.99, "planets")
    published = None
    try:  # independent count from the archive's other table
        c = fetch(q(TAP, query="select count(distinct pl_name) as n,max(rowupdate) as u from ps where default_flag=1", format="json")).json()[0]
        published = c.get("u")
        rep.check("count agrees with the archive's Planetary Systems table", int(c["n"]) == rep.valid, f"{c['n']} there, {rep.valid} here", "warn")
    except (FetchError, KeyError, IndexError, TypeError, ValueError) as e:
        rep.check("independent count available", False, e, "warn")
    data.sort(key=lambda r: r[0])
    out = {"source": "NASA Exoplanet Archive, Planetary Systems Composite Parameters", "cols": EXO_COLS, "count": len(data), "rows": data}
    ys = [r[1] for r in data if r[1]]
    return out, rep, {"obs": [str(min(ys)), str(max(ys))] if ys else None, "published": published, "version": "pscomppars"}


# ------------------------------------------------------------------ space weather: DONKI
DONKI = "https://ccmc.gsfc.nasa.gov/DONKI-API/get/"   # moved from kauai.ccmc.gsfc.nasa.gov on 2026-09-30
DONKI_DAYS, DONKI_CHUNK = 90, 30                       # the API refuses ranges over 60 days
FLARE = re.compile(r"^[ABCMX]\d+(\.\d+)?$")


def donki_feed(kind, now):
    """All records of one kind for the window, in chunks, newest version of each event only."""
    end, start, rows = now.date(), now.date() - dt.timedelta(days=DONKI_DAYS), []
    s = start
    while s <= end:
        e = min(end, s + dt.timedelta(days=DONKI_CHUNK - 1))
        part = fetch(q(DONKI + kind, startDate=s, endDate=e)).json()
        if not isinstance(part, list):
            raise Rejected(f"{kind}: expected a list, got {type(part).__name__}")
        rows += part
        s = e + dt.timedelta(days=1)
    return rows


def norm_flr(r):
    if not FLARE.match(r["classType"]):
        raise ValueError(f"class {r['classType']!r}")
    return {"t": iso(r.get("peakTime") or r["beginTime"]), "cls": r["classType"], "loc": r.get("sourceLocation") or None,
            "link": r.get("link"), "id": r["flrID"], "begin": iso(r["beginTime"])}


def norm_cme(r):
    an = [a for a in (r.get("cmeAnalyses") or []) if num(a.get("speed")) is not None]
    best = next((a for a in an if a.get("isMostAccurate")), an[0] if an else {})
    return {"t": iso(r["startTime"]), "speed": num(best.get("speed")), "type": best.get("type"), "link": r.get("link"),
            "id": r["activityID"], "half": num(best.get("halfAngle")), "tech": best.get("measurementTechnique"), "cat": r.get("catalog")}


def norm_gst(r):
    ks = [[iso(k["observedTime"]), num(k["kpIndex"])] for k in (r.get("allKpIndex") or []) if num(k.get("kpIndex")) is not None]
    return {"t": iso(r["startTime"]), "kp": max((k for _, k in ks), default=None), "link": r.get("link"), "id": r["gstID"], "kps": ks}


FEEDS = {"FLR": (norm_flr, "flrID", 3), "CME": (norm_cme, "activityID", 20), "GST": (norm_gst, "gstID", 3)}


def donki_one(kind, prev_rows, now):
    norm, idk, suspicious = FEEDS[kind]
    raw, rep, rows = donki_feed(kind, now), Report(), []
    rep.records = len(raw)
    ver = lambda r: r.get("versionId") or 0
    raw, rep.duplicates = dedupe(raw, lambda r: r.get(idk) or repr(r), lambda a, b: ver(a) > ver(b))
    for r in raw:
        try:
            rows.append(norm(r))
        except (KeyError, ValueError, TypeError) as e:
            rep.flag(f"unreadable {kind} {r.get(idk)}: {e}")
    rows.sort(key=lambda r: r["t"])
    rep.valid = len(rows)
    rep.check("records readable", rep.valid + rep.duplicates >= 0.95 * rep.records, f"{rep.valid} of {rep.records}")
    rep.check("no event in the future", not rows or rows[-1]["t"] <= (now + dt.timedelta(hours=2)).strftime("%Y-%m-%dT%H:%MZ"), rows[-1:])
    # An empty answer can be real (a quiet Sun). It is refused only when the last good window was busy.
    live = [r for r in prev_rows or [] if r["t"] >= (now - dt.timedelta(days=DONKI_DAYS - 7)).strftime("%Y-%m-%dT%H:%MZ")]
    rep.check("not suddenly empty", bool(rows) or len(live) < suspicious, f"0 records but {len(live)} recent ones were known")
    if kind == "FLR":
        rep.missing = {"source location": sum(r["loc"] is None for r in rows)}
    elif kind == "CME":
        rep.missing = {"speed": sum(r["speed"] is None for r in rows)}
        [rep.flag(f"unusual CME speed {r['speed']} km/s: {r['id']}") for r in rows if r["speed"] is not None and not 50 <= r["speed"] <= 3500]
    else:
        rep.missing = {"Kp": sum(r["kp"] is None for r in rows)}
        rep.check("Kp between 0 and 9", all(r["kp"] is None or 0 <= r["kp"] <= 9 for r in rows))
    rep.raise_if_failed()
    return rows, rep


# ------------------------------------------------------------------ space weather: NOAA SWPC (supplementary)
SWPC = "https://services.swpc.noaa.gov/"
KEEP_DAYS = 92


def merge(old, new, now):
    """The products cover 7 days; keep what earlier runs saw so longer windows fill in. New values win."""
    cut = (now - dt.timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%dT%H:%MZ")
    return [v for k, v in sorted({**{r[0]: r for r in old or []}, **{r[0]: r for r in new}}.items()) if k >= cut]


def swpc_kp(prev, now):
    raw, rep, obs, fc = fetch(SWPC + "products/noaa-planetary-k-index-forecast.json").json(), Report(), [], []
    rep.check("list of records", isinstance(raw, list) and bool(raw) and isinstance(raw[0], dict))
    rep.raise_if_failed()
    for r in raw:
        try:
            t, kp, kind = iso(r["time_tag"]), num(r["kp"]), r["observed"]
            if kp is None or not 0 <= kp <= 9 or kind not in ("observed", "estimated", "predicted"):
                raise ValueError((kp, kind))
        except (KeyError, ValueError, TypeError) as e:
            rep.flag(f"unreadable Kp row {r}: {e}")
            continue
        (obs if kind == "observed" else fc).append([t, kp] if kind == "observed" else [t, kp, kind])
    rep.records, rep.valid = len(raw), len(obs) + len(fc)
    rep.check("records readable", rep.valid >= 0.95 * rep.records, f"{rep.valid} of {rep.records}")
    rep.check("contains observations", bool(obs))
    rep.raise_if_failed()
    return {"kp": merge((prev or {}).get("kp"), obs, now), "kp_forecast": fc}, rep


def swpc_flares(prev, now):
    raw, rep, rows = fetch(SWPC + "json/goes/primary/xray-flares-7-day.json").json(), Report(), []
    rep.check("list of records", isinstance(raw, list))
    rep.raise_if_failed()
    for r in raw:
        try:
            if not FLARE.match(r["max_class"]):
                raise ValueError(r["max_class"])
            rows.append([iso(r["max_time"]), r["max_class"]])
        except (KeyError, ValueError, TypeError) as e:
            rep.flag(f"unreadable flare {r.get('time_tag')}: {e}")
    rep.records, rep.valid = len(raw), len(rows)
    rep.check("records readable", rep.valid >= 0.95 * rep.records, f"{rep.valid} of {rep.records}")
    rep.raise_if_failed()
    kept = merge((prev or {}).get("flares"), rows, now)
    since = min(filter(None, [(prev or {}).get("flares_since"), (now - dt.timedelta(days=7)).strftime("%Y-%m-%dT%H:%MZ")]))
    return {"flares": kept, "flares_since": max(since, (now - dt.timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%dT%H:%MZ"))}, rep


# ------------------------------------------------------------------ Earth events
EONET = "https://eonet.gsfc.nasa.gov/api/v3/events"
EONET_COLS = ["id", "title", "categories", "closed", "first", "last", "observations", "lon", "lat", "source_url"]


def point(g):
    """One marker position (lon, lat): the point itself, or the mean vertex of a polygon's outer ring."""
    c = g["coordinates"]
    if g["type"] == "Point":
        lon, lat = c
    else:
        while isinstance(c[0][0], list):
            c = c[0]
        ring = c[:-1] if len(c) > 1 and c[0] == c[-1] else c
        lon, lat = statistics.fmean(p[0] for p in ring), statistics.fmean(p[1] for p in ring)
    lon = (lon + 180) % 360 - 180 if not -180 <= lon <= 180 else lon
    if not coords_ok(lat, lon):
        raise ValueError(f"coordinates {lat}, {lon}")
    return round(lon, 3), round(lat, 3)


def event_row(e, rep=None):
    gs = sorted(({"d": iso(g["date"]), "g": g} for g in e["geometry"]), key=lambda x: x["d"])
    if not gs:
        raise ValueError("no geometry")
    try:
        lon, lat = point(gs[-1]["g"])
    except (ValueError, KeyError, TypeError, IndexError) as ex:
        # EONET lists some outlines as latitude, longitude. Not corrected by guesswork: no position, and flagged.
        lon = lat = None
        if rep:
            rep.flag(f"{e['id']} has an impossible position: {ex}")
    src = next((s.get("url") for s in e.get("sources") or [] if s.get("url")), None)
    return [e["id"], e["title"].strip(), [c["id"] for c in e["categories"]], iso(e["closed"]) if e.get("closed") else None,
            gs[0]["d"], gs[-1]["d"], len({g["d"] for g in gs}), lon, lat, src]


def eonet(prev, now, cond):
    get = lambda **k: fetch(q(EONET, **k), timeout=180).json()
    j = get(status="all", days=365)
    raw, rep, rows = j.get("events"), Report(), []
    rep.check("event list present", isinstance(raw, list) and bool(raw))
    rep.raise_if_failed()
    for e in raw:
        try:
            rows.append(event_row(e, rep))
        except (KeyError, ValueError, TypeError, IndexError) as ex:
            rep.flag(f"unreadable event {e.get('id')}: {ex}")
    rep.records = len(raw)
    rows, rep.duplicates = dedupe(rows, lambda r: r[0])
    rep.valid = len(rows)
    rep.missing = {"category": sum(not r[2] for r in rows), "source link": sum(not r[9] for r in rows), "usable position": sum(r[7] is None for r in rows)}
    rep.check("events readable", rep.valid + rep.duplicates >= 0.97 * rep.records, f"{rep.valid} of {rep.records}")
    bad = [r[0] for r in rows if r[4] > r[5]]
    rep.check("observations in time order", not bad, bad[:3])
    shrink_check(rep, rep.valid, len((prev or {}).get("rows", [])), 0.6, "events")
    # EONET documents no paging and reports no total, so test completeness with a second, narrower request
    try:
        recent, have = {e["id"] for e in get(status="all", days=30).get("events", [])}, {r[0] for r in rows}
        rep.check("30-day request is contained in the 12-month one", len(recent - have) <= max(3, 0.02 * len(recent)), f"{len(recent - have)} of {len(recent)} missing")
    except FetchError as ex:
        rep.check("completeness cross-check available", False, ex, "warn")
    try:
        titles = {c["id"]: c["title"] for c in fetch("https://eonet.gsfc.nasa.gov/api/v3/categories").json()["categories"]}
    except (FetchError, KeyError) as ex:
        titles = (prev or {}).get("category_titles") or {c["id"]: c["title"] for e in raw for c in e.get("categories", [])}
        rep.check("category list available", False, ex, "warn")
    rows.sort(key=lambda r: (len(r[0]), r[0]))   # fixed order, so git stores only what changed
    out = {"source": "NASA EONET v3", "days": 365, "cols": EONET_COLS, "category_titles": titles, "rows": rows}
    return out, rep, {"obs": [min(r[4] for r in rows), max(r[5] for r in rows)], "version": "EONET API v3"}


# ------------------------------------------------------------------ Astronomy Picture of the Day
def _clean(t):
    t = re.sub(r"<br\s*/?>", " ", re.sub(r"<(?!br)[^>]+>", "", t or ""))
    return re.sub(r"\s+", " ", html.unescape(t)).strip()


def parse_apod(xml, today):
    ns = {"apod": "https://science.nasa.gov/apod/", "content": "http://purl.org/rss/1.0/modules/content/"}
    it = ET.fromstring(xml).find("channel/item")
    if it is None:
        raise Rejected("APOD feed has no items")
    g = lambda tag: (it.findtext(tag, default="", namespaces=ns) or "").strip()
    hd, body = g("apod:hdurl"), g("content:encoded")
    vid = re.search(r'<iframe[^>]+src="([^"]*(?:youtube|vimeo)[^"]*)"', body, re.I)
    og = re.search(r'property="og:image" content="([^"]+)"', body)
    exp = re.sub(r"^Explanation:\s*", "", _clean(g("apod:explanation") or g("description")))
    exp = re.split(r"\s*Tomorrow's picture:", exp)[0].strip()
    pub = dt.datetime.strptime(g("pubDate")[:16], "%a, %d %b %Y").date() if g("pubDate") else today
    if vid:
        media, url, thumb = "video", vid.group(1), html.unescape(og.group(1)) if og else None
    else:
        media, thumb = "image", None
        url = (hd.replace("/content/dam/", "/dynamicimage/assets/") + "?w=1600&fit=clip") if "/content/dam/" in hd else (html.unescape(og.group(1)) if og else hd)
    if not url:
        raise Rejected("APOD feed item has no media")
    return {"title": g("title"), "date": str(pub), "explanation": exp, "url": url, "hdurl": hd or url, "media_type": media,
            "thumbnail_url": thumb, "copyright": _clean(g("apod:copyright")) or None, "page": g("link")}


def apod(prev, now, cond):
    rep = Report()
    try:
        out = parse_apod(fetch("https://science.nasa.gov/feed/apod-basic/").text, now.date())
    except (FetchError, Rejected, ET.ParseError, ValueError) as e:
        rep.check("primary feed available", False, e, "warn")
        a = fetch(q("https://api.nasa.gov/planetary/apod", api_key=os.environ.get("NASA_API_KEY") or "DEMO_KEY", thumbs="true"), tries=2).json()
        out = {k: a.get(k) for k in ("title", "date", "explanation", "url", "hdurl", "media_type", "thumbnail_url", "copyright")}
    rep.records = rep.valid = 1
    rep.check("title, date and secure media link", bool(out["title"] and out["date"] and str(out["url"]).startswith("https://")), out.get("url"))
    return out, rep, {"obs": [out["date"], out["date"]]}
