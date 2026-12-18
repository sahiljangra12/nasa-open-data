"""Hourly data pipeline for NASA Open Data Atlas.

Pulls NASA's main open datasets server-side (no browser CORS limits, no visitor
API quota) and writes compact JSON into data/. Each source fails independently:
if one is down, its last good file is kept.
"""
import csv, io, json, os, re, html, datetime as dt, urllib.request, urllib.parse

KEY = os.environ.get("NASA_API_KEY") or "DEMO_KEY"
UA = {"User-Agent": "nasa-open-data-atlas (github.com/sahiljangra12/nasa-open-data)"}
NOW = dt.datetime.now(dt.timezone.utc)
TODAY = NOW.date()
os.makedirs("data", exist_ok=True)


def fetch(url, timeout=90):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def getj(url, timeout=90):
    t = fetch(url, timeout)
    return json.loads(t) if t.strip() else []


def load(name):
    try:
        return json.load(open(f"data/{name}.json"))
    except Exception:
        return None


def save(name, obj):
    obj["_updated"] = NOW.strftime("%Y-%m-%dT%H:%MZ")
    json.dump(obj, open(f"data/{name}.json", "w"), separators=(",", ":"))


status = {}


def job(name):
    def deco(fn):
        try:
            out = fn()
            save(name, out)
            status[name] = "ok"
        except Exception as e:  # keep last good file
            status[name] = f"error: {type(e).__name__}: {e}"[:200]
            print(name, status[name])
        return fn
    return deco


# ---------- Global temperature (NASA GISS GISTEMP v4) ----------
@job("gistemp")
def _():
    raw = fetch("https://data.giss.nasa.gov/gistemp/tabledata_v4/GLB.Ts+dSST.csv")
    lines = raw.splitlines()
    start = next(i for i, l in enumerate(lines) if l.startswith("Year,"))
    rows = list(csv.DictReader(io.StringIO("\n".join(lines[start:]))))
    months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    num = lambda v: None if v is None or "*" in v or v.strip() == "" else float(v)
    annual, monthly = [], []
    for r in rows:
        y = int(r["Year"])
        a = num(r.get("J-D"))
        if a is not None:
            annual.append([y, a])
        for i, m in enumerate(months):
            v = num(r.get(m))
            if v is not None:
                monthly.append([f"{y}-{i+1:02d}", v])
    return {"source": "NASA GISS Surface Temperature Analysis v4 (GISTEMP)",
            "baseline": "1951-1980", "annual": annual, "monthly": monthly}


# ---------- Asteroid close approaches (JPL CNEOS SBDB close-approach API) ----------
@job("closeapproach")
def _():
    q = urllib.parse.urlencode({
        "date-min": str(TODAY - dt.timedelta(days=30)),
        "date-max": str(TODAY + dt.timedelta(days=60)),
        "dist-max": "0.05", "diameter": "true", "fullname": "true", "sort": "date"})
    j = getj(f"https://ssd-api.jpl.nasa.gov/cad.api?{q}")
    f = j.get("fields", [])
    rows = []
    for d in j.get("data", []):
        r = dict(zip(f, d))
        rows.append({
            "name": (r.get("fullname") or r.get("des") or "").strip(),
            "des": r.get("des"),
            "date": r.get("cd"),
            "au": float(r["dist"]),
            "ld": round(float(r["dist"]) * 389.17, 2),
            "v": round(float(r["v_rel"]), 2),
            "h": float(r["h"]) if r.get("h") else None,
            "diam_km": float(r["diameter"]) if r.get("diameter") else None,
        })
    return {"source": "JPL CNEOS close-approach data (cad.api)", "window_days": [-30, 60],
            "max_ld": round(0.05 * 389.17, 1), "rows": rows}


# ---------- Fireballs (JPL CNEOS fireball API) ----------
@job("fireballs")
def _():
    j = getj("https://ssd-api.jpl.nasa.gov/fireball.api?req-loc=true&limit=1000")
    f = j.get("fields", [])
    rows = []
    for d in j.get("data", []):
        r = dict(zip(f, d))
        lat = float(r["lat"]) * (1 if r.get("lat-dir") == "N" else -1)
        lon = float(r["lon"]) * (1 if r.get("lon-dir") == "E" else -1)
        rows.append({"date": r["date"], "lat": lat, "lon": lon,
                     "e": float(r["energy"]) if r.get("energy") else None,       # radiated, 1e10 J
                     "kt": float(r["impact-e"]) if r.get("impact-e") else None,  # impact energy, kt
                     "alt": float(r["alt"]) if r.get("alt") else None,
                     "vel": float(r["vel"]) if r.get("vel") else None})
    return {"source": "JPL CNEOS fireball data (fireball.api)", "rows": rows}


# ---------- Exoplanets (NASA Exoplanet Archive, TAP) ----------
@job("exoplanets")
def _():
    q = ("select pl_name,disc_year,discoverymethod,pl_rade,pl_bmasse,pl_orbper,sy_dist,pl_eqt "
         "from pscomppars")
    raw = fetch("https://exoplanetarchive.ipac.caltech.edu/TAP/sync?" +
                urllib.parse.urlencode({"query": q, "format": "csv"}), timeout=180)
    rows = list(csv.DictReader(io.StringIO(raw)))
    num = lambda v: round(float(v), 4) if v not in (None, "") else None
    cols = ["pl_name", "disc_year", "discoverymethod", "pl_rade", "pl_bmasse", "pl_orbper", "sy_dist", "pl_eqt"]
    data = []
    for r in rows:
        data.append([r["pl_name"], int(r["disc_year"]) if r["disc_year"] else None, r["discoverymethod"],
                     num(r["pl_rade"]), num(r["pl_bmasse"]), num(r["pl_orbper"]), num(r["sy_dist"]), num(r["pl_eqt"])])
    return {"source": "NASA Exoplanet Archive, Planetary Systems Composite Parameters", "cols": cols,
            "count": len(data), "rows": data}


