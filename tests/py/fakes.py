"""SYNTHETIC raw API answers for tests. Never written to data/."""
import datetime as dt, json, sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "scripts"))
from atlas.http import FetchError, Response

NOW = dt.datetime(2026, 12, 29, 10, 0, tzinfo=dt.timezone.utc)
ago = lambda **k: NOW - dt.timedelta(**k)
Z = lambda t: t.strftime("%Y-%m-%dT%H:%MZ")
CAD = ["des", "orbit_id", "jd", "cd", "dist", "dist_min", "dist_max", "v_rel", "v_inf", "t_sigma_f", "h", "diameter", "diameter_sigma", "fullname"]
SIG = {"version": "1.5", "source": "SYNTHETIC"}


def jd(t):
    return str(2451545.0 + (t - dt.datetime(2000, 1, 1, 12, tzinfo=dt.timezone.utc)).total_seconds() / 86400)


def cad_row(des, t, dist, h="25.0", diam=None, lo=None, hi=None):
    return [des, "1", jd(t), t.strftime("%Y-%b-%d %H:%M"), str(dist), str(lo or dist * .99), str(hi or dist * 1.01), "10.5", "10.1", "00:05", h, diam, "0.01" if diam else None, f" ({des})"]


def cad(rows):
    return {"signature": SIG, "count": len(rows), **({"fields": CAD, "data": rows} if rows else {})}


def gistemp_csv(last=2026, months=11, base=0.0, tweak=None):
    out = ["Land-Ocean: Global Means", "Year,Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec,J-D,D-N,DJF,MAM,JJA,SON"]
    for y in range(1880, last + 1):
        v = 0.0 if y <= 1980 else round((y - 1980) * .02, 2)
        ms = [f"{v:.2f}".replace("0.", ".", 1) if m < months or y < last else "***" for m in range(12)]
        out.append(",".join([str(y), *ms, "***" if y == last and months < 12 else f"{v:.2f}", "***", "***", "***", "***", "***"]))
    s = "\n".join(out)
    return tweak(s) if tweak else s


def flr(i, t, cls, ver=1):
    return {"flrID": f"F{i}", "beginTime": Z(t), "peakTime": Z(t), "endTime": Z(t), "classType": cls, "sourceLocation": "N10E10", "link": "https://ccmc.gsfc.nasa.gov/x", "versionId": ver}


def cme(i, t, speed, ver=1):
    an = [] if speed is None else [{"isMostAccurate": False, "speed": 1.0}, {"isMostAccurate": True, "speed": speed, "type": "S", "halfAngle": 10.0, "measurementTechnique": "Plane-of-sky"}]
    return {"activityID": f"C{i}", "catalog": "M2M_CATALOG", "startTime": Z(t), "cmeAnalyses": an, "link": "https://ccmc.gsfc.nasa.gov/y", "versionId": ver}


def gst(i, t, kps):
    return {"gstID": f"G{i}", "startTime": Z(t), "allKpIndex": [{"kpIndex": k, "observedTime": Z(t)} for k in kps], "link": "https://ccmc.gsfc.nasa.gov/z", "versionId": 1}


def event(i, cats, days, closed=None, polygon=False):
    geo = [{"date": Z(ago(days=d)), "type": "Point", "coordinates": [10.0 + i, 20.0]} for d in days]
    if polygon:
        geo[-1] = {"date": geo[-1]["date"], "type": "Polygon", "coordinates": [[[0, 0], [4, 0], [4, 2], [0, 2], [0, 0]]]}
    return {"id": f"EONET_{i}", "title": f"Event {i}", "closed": Z(ago(days=closed)) if closed is not None else None,
            "categories": [{"id": c, "title": c.title()} for c in cats], "sources": [{"id": "S", "url": "https://example.org"}], "geometry": geo}


EXO_HEAD = "pl_name,disc_year,discoverymethod,pl_rade,pl_bmasse,pl_orbper,sy_dist,pl_eqt,hostname,sy_pnum,pl_bmassprov,pl_rade_reflink,pl_controv_flag"


def exo_csv(n=5100, extra=()):
    rows = [f'P{i} b,{2000 + i % 27},Transit,1.1,2.0,10.0,50.0,300,P{i},1,M-R relationship,"<a refstr=REF>x</a>",0' for i in range(n)]
    return "\n".join([EXO_HEAD, *rows, *extra])


