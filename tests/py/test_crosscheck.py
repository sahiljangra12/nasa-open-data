"""The published data, computed twice: by calc.js and by an independent pandas/SciPy/statsmodels version."""
import json, os, shutil, subprocess
import numpy as np, pandas as pd, pytest
from scipy import stats
import statsmodels.api as sm

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
NOW = pd.Timestamp("2026-12-29T10:00Z")
pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="node not installed")


def js(expr):
    code = f"const C=require('./calc.js'),L=n=>JSON.parse(require('fs').readFileSync('data/'+n+'.json')),now={int(NOW.timestamp() * 1000)};console.log(JSON.stringify({expr}))"
    return json.loads(subprocess.check_output(["node", "-e", code], cwd=ROOT, text=True))


def data(n):
    p = os.path.join(ROOT, "data", n + ".json")
    return json.load(open(p)) if os.path.exists(p) else pytest.skip(n + " not collected yet")


@pytest.mark.parametrize("start", [1880, 1970, 1996])
def test_trend(start):
    a = pd.DataFrame(data("gistemp")["annual"], columns=["y", "v"]).query("y >= @start")
    fit = sm.OLS(a.v.values, sm.add_constant(a.y.values)).fit()
    r1 = max(0, float(np.sum(fit.resid[1:] * fit.resid[:-1]) / np.sum(fit.resid ** 2)))
    n = len(a); neff = n * (1 - r1) / (1 + r1)
    se = np.sqrt(np.sum(fit.resid ** 2) / (neff - 2) / np.sum((a.y - a.y.mean()) ** 2))
    got = js(f"C.trend(L('gistemp').annual.filter(r=>r[0]>={start}))")
    assert got["slope"] == pytest.approx(fit.params[1], rel=1e-9) and got["slope"] == pytest.approx(stats.linregress(a.y, a.v).slope, rel=1e-9)
    assert got["neff"] == pytest.approx(neff, rel=1e-9) and got["ci"] == pytest.approx(stats.t.ppf(.975, neff - 2) * se, rel=1e-6)
    # the plain interval would be too narrow; a Newey-West estimate should be of the same order as ours
    hac = sm.OLS(a.v.values, sm.add_constant(a.y.values)).fit(cov_type="HAC", cov_kwds={"maxlags": int(4 * (n / 100) ** (2 / 9)) + 1})
    assert got["ci"] > fit.bse[1] * 1.96 and 0.4 < got["se"] / hac.bse[1] < 2.5


def test_temperature():
    g = data("gistemp"); a = pd.DataFrame(g["annual"], columns=["y", "v"]).set_index("y").v
    got = js("C.temperature(L('gistemp'))")
    rk = a.rank(ascending=False, method="min")
    assert {(r["year"], r["rank"]) for r in got["top"]} == {(y, int(r)) for y, r in rk.items() if r <= 10}
    assert got["change"] == pytest.approx(a.iloc[-10:].mean() - a.loc[1880:1909].mean(), abs=1e-12)
    roll = js("C.rolling(L('gistemp').annual)")
    np.testing.assert_allclose(np.array([np.nan if v is None else v for v in roll]), a.rolling(10).mean().values, atol=1e-12)
    m = pd.DataFrame(g["monthly"], columns=["m", "v"]); m["y"], m["k"] = m.m.str[:4].astype(int), m.m.str[5:].astype(int)
    if got["partial"]:
        p = got["partial"]; s = m[m.k <= p["months"]].groupby("y").v.agg(["mean", "size"]); s = s[s["size"] == p["months"]]["mean"]
        assert p["value"] == pytest.approx(s[p["year"]], abs=1e-12) and p["rank"] == int(s.round(6).rank(ascending=False, method="min")[p["year"]])