# ---------- Space weather (NASA CCMC DONKI) ----------
@job("donki")
def _():
    s, e = TODAY - dt.timedelta(days=90), TODAY
    out = {"source": "NASA CCMC DONKI", "days": 90}
    for k in ("FLR", "CME", "GST"):
        rows = None
        for url in (f"https://kauai.ccmc.gsfc.nasa.gov/DONKI/WS/get/{k}?startDate={s}&endDate={e}",
                    f"https://api.nasa.gov/DONKI/{k}?startDate={s}&endDate={e}&api_key={KEY}"):
            try:
                rows = getj(url, timeout=60)
                break
            except Exception as ex:
                print(k, url[:40], ex)
        if rows is None:  # keep last good list for this feed only
            rows = None
            prev = load("donki") or {}
            out[k.lower() + "_stale"] = True
            if prev.get(k.lower()) is not None:
                out[k.lower()] = prev[k.lower()]
            continue
        if k == "FLR":
            out["flr"] = [{"t": r.get("peakTime") or r.get("beginTime"), "cls": r.get("classType"),
                           "loc": r.get("sourceLocation"), "link": r.get("link")} for r in rows]
        elif k == "CME":
            cm = []
            for r in rows:
                an = [a for a in (r.get("cmeAnalyses") or []) if a.get("speed")]
                best = next((a for a in an if a.get("isMostAccurate")), an[0] if an else None)
                cm.append({"t": r.get("startTime"), "speed": best.get("speed") if best else None,
                           "type": best.get("type") if best else None, "link": r.get("link")})
            out["cme"] = cm
        else:
            out["gst"] = [{"t": r.get("startTime"),
                           "kp": max([x.get("kpIndex", 0) for x in (r.get("allKpIndex") or [])] or [0]),
                           "link": r.get("link")} for r in rows]
    return out


# ---------- Astronomy Picture of the Day ----------
@job("apod")
def _():
    try:
        a = getj(f"https://api.nasa.gov/planetary/apod?api_key={KEY}&thumbs=true", timeout=40)
        return {k: a.get(k) for k in ("title", "date", "explanation", "url", "hdurl", "media_type",
                                      "thumbnail_url", "copyright")}
    except Exception as ex:
        print("apod api:", ex, "- reading apod.nasa.gov page instead")
    base = "https://apod.nasa.gov/apod/"
    p = fetch(base + "astropix.html")
    title = re.search(r"<center>\s*<b>(.*?)</b>\s*<br>", p, re.S | re.I) or re.search(r"<title>\s*APOD:[^-]*-\s*(.*?)</title>", p, re.S | re.I)
    img = re.search(r'<a href="(image/[^"]+)"', p, re.I)
    small = re.search(r'<img[^>]+src="(image/[^"]+)"', p, re.I)
    vid = re.search(r'<iframe[^>]+src="([^"]*(?:youtube|vimeo)[^"]*)"', p, re.I)
    exp = re.search(r"<b>\s*Explanation:\s*</b>(.*?)(?:<p>\s*<center>|Tomorrow's picture)", p, re.S | re.I)
    clean = lambda s: re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", s or ""))).strip()
    if vid:
        media, url, hd = "video", vid.group(1), None
    elif not (img or small):
        raise RuntimeError("no image or video found on APOD page")
    else:
        media, url = "image", base + (small or img).group(1)
        hd = base + img.group(1) if img else url
    return {"title": clean(title.group(1)) if title else "Astronomy Picture of the Day",
            "date": str(TODAY), "explanation": clean(exp.group(1)) if exp else "",
            "url": url, "hdurl": hd, "media_type": media, "thumbnail_url": None, "copyright": None}


# ---------- legacy snapshot used by the home page ----------
ex, ap, dk = load("exoplanets") or {}, load("apod") or {}, load("donki") or {}
cut = str(TODAY - dt.timedelta(days=30))
recent = lambda rows: [r for r in (rows or []) if (r.get("t") or "") >= cut]
snap = {"updated": NOW.strftime("%Y-%m-%dT%H:%MZ"), "exoplanets": ex.get("count"),
        "apod": {k: v for k, v in ap.items() if not k.startswith("_")} or None,
        "donki": {
            "flr": [{"classType": r["cls"], "peakTime": r["t"], "sourceLocation": r["loc"], "link": r["link"]} for r in recent(dk.get("flr"))],
            "cme": [{"startTime": r["t"], "link": r["link"], "cmeAnalyses": [{"speed": r["speed"], "isMostAccurate": True}] if r["speed"] else []} for r in recent(dk.get("cme"))],
            "gst": [{"startTime": r["t"], "link": r["link"], "allKpIndex": [{"kpIndex": r["kp"]}]} for r in recent(dk.get("gst"))],
        } if dk else None}
json.dump(snap, open("data/snapshot.json", "w"), separators=(",", ":"))
json.dump({"updated": snap["updated"], "status": status}, open("data/status.json", "w"), indent=1)
print(json.dumps(status, indent=1))
