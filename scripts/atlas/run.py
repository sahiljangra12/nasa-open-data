"""Collect, validate and publish. Every source succeeds or fails on its own."""
import datetime as dt, hashlib, json, os, subprocess, sys, tempfile, traceback

from . import TRANSFORM_VERSION, sources as S
from .http import scrub

# every: hours between downloads   check: hours without a successful check before "delayed"
# stale: hours before the copy is called stale   lag: hours the newest observation may trail, None if irregular
CATALOG = {
    "gistemp": dict(title="Global temperature", source="NASA GISS GISTEMP v4", url=S.GISTEMP_URL, cadence="monthly, around mid-month",
                    every=6, check=48, stale=45 * 24, lag=75 * 24, baseline="1951-1980 mean", units={"annual": "°C anomaly", "monthly": "°C anomaly"}),
    "closeapproach": dict(title="Asteroid flybys", source="NASA/JPL CNEOS close-approach API", url="https://ssd-api.jpl.nasa.gov/cad.api", cadence="continuous",
                          every=0, check=14, stale=72, lag=None, units={"au": "au", "ld": "lunar distance (384,400 km)", "v": "km/s", "h": "mag", "diam_km": "km"}),
    "fireballs": dict(title="Fireballs", source="NASA/JPL CNEOS fireball API", url="https://ssd-api.jpl.nasa.gov/fireball.api", cadence="irregular; reports can arrive weeks late",
                      every=6, check=24, stale=14 * 24, lag=None, units={"e": "10^10 J radiated", "kt": "kt TNT, total impact energy", "alt": "km", "vel": "km/s", "lat": "deg", "lon": "deg"}),
    "exoplanets": dict(title="Exoplanets", source="NASA Exoplanet Archive, pscomppars", url="https://exoplanetarchive.ipac.caltech.edu/TAP/sync", cadence="about weekly",
                       every=12, check=48, stale=30 * 24, lag=None, units={"pl_rade": "Earth radii", "pl_bmasse": "Earth masses", "pl_orbper": "days", "sy_dist": "parsec", "pl_eqt": "K"}),
    "donki": dict(title="Space weather", source="NASA CCMC DONKI", url=S.DONKI, cadence="as events are analysed", every=0, check=14, stale=72, lag=None,
                  units={"speed": "km/s", "half": "deg", "kp": "Kp index (0-9)"}),
    "swpc": dict(title="Space weather, NOAA", source="NOAA Space Weather Prediction Center", url=S.SWPC, cadence="Kp every 3 hours", every=0, check=14, stale=48, lag=20,
                 units={"kp": "Kp index (0-9)"}),
    "eonet": dict(title="Earth events", source="NASA EONET v3", url=S.EONET, cadence="hourly to daily", every=8, check=24, stale=7 * 24, lag=None, units={"lon": "deg", "lat": "deg"}),
    "apod": dict(title="Astronomy Picture of the Day", source="NASA APOD", url="https://science.nasa.gov/feed/apod-basic/", cadence="daily", every=0, check=24, stale=72, lag=60, units={}),
}
SIMPLE = {"gistemp": S.gistemp, "closeapproach": S.closeapproach, "fireballs": S.fireballs, "exoplanets": S.exoplanets, "eonet": S.eonet, "apod": S.apod}
VOLATILE = ("_updated", "checked")
stamp = lambda t: t.strftime("%Y-%m-%dT%H:%MZ")