class World:
    """Answers like the real services do, including DONKI's refusal of ranges over 60 days."""

    def __init__(self):
        self.gis, self.gis_etag, self.cad_rows = gistemp_csv(), None, [cad_row("2026 AA", ago(days=3), .001), cad_row("2026 AB", ago(days=-4), .02, "20.0", "0.3"), cad_row("2026 AC", ago(days=-20), .04)]
        self.pha, self.sentry = {"2026 AB"}, ["2026 AC"]
        self.fire = [["2026-12-01 01:02:03", "5.4", "0.18", "41.8", "S", "173.1", "W", "26.9", "13.8"], ["2026-11-01 00:00:00", "2.0", "0.07", None, None, None, None, None, None],
                     ["2013-02-15 03:20:33", "37500", "440", "54.8", "N", "61.1", "E", "23.3", "18.6"]]
        self.exo, self.exo_n = exo_csv(), 5100
        self.flr = [flr(1, ago(days=2), "M1.5"), flr(2, ago(days=40), "X2.0"), flr(3, ago(days=80), "C9.0")]
        self.cme = [cme(i, ago(days=i * 3), 300.0 + i * 10) for i in range(28)] + [cme(99, ago(days=1), None)]
        self.gst = [gst(1, ago(days=5), [5.67, 5.33])]
        self.kp = [{"time_tag": (ago(hours=h)).strftime("%Y-%m-%dT%H:00:00"), "kp": 2.33, "observed": "observed", "noaa_scale": None} for h in range(60, 0, -3)] + \
                  [{"time_tag": (ago(hours=-h)).strftime("%Y-%m-%dT%H:00:00"), "kp": 3.0, "observed": "predicted", "noaa_scale": None} for h in range(2, 40, 3)]
        self.goes = [{"time_tag": Z(ago(hours=5)), "max_time": Z(ago(hours=5)), "max_class": "C1.2"}]
        self.events = [event(1, ["wildfires"], [400, 10, 3]), event(2, ["wildfires", "dustHaze"], [100, 90], closed=80), event(3, ["floods"], [2], polygon=True), event(4, ["volcanoes"], [200, 200, 1])]
        self.fail, self.calls = {}, []

    def __call__(self, url, timeout=60, tries=4, headers=None):
        import urllib.parse as u
        self.calls.append(url)
        for part, err in self.fail.items():
            if part in url:
                if isinstance(err, Exception):
                    raise err
                return Response(200, err if isinstance(err, bytes) else str(err).encode(), {})
        p = dict(u.parse_qsl(u.urlsplit(url).query))
        js = lambda o: Response(200, json.dumps(o).encode(), {})
        if "gistemp" in url:
            if self.gis_etag and (headers or {}).get("If-None-Match") == self.gis_etag:
                return Response(304, b"", {})
            return Response(200, self.gis.encode(), {"Last-Modified": "Fri, 11 Dec 2026 15:00:00 GMT", **({"ETag": self.gis_etag} if self.gis_etag else {})})
        if "cad.api" in url:
            return js(cad([r for r in self.cad_rows if "pha" not in p or r[0] in self.pha]))
        if "sentry.api" in url:
            return js({"signature": SIG, "count": str(len(self.sentry)), "data": [{"des": d} for d in self.sentry]})
        if "fireball.api" in url:
            return js({"signature": SIG, "count": str(len(self.fire)), "fields": ["date", "energy", "impact-e", "lat", "lat-dir", "lon", "lon-dir", "alt", "vel"], "data": self.fire})
        if "TAP/sync" in url:
            return js([{"n": self.exo_n, "u": "2026-12-17"}]) if "rowupdate" in p["query"] else Response(200, self.exo.encode(), {})
        if "DONKI-API" in url:
            a, b = p["startDate"], p["endDate"]
            if (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days > 60:
                raise FetchError("HTTP 400 API Error: Date range cannot exceed 60 days.", 400)
            k = url.split("/get/")[1].split("?")[0]
            src, f = {"FLR": (self.flr, "beginTime"), "CME": (self.cme, "startTime"), "GST": (self.gst, "startTime")}[k]
            return js([r for r in src if a <= r[f][:10] <= b])
        if "k-index-forecast" in url:
            return js(self.kp)
        if "xray-flares" in url:
            return js(self.goes)
        if "categories" in url:
            return js({"categories": [{"id": c, "title": c.title()} for c in ("wildfires", "floods", "volcanoes", "dustHaze")]})
        if "eonet" in url:
            lim = Z(ago(days=int(p["days"])))
            return js({"events": [e for e in self.events if not e.get("geometry") or any(g["date"] >= lim for g in e["geometry"])]})
        if "apod" in url:
            return Response(200, b'<rss xmlns:apod="https://science.nasa.gov/apod/" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><item><title>T</title><pubDate>Tue, 29 Dec 2026 05:00:00 +0000</pubDate>'
                            b'<link>https://science.nasa.gov/a</link><apod:hdurl>https://assets.science.nasa.gov/content/dam/x.jpg</apod:hdurl><description>Explanation: Words. Tomorrow\'s picture: Next</description></item></channel></rss>', {})
        raise AssertionError("unexpected URL " + url)