def test_asteroids():
    r = pd.DataFrame(data("closeapproach")["rows"])
    t = pd.to_datetime(r.utc) if "utc" in r else pd.to_datetime(r.date, format="%Y-%b-%d %H:%M", utc=True) - pd.Timedelta(seconds=69.184)
    ld, d = r.au * 149597870.7 / 384400, pd.Timedelta(days=1)
    past, nxt = (t > NOW - 30 * d) & (t <= NOW), lambda n: (t > NOW) & (t <= NOW + n * d)
    got = js("(a=>({p:a.past.length,n7:a.next7.length,n30:a.next30.length,n60:a.next.length,ip:a.insidePast,inx:a.insideNext,cp:a.closestPast&&a.closestPast.dist,cn:a.closestNext&&a.closestNext.dist}))(C.asteroids(L('closeapproach'),now))")
    assert (got["p"], got["n7"], got["n30"], got["n60"], got["ip"], got["inx"]) == tuple(int(x) for x in (past.sum(), nxt(7).sum(), nxt(30).sum(), nxt(60).sum(), (past & (ld < 1)).sum(), (nxt(60) & (ld < 1)).sum()))
    if past.any(): assert got["cp"] == pytest.approx(ld[past].min(), rel=1e-12)
    if nxt(60).any(): assert got["cn"] == pytest.approx(ld[nxt(60)].min(), rel=1e-12)


def test_fireballs():
    j = data("fireballs"); r = pd.DataFrame(j["rows"] + j.get("rows_unlocated", [])); t = pd.to_datetime(r.date, utc=True)
    got = js("(f=>({n:f.total,y:f.last365.length,k:f.largest.kt,e:f.withEnergy,per:f.perYear}))(C.fireballs(L('fireballs'),now))")
    assert (got["n"], got["y"], got["k"], got["e"]) == (len(r), int(((t > NOW - pd.Timedelta(days=365)) & (t <= NOW)).sum()), r.kt.max(), int(r.kt.notna().sum()))
    c = t.dt.year.value_counts(); assert all(n == c.get(y, 0) for y, n in got["per"])


def test_exoplanets():
    j = data("exoplanets"); r = pd.DataFrame(j["rows"], columns=j["cols"])
    got = js("(x=>({n:x.count,r:x.rocky,e:x.earthSize,s:x.sizes,t:x.transit,m:x.missing,h:x.hosts,mu:x.multi,ly:x.nearest.ly}))(C.exoplanets(L('exoplanets'),now))")
    rad = r[r.rade_calc == 0].pl_rade if "rade_calc" in r else r.pl_rade.dropna()
    assert (got["n"], got["r"], got["e"], got["t"]) == (r.pl_name.nunique(), int((rad <= 1.6).sum()), int((rad < 1.25).sum()), int((r.discoverymethod == "Transit").sum()))
    assert [n for _, n in got["s"]] == np.histogram(rad, [0, 1.25, 2, 6, 15, np.inf])[0].tolist()
    assert got["m"] == {c: int(r[c].isna().sum()) for c in got["m"]} and got["ly"] == pytest.approx(r.sy_dist.min() * 3.0856775814913673e16 / 9.4607304725808e15, rel=1e-6)
    if "hostname" in r: assert got["h"] == r.hostname.nunique() and got["mu"] == int((r.hostname.value_counts() > 1).sum())


def test_space_weather():
    d = data("donki")
    if not d.get("cme"): pytest.skip("DONKI not collected yet")
    for days in (1, 7, 30, 90):
        got = js(f"(s=>({{f:s.flr&&s.flr.length,c:s.cme.length,g:s.gst&&s.gst.length,v:s.fastest&&s.fastest.speed}}))(C.spaceWeather(L('donki'),null,now,{days}))")
        w = lambda k: [r for r in d[k] if NOW - pd.Timedelta(days=days) < pd.Timestamp(r["t"]) <= NOW]
        assert got["c"] == len(w("cme")) and got["f"] == (len(w("flr")) if "flr" in d else None) and got["v"] == max((r["speed"] for r in w("cme") if r["speed"]), default=None)


def test_events():
    j = data("eonet"); r = pd.DataFrame(j["rows"], columns=j["cols"]); f, l = pd.to_datetime(r["first"], utc=True, format="ISO8601"), pd.to_datetime(r["last"], utc=True, format="ISO8601")
    for days in (30, 90, 365):
        s = NOW - pd.Timedelta(days=days); o = (l > s) & (f <= NOW)
        got = js(f"(v=>[v.observed.length,v.first.length,v.open.length,v.sightings])(C.events(C.unpack(L('eonet')),now,{days}))")
        assert got == [int(o.sum()), int((o & (f > s)).sum()), int((o & r.closed.isna()).sum()), int(r.observations[o].sum())]
