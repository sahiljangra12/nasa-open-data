"""Copy the site to a temporary folder and add SYNTHETIC feeds for browser tests. Never touches data/."""
import json, os, shutil, sys, datetime as dt
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "py"))
import fakes as F
from atlas import run as R, sources as S

def build(src, out, new=True):
    shutil.rmtree(out, ignore_errors=True)
    shutil.copytree(src, out, ignore=shutil.ignore_patterns(".git", "tests", "__pycache__", "node_modules"))
    w = F.World()
    d = json.load(open(f"{src}/data/closeapproach.json"))["rows"]
    w.cad_rows = [[r["des"], "1", str(r.get("jd_tdb") or F.jd(dt.datetime.strptime(r["date"], "%Y-%b-%d %H:%M").replace(tzinfo=dt.timezone.utc))), r["date"], str(r["au"]), str(r.get("au_min") or r["au"] * .99), str(r.get("au_max") or r["au"] * 1.01),
                   str(r["v"]), "1", "00:05", str(r["h"]) if r["h"] else None, r["diam_km"] and str(r["diam_km"]), None, r["name"]] for r in d]
    w.flr = [F.flr(i, F.ago(days=i * 4 + 9), c) for i, c in enumerate(["C5.1", "M1.2", "X1.8", "M6.7", "C9.9", "M2.0", "C3.3", "M1.0"])]
    w.cme = [F.cme(i, F.ago(hours=i * 17 + 3), None if i % 11 == 5 else 250 + (i * 97) % 1100) for i in range(110)]
    w.gst = [F.gst(1, F.ago(days=5), [5.67]), F.gst(2, F.ago(days=48), [7.33])]
    w.goes = [{"time_tag": "x", "max_time": F.Z(F.ago(hours=h * 5)), "max_class": c} for h, c in enumerate(["B7.4", "C3.0", "B9.7", "C3.2", "C1.1", "B5.7", "C1.4"] * 3)]
    w.events = [F.event(i, [["wildfires"], ["wildfires"], ["severeStorms"], ["volcanoes"], ["seaLakeIce"], ["floods", "severeStorms"]][i % 6], [i % 360 + 5, i % 360 + 1], closed=None if i % 5 == 0 else i % 360, polygon=i % 6 == 5) for i in range(600)]
    for e in w.events:
        for g in e["geometry"]:
            if g["type"] == "Point": g["coordinates"] = [(int(e["id"][6:]) * 37) % 360 - 180, (int(e["id"][6:]) * 13) % 140 - 60]
    json.dump({"events": w.events}, open(f"{out}/eonet-live.json", "w"))
    json.dump(w.kp, open(f"{out}/kp-live.json", "w"))
    if new:
        for n in ("closeapproach", "donki", "swpc", "eonet", "manifest"):   # synthetic feeds must not be compared with, or merged into, real ones
            if os.path.exists(f"{out}/data/{n}.json"):
                os.remove(f"{out}/data/{n}.json")
        S.fetch = w
        only = ["closeapproach", "donki", "swpc", "eonet"]
        R.run(f"{out}/data", now=F.NOW - dt.timedelta(hours=1), only=only, force=True)
        m = json.load(open(f"{out}/data/manifest.json"))
        for n, obs in (("gistemp", "2026-11"), ("fireballs", "2026-10-04T03:14:45Z"), ("exoplanets", "2026"), ("apod", "2026-12-29")):
            c = R.CATALOG[n]; d = json.load(open(f"{out}/data/{n}.json"))
            m["datasets"][n] = {"title": c["title"], "source": c["source"], "url": c["url"], "cadence": c["cadence"], "units": c["units"], "expect": {k: c[k] for k in ("check", "stale", "lag")},
                                "checked": "2026-12-29T09:00Z", "retrieved": "2026-12-29T09:00Z", "ok": True, "latest": obs, "coverage": ["1880-01", obs], "sha256": R.checksum(d), "records": len(d.get("rows", d.get("monthly", [1]))), "valid": len(d.get("rows", d.get("monthly", [1]))), "missing": {}, "duplicates": 0, "transform": "2.0.0", "code": "test", "validation": []}
        R.write(f"{out}/data/manifest.json", m)

if __name__ == "__main__":
    build(sys.argv[1], sys.argv[2], new="--old" not in sys.argv)
