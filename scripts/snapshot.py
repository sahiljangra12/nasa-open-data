"""Writes data/snapshot.json: feeds a browser can't always reach directly
(exoplanet count has no CORS; APOD/DONKI share the DEMO_KEY hourly limit)."""
import json, os, datetime as dt, urllib.request, urllib.parse

KEY = os.environ.get("NASA_API_KEY") or "DEMO_KEY"
OUT = "data/snapshot.json"

def get(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        t = r.read().decode()
        return json.loads(t) if t.strip() else []

try:
    old = json.load(open(OUT))
except Exception:
    old = {}
snap = {"updated": dt.datetime.utcnow().strftime("%Y-%m-%dT%H:%MZ")}

try:
    q = urllib.parse.quote("select count(*) as n from pscomppars")
    snap["exoplanets"] = get(f"https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query={q}&format=json")[0]["n"]
except Exception as e:
    print("exoplanets:", e); snap["exoplanets"] = old.get("exoplanets")

try:
    a = get(f"https://api.nasa.gov/planetary/apod?api_key={KEY}&thumbs=true")
    snap["apod"] = {k: a.get(k) for k in ("title", "date", "explanation", "url", "hdurl", "media_type", "thumbnail_url", "copyright")}
except Exception as e:
    print("apod:", e); snap["apod"] = old.get("apod")

today = dt.date.today(); start = today - dt.timedelta(days=30)
snap["donki"] = {}
for k in ("FLR", "CME", "GST"):
    try:
        snap["donki"][k.lower()] = get(f"https://api.nasa.gov/DONKI/{k}?startDate={start}&endDate={today}&api_key={KEY}")
    except Exception as e:
        print(k, e); snap["donki"][k.lower()] = (old.get("donki") or {}).get(k.lower())

os.makedirs("data", exist_ok=True)
json.dump(snap, open(OUT, "w"), separators=(",", ":"))
print("ok", snap["updated"], snap.get("exoplanets"))