def load(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def by_line(obj):
    """Compact JSON with one record per line: small to download, and git stores only the lines that changed."""
    c = lambda v: json.dumps(v, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    val = lambda v: "[\n" + ",\n".join(map(c, v)) + "\n]" if isinstance(v, list) and v and isinstance(v[0], (list, dict)) else c(v)
    return "{" + ",\n".join(f"{c(k)}:{val(v)}" for k, v in obj.items()) + "}\n"


def write(path, obj, **kw):
    """Atomic: readers see the old file or the new one, never half of one."""
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(json.dumps(obj, ensure_ascii=False, allow_nan=False, **kw) if kw else by_line(obj))
        f.flush()
        os.fsync(f.fileno())
    os.chmod(tmp, 0o644)
    os.replace(tmp, path)


def checksum(obj):
    """SHA-256 of the canonical JSON without the write stamp, so an unchanged download has an unchanged sum."""
    body = {k: v for k, v in obj.items() if k not in VOLATILE}
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def revision():
    try:
        return os.environ.get("GITHUB_SHA") or subprocess.check_output(["git", "rev-parse", "HEAD"], text=True, stderr=subprocess.DEVNULL).strip()
    except (OSError, subprocess.SubprocessError):
        return None


def describe(rep):
    return {"records": rep.records, "valid": rep.valid, "missing": rep.missing, "duplicates": rep.duplicates,
            "validation": rep.checks, **({"review": rep.review} if rep.review else {})}


def feed_entry(old, now, rep=None, error=None, latest=None):
    e = dict(old or {})
    e["checked"] = stamp(now)
    if error:
        e.update(ok=False, error=error, failures=(old or {}).get("failures", 0) + 1)
    else:
        e.pop("error", None)
        e.update(ok=True, retrieved=stamp(now), failures=0, latest=latest, **describe(rep))
    return e


def grouped(name, prev, old, now):
    """donki and swpc: several feeds in one file, each with its own status and last good copy."""
    prev, old_feeds = prev or {}, (old or {}).get("feeds", {})
    out, feeds = {}, {}
    if name == "donki":
        out = {"source": "NASA CCMC DONKI", "days": S.DONKI_DAYS}
        jobs = [(k.lower(), lambda k=k: S.donki_one(k, prev.get(k.lower()), now)) for k in S.FEEDS]
    else:
        out = {"source": "NOAA Space Weather Prediction Center (supplementary to NASA DONKI)"}
        jobs = [("kp", lambda: S.swpc_kp(prev, now)), ("flares", lambda: S.swpc_flares(prev, now))]
    for key, job in jobs:
        try:
            got, rep = job()
            part = {key: got} if name == "donki" else got
            rows = part[key]
            latest = (rows[-1]["t"] if name == "donki" else rows[-1][0]) if rows else None
            feeds[key] = feed_entry(old_feeds.get(key), now, rep, latest=latest)
            out.update(part)
        except Exception as e:
            feeds[key] = feed_entry(old_feeds.get(key), now, error=scrub(f"{type(e).__name__}: {e}")[:300])
            keep = [key] if name == "donki" else {"kp": ["kp", "kp_forecast"], "flares": ["flares", "flares_since"]}[key]
            out.update({k: prev[k] for k in keep if prev.get(k) is not None})
            if name == "donki":
                out[key + "_stale"] = True
    return out, feeds


def run(data="data", now=None, only=None, force=False):
    now = now or dt.datetime.now(dt.timezone.utc)
    os.makedirs(data, exist_ok=True)
    man = load(f"{data}/manifest.json") or {}
    entries, status = dict(man.get("datasets", {})), {}
    for name, cfg in CATALOG.items():
        path, old = f"{data}/{name}.json", entries.get(name, {})
        prev = load(path)
        if only and name not in only:
            continue
        if not old.get("retrieved") and prev and name not in ("donki", "swpc") and prev.get("_updated"):
            old = {**old, "retrieved": prev["_updated"]}   # files written before the manifest existed
        got = old.get("retrieved")
        due = force or not prev or not got or not old.get("ok") or old.get("transform") != TRANSFORM_VERSION or \
            now - dt.datetime.strptime(got, "%Y-%m-%dT%H:%MZ").replace(tzinfo=dt.timezone.utc) >= dt.timedelta(hours=cfg["every"] - 0.25)
        if not due:
            status[name] = "ok"
            continue
        e = {**old, "title": cfg["title"], "source": cfg["source"], "url": cfg["url"], "file": f"data/{name}.json", "cadence": cfg["cadence"], "units": cfg["units"],
             "expect": {k: cfg[k] for k in ("check", "stale", "lag")}, **({"baseline": cfg["baseline"]} if "baseline" in cfg else {}), "checked": stamp(now)}
        try:
            if name in SIMPLE:
                h = old.get("http") or {}
                # a changed transform must reprocess the source even if NASA's file did not change
                cond = {k: v for k, v in (("If-None-Match", h.get("etag")), ("If-Modified-Since", h.get("last_modified"))) if v} \
                    if prev and old.get("ok") and old.get("transform") == TRANSFORM_VERSION else {}
                out, rep, info = SIMPLE[name](prev, now, cond)
                rep.raise_if_failed()
                e.update(describe(rep), version=info.get("version"), coverage=info.get("obs"), latest=(info.get("obs") or [None, None])[1])
                if info.get("headers"):
                    e["http"] = {"etag": info["headers"].get("etag"), "last_modified": info["headers"].get("last-modified")}
                e["published"] = info.get("published") or (info.get("headers") or {}).get("last-modified")
                ok = True
            else:
                out, feeds = grouped(name, prev, old, now)
                bad = [k for k, f in feeds.items() if not f["ok"]]
                latest = [f["latest"] for f in feeds.values() if f.get("latest")]
                e.update(feeds=feeds, latest=max(latest) if latest else None, records=sum(f.get("records", 0) for f in feeds.values()), valid=sum(f.get("valid", 0) for f in feeds.values()))
                ok = len(bad) < len(feeds)
                if not ok:
                    raise S.FetchError("every feed failed: " + "; ".join(f"{k}: {feeds[k]['error']}" for k in bad))
                e["partial"] = bad
            out = json.loads(json.dumps(out, allow_nan=False))
            sha = checksum(out)
            if not prev or checksum(prev) != sha:
                write(path, {**out, "_updated": stamp(now)})
                e["changed"] = stamp(now)
            e.setdefault("changed", (prev or {}).get("_updated"))
            e.update(ok=True, retrieved=stamp(now), failures=0, sha256=sha, transform=TRANSFORM_VERSION, code=revision())
            e.pop("error", None)
            status[name] = "ok" if not e.get("partial") else "partial: " + ", ".join(e["partial"]) + " failed; last good copy kept"
        except S.Unchanged:
            e.update(ok=True, retrieved=stamp(now), failures=0)
            e.pop("error", None)
            status[name] = "ok"
        except Exception as ex:
            msg = scrub(f"{type(ex).__name__}: {ex}")[:300]
            e.update(ok=False, error=msg, failures=old.get("failures", 0) + 1)
            status[name] = "error: " + msg[:190]
            if not isinstance(ex, (S.FetchError, S.Rejected)):
                print(scrub(traceback.format_exc()), file=sys.stderr)
        entries[name] = e
        print(json.dumps({"dataset": name, "status": status[name], "records": e.get("valid"), "latest": e.get("latest")}), flush=True)
    write(f"{data}/manifest.json", {"schema": 1, "updated": stamp(now), "transform": TRANSFORM_VERSION, "datasets": entries}, indent=1)
    write(f"{data}/status.json", {"updated": stamp(now), "status": {k: status.get(k, "ok" if v.get("ok") else "error: " + v.get("error", "")) for k, v in entries.items()}}, indent=1)
    legacy_snapshot(data, now)
    return status, entries


def legacy_snapshot(data, now):
    """data/snapshot.json keeps its original shape for anything that still reads it."""
    ex, ap, dk = (load(f"{data}/{n}.json") or {} for n in ("exoplanets", "apod", "donki"))
    cut = stamp(now - dt.timedelta(days=30))
    recent = lambda k: None if dk.get(k) is None else [r for r in dk[k] if (r.get("t") or "") >= cut]
    flr, cme, gst = recent("flr"), recent("cme"), recent("gst")
    write(f"{data}/snapshot.json", {
        "updated": stamp(now), "exoplanets": ex.get("count"), "apod": {k: v for k, v in ap.items() if k != "_updated"} or None,
        # null means "no data", an empty list means "no events"
        "donki": {"flr": None if flr is None else [{"classType": r["cls"], "peakTime": r["t"], "sourceLocation": r["loc"], "link": r["link"]} for r in flr],
                  "cme": None if cme is None else [{"startTime": r["t"], "link": r["link"], "cmeAnalyses": [{"speed": r["speed"], "isMostAccurate": True}] if r["speed"] is not None else []} for r in cme],
                  "gst": None if gst is None else [{"startTime": r["t"], "link": r["link"], "allKpIndex": [] if r["kp"] is None else [{"kpIndex": r["kp"]}]} for r in gst]}})


def summary(status, entries):
    """Markdown table for the GitHub Actions run page."""
    out = ["## NASA data refresh", "", "| Dataset | Result | Valid records | Latest observation | Failures in a row |", "|---|---|---|---|---|"]
    for k, e in entries.items():
        out.append(f"| {e.get('title', k)} | {status.get(k, 'not due')} | {e.get('valid', '')} | {e.get('latest') or ''} | {e.get('failures', 0)} |")
        for f, x in (e.get("feeds") or {}).items():
            out.append(f"| &nbsp;&nbsp;{f} | {'ok' if x['ok'] else x['error']} | {x.get('valid', '')} | {x.get('latest') or 'none in window'} | {x.get('failures', 0)} |")
    flagged = [f"- **{k}**: {c['check']} ({c.get('detail', '')})" for k, e in entries.items()
               for c in (e.get("validation") or []) + [c for f in (e.get("feeds") or {}).values() for c in f.get("validation", [])] if c["result"] != "pass"]
    return "\n".join(out + (["", "### Checks to review", *flagged] if flagged else [])).replace("\r", "")


def main():
    only = [s for s in os.environ.get("ATLAS_ONLY", "").replace(",", " ").split() if s]
    status, entries = run(only=only or None, force=os.environ.get("ATLAS_FORCE") == "true")
    text = summary(status, entries)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
            f.write(text + "\n")
    for k, v in status.items():
        if v != "ok":
            print(f"::warning title={k}::{v}")
    # healthy datasets are still published; only a total outage fails the run
    return 1 if status and all(v.startswith("error") for v in status.values()) else 0
