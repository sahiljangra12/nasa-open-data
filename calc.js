/* Every number shown on the home page and the dashboards is computed here, once.
   Pure functions: data and the current time go in, values come out. No DOM, no rounding
   (rounding happens only when text is written). Tested in tests/js and against SciPy/statsmodels. */
(function (root) {
'use strict';
const DAY = 864e5;
const AU_KM = 149597870.7, LD_KM = 384400, LD_PER_AU = AU_KM / LD_KM, LY_PER_PC = 3.261563777;

/* ---------- basic statistics (null = missing, never zero) ---------- */
const clean = a => a.filter(v => v != null && Number.isFinite(v));
const sum = a => { let s = 0, c = 0; for (const v of a) { const y = v - c, t = s + y; c = (t - s) - y; s = t; } return s; };
const mean = a => { a = clean(a); return a.length ? sum(a) / a.length : null; };
/* linear interpolation between order statistics (R type 7, NumPy default) */
const quantile = (a, p) => { a = clean(a).sort((x, y) => x - y); if (!a.length) return null; const h = (a.length - 1) * p, i = Math.floor(h); return a[i] + (h - i) * ((a[i + 1] ?? a[i]) - a[i]); };
const median = a => quantile(a, .5);
const sd = a => { a = clean(a); if (a.length < 2) return null; const m = mean(a); return Math.sqrt(sum(a.map(v => (v - m) ** 2)) / (a.length - 1)); };
const percent = (n, d) => d > 0 ? n / d * 100 : null;
/* start < t <= now, exact elapsed time in UTC */
const within = (t, now, days) => t > now - days * DAY && t <= now;

/* Student t quantile, by bisection on the regularised incomplete beta function */
function lgamma(x) { const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, .1208650973866179e-2, -.5395239384953e-5]; let y = x, t = x + 5.5; t -= (x + .5) * Math.log(t); let s = 1.000000000190015; for (const c of g) s += c / ++y; return -t + Math.log(2.5066282746310005 * s / x); }
function ibeta(a, b, x) {
  if (x <= 0) return 0; if (x >= 1) return 1;
  const f = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  const cf = (a, b, x) => { let c = 1, d = 1 / (1 - (a + b) * x / (a + 1)), h = d;
    for (let m = 1; m < 500; m++) { const m2 = 2 * m; let k = m * (b - m) * x / ((a - 1 + m2) * (a + m2)); d = 1 / (1 + k * d); c = 1 + k / c; h *= d * c;
      k = -(a + m) * (a + b + m) * x / ((a + m2) * (a + 1 + m2)); d = 1 / (1 + k * d); c = 1 + k / c; const q = d * c; h *= q; if (Math.abs(q - 1) < 1e-14) break; } return h; };
  return x < (a + 1) / (a + b + 2) ? f * cf(a, b, x) / a : 1 - f * cf(b, a, 1 - x) / b;
}
function tQuantile(p, df) { let lo = 0, hi = 1e3; for (let i = 0; i < 200; i++) { const t = (lo + hi) / 2; if (1 - ibeta(df / 2, .5, df / (df + t * t)) / 2 < p) lo = t; else hi = t; } return (lo + hi) / 2; }

/* Least-squares trend. Yearly temperatures are autocorrelated, so the ordinary standard error is too
   small; the sample size is reduced to n(1-r)/(1+r), r = lag-1 autocorrelation of the residuals
   (Santer et al. 2008, doi:10.1002/joc.1756). Returns no interval when too few independent points remain. */
function trend(points) {
  const p = points.filter(([, y]) => y != null), n = p.length; if (n < 3) return null;
  const mx = mean(p.map(q => q[0])), my = mean(p.map(q => q[1]));
  const sxx = sum(p.map(([x]) => (x - mx) ** 2)), slope = sum(p.map(([x, y]) => (x - mx) * (y - my))) / sxx, intercept = my - slope * mx;
  const e = p.map(([x, y]) => y - intercept - slope * x), sse = sum(e.map(v => v * v));
  const r1 = sse > 0 ? sum(e.slice(1).map((v, i) => v * e[i])) / sse : 0, r = Math.max(0, r1);
  const neff = n * (1 - r) / (1 + r), out = {n, slope, intercept, r1, neff, from: p[0][0], to: p[n - 1][0], se: null, ci: null};
  if (neff > 3) { out.se = Math.sqrt(sse / (neff - 2) / sxx); out.ci = tQuantile(.975, neff - 2) * out.se; }
  return out;
}

/* ---------- global temperature ---------- */
/* highest first; equal values share a rank (1, 2, 3, 3, 5) */
const rank = rows => { const s = [...rows].sort((a, b) => b[1] - a[1] || b[0] - a[0]); let r = 0; return s.map((x, i) => { if (!i || x[1] !== s[i - 1][1]) r = i + 1; return {year: x[0], value: x[1], rank: r}; }); };
/* the n warmest years, plus any tied with the last place */
const warmest = (rows, n = 10) => rank(rows).filter(x => x.rank <= n);
/* trailing mean; null unless every one of the w consecutive years is present */
const rolling = (rows, w = 10) => { const m = new Map(rows); return rows.map(([y]) => { const v = Array.from({length: w}, (_, i) => m.get(y - i)); return v.some(x => x == null) ? null : mean(v); }); };
function temperature(g) {
  const an = g.annual, last = an.at(-1), top = warmest(an, 10), mo = g.monthly.at(-1);
  const slice = (a, b) => an.filter(([y]) => y >= a && y <= b).map(r => r[1]);
  const y = +mo[0].slice(0, 4), k = +mo[0].slice(5), byYear = {};
  g.monthly.forEach(([m, v]) => { if (+m.slice(5) <= k) (byYear[m.slice(0, 4)] ||= []).push(v); });
  /* year so far, compared only with the same months of other years */
  const same = Object.entries(byYear).filter(([, v]) => v.length === k).map(([yy, v]) => [+yy, mean(v)]);
  const partial = y > last[0] ? {year: y, months: k, value: mean(byYear[y]), rank: rank(same.map(([a, b]) => [a, +b.toFixed(6)])).find(r => r.year === y).rank, of: same.length} : null;
  const early = slice(1880, 1909), late = an.slice(-10).map(r => r[1]);
  return {last: {year: last[0], value: last[1], rank: rank(an).find(r => r.year === last[0]).rank}, month: {id: mo[0], value: mo[1]}, top, oldestTop: Math.min(...top.map(r => r.year)),
    warmest: top.filter(r => r.rank === 1), change: early.length === 30 && late.length === 10 ? mean(late) - mean(early) : null, partial};
}

/* ---------- asteroids ---------- */
const MON = {Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11};
/* files written before version 2 have only the TDB string; UTC runs 69.184 s behind it */
const passTime = r => { if (r.utc) return Date.parse(r.utc); const m = /(\d{4})-(\w{3})-(\d{2}) (\d{2}):(\d{2})/.exec(r.date || ''); return m ? Date.UTC(+m[1], MON[m[2]], +m[3], +m[4], +m[5]) - 69184 : NaN; };
/* D = 1329 km / sqrt(albedo) * 10^(-H/5); real albedos run about 0.05 to 0.25, so the range is wide */
const sizeFromH = (h, albedo = .14) => 1329e3 / Math.sqrt(albedo) * 10 ** (-h / 5);
const size = r => r.diam_km ? {m: r.diam_km * 1000, est: false} : r.h != null ? {m: sizeFromH(r.h), lo: sizeFromH(r.h, .25), hi: sizeFromH(r.h, .05), est: true} : null;
function asteroids(j, now) {
  const rows = j.rows.map(r => ({...r, t: passTime(r), dist: r.au * LD_PER_AU, km: r.au * AU_KM, size: size(r), label: r.name.replace(/[()]/g, '').trim()})).filter(r => Number.isFinite(r.t)).sort((a, b) => a.t - b.t);
  const past = rows.filter(r => within(r.t, now, 30)), ahead = d => rows.filter(r => r.t > now && r.t <= now + d * DAY);
  const min = a => a.reduce((m, r) => !m || r.au < m.au ? r : m, null), next = ahead(60);
  return {past, next, next7: ahead(7), next30: ahead(30), all: [...past, ...next], insidePast: past.filter(r => r.dist < 1).length, insideNext: next.filter(r => r.dist < 1).length,
    closestPast: min(past), closestNext: min(next), largestNext: next.filter(r => r.size).reduce((m, r) => !m || r.size.m > m.size.m ? r : m, null),
    phaNext: next.every(r => r.pha != null) ? next.filter(r => r.pha).length : null, sentryNext: next.every(r => r.sentry != null) ? next.filter(r => r.sentry) : null};
}

/* ---------- fireballs ---------- */
function fireballs(j, now) {
  const t = r => ({...r, t: Date.parse(r.date.replace(' ', 'T') + 'Z')});
  const located = j.rows.map(t), unlocated = j.rows_unlocated ? j.rows_unlocated.map(t) : null, all = [...located, ...(unlocated || [])].sort((a, b) => b.t - a.t);
  const y1 = new Date(now).getUTCFullYear(), y0 = new Date(all.at(-1).t).getUTCFullYear(), years = Array.from({length: y1 - y0 + 1}, (_, i) => y0 + i);
  return {all, located, unlocated, total: all.length, last365: all.filter(r => within(r.t, now, 365)), withEnergy: all.filter(r => r.kt != null).length,
    missing: {velocity: all.filter(r => r.vel == null).length, altitude: all.filter(r => r.alt == null).length}, newest: all[0], since: y0,
    largest: all.reduce((m, r) => r.kt != null && (!m || r.kt > m.kt) ? r : m, null), perYear: years.map(y => [y, all.filter(r => new Date(r.t).getUTCFullYear() === y).length])};
}
/* marker area is proportional to impact energy, between a floor and a cap that the legend states */
const fireRadius = kt => kt == null ? 2.5 : Math.max(2.5, Math.min(22, 5.5 * Math.sqrt(kt)));

/* ---------- exoplanets ---------- */
/* size classes used by NASA's Kepler mission (Borucki et al. 2011, doi:10.1088/0004-637X/736/1/19), Earth radii */
const SIZES = [['Earth-size', 0, 1.25], ['Super-Earth-size', 1.25, 2], ['Neptune-size', 2, 6], ['Jupiter-size', 6, 15], ['Larger', 15, Infinity]];
function exoplanets(j, now) {
  const ix = Object.fromEntries(j.cols.map((c, i) => [c, i])), seen = new Set(), has = c => ix[c] != null, R = j.rows.filter(r => !seen.has(r[0]) && seen.add(r[0])), g = (r, c) => r[ix[c]];
  const year = new Date(now).getUTCFullYear(), measured = has('rade_calc') ? R.filter(r => g(r, 'pl_rade') != null && g(r, 'rade_calc') === 0) : null;
  const by = (c, rows = R) => { const m = {}; rows.forEach(r => { const k = g(r, c) ?? 'Not given'; m[k] = (m[k] || 0) + 1; }); return m; };
  const hosts = has('hostname') ? by('hostname') : null, radii = measured || R.filter(r => g(r, 'pl_rade') != null), near = R.filter(r => g(r, 'sy_dist') != null).reduce((m, r) => !m || g(r, 'sy_dist') < g(m, 'sy_dist') ? r : m, null);
  return {ix, rows: R, count: R.length, year, thisYear: R.filter(r => g(r, 'disc_year') === year).length, methods: by('discoverymethod'), transit: R.filter(r => g(r, 'discoverymethod') === 'Transit').length,
    hosts: hosts && Object.keys(hosts).length, multi: hosts && Object.values(hosts).filter(n => n > 1).length, measuredRadius: measured && measured.length, radiusKnown: radii.length,
    rocky: radii.filter(r => g(r, 'pl_rade') <= 1.6).length, earthSize: radii.filter(r => g(r, 'pl_rade') < 1.25).length, sizes: SIZES.map(([n, a, b]) => [n, radii.filter(r => g(r, 'pl_rade') >= a && g(r, 'pl_rade') < b).length]),
    massKinds: has('mass_prov') ? by('mass_prov') : null, nearest: near && {name: near[0], ly: g(near, 'sy_dist') * LY_PER_PC},
    missing: Object.fromEntries(['pl_rade', 'pl_bmasse', 'pl_orbper', 'sy_dist'].map(c => [c, R.filter(r => g(r, c) == null).length])), radii};
}
/* counts in equal steps of log10 */
function logBins(values, step = .25) { const v = clean(values).filter(x => x > 0).map(Math.log10); if (!v.length) return []; const b = x => Math.floor(x / step + 1e-9), c = {}; v.forEach(x => { c[b(x)] = (c[b(x)] || 0) + 1; }); const k = Object.keys(c).map(Number), a = Math.min(...k), z = Math.max(...k); return Array.from({length: z - a + 1}, (_, i) => ({from: 10 ** ((a + i) * step), to: 10 ** ((a + i + 1) * step), n: c[a + i] || 0})); }

/* ---------- space weather ---------- */
const flareRank = c => ({A: 0, B: 1, C: 2, M: 3, X: 4})[c?.[0]] * 1000 + parseFloat(c?.slice(1) || 0);   /* X10 > X2 > M9.9 */
const stormScale = kp => kp == null ? null : kp >= 9 - .01 ? 'G5' : kp >= 8 - .34 ? 'G4' : kp >= 7 - .34 ? 'G3' : kp >= 6 - .34 ? 'G2' : kp >= 5 - .34 ? 'G1' : null;
function spaceWeather(d, s, now, days = 90) {
  const cut = rows => rows == null ? null : rows.map(r => ({...r, ms: Date.parse(r.t)})).filter(r => within(r.ms, now, days)).sort((a, b) => a.ms - b.ms);
  const pairs = rows => rows == null ? null : rows.map(([t, v]) => ({t, v, ms: Date.parse(t)})).filter(r => within(r.ms, now, days));
  const top = (a, f) => (a || []).reduce((m, r) => f(r) != null && (!m || f(r) > f(m)) ? r : m, null);
  const flr = cut(d?.flr), cme = cut(d?.cme), gst = cut(d?.gst), kp = pairs(s?.kp), goes = pairs(s?.flares), speeds = cme && cme.filter(r => r.speed != null);
  /* null stays null: a feed with no data is "unknown", an empty list is "none recorded" */
  return {days, flr, cme, gst, kp, goes, speeds, fastest: top(speeds, r => r.speed), strongestStorm: top(gst, r => r.kp), strongestFlare: top(flr, r => flareRank(r.cls)), strongestGoes: top(goes, r => flareRank(r.v)),
    maxKp: top(kp, r => r.v), latestKp: kp && kp.at(-1) || null, goesSince: s?.flares_since ? Math.max(Date.parse(s.flares_since), now - days * DAY) : null, kpSince: s?.kp?.length ? Date.parse(s.kp[0][0]) : null,
    forecast: (s?.kp_forecast || []).map(([t, v, kind]) => ({t, v, kind, ms: Date.parse(t)}))};
}

/* ---------- Earth events ---------- */
/* one row per event, however many times it was observed */
const EC = ['id', 'title', 'categories', 'closed', 'first', 'last', 'observations', 'lon', 'lat', 'source_url'];
const unpack = d => d.rows.map(r => Object.fromEntries((d.cols || EC).map((c, i) => [c, r[i]])));
const isoMin = t => new Date(t).toISOString().slice(0, 16) + 'Z';
/* EONET API record -> the same row (one marker per event: its latest position) */
function digest(e) {
  const g = (e.geometry || []).filter(x => x && Number.isFinite(Date.parse(x.date))).sort((a, b) => Date.parse(a.date) - Date.parse(b.date)); if (!g.length) return null;
  let c = g.at(-1).coordinates, lon, lat;
  if (typeof c?.[0] === 'number') [lon, lat] = c;
  else { while (Array.isArray(c?.[0]?.[0])) c = c[0]; if (Array.isArray(c) && c.length > 1 && String(c[0]) === String(c.at(-1))) c = c.slice(0, -1); lon = mean((c || []).map(p => p[0])); lat = mean((c || []).map(p => p[1])); }
  if (lon != null && (lon < -180 || lon > 180)) lon = ((lon + 180) % 360 + 360) % 360 - 180;
  const ok = lat != null && lon != null && Math.abs(lat) <= 90;
  return {id: e.id, title: e.title, categories: (e.categories || []).map(x => x.id), closed: e.closed ? isoMin(e.closed) : null, first: isoMin(g[0].date), last: isoMin(g.at(-1).date), observations: new Set(g.map(x => x.date)).size, lon: ok ? lon : null, lat: ok ? lat : null, source_url: e.sources?.[0]?.url || null};
}
/* newer live records update the stored ones; the earliest first sighting is kept */
function mergeEvents(base, live) { const m = new Map(base.map(e => [e.id, e])); live.forEach(e => { const o = m.get(e.id); m.set(e.id, o ? {...e, first: o.first < e.first ? o.first : e.first, observations: Math.max(o.observations, e.observations)} : e); }); return [...m.values()]; }
function events(rows, now, days = 365) {
  const T = Date.parse, start = now - days * DAY, obs = rows.filter(e => T(e.last) > start && T(e.first) <= now), open = obs.filter(e => !e.closed), byCat = {}, openCat = {};
  const cat = e => e.categories[0] || 'other';   /* first category listed; an event with two is counted once */
  obs.forEach(e => { byCat[cat(e)] = (byCat[cat(e)] || 0) + 1; }); open.forEach(e => { openCat[cat(e)] = (openCat[cat(e)] || 0) + 1; });
  const sorted = o => Object.entries(o).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)), first = obs.filter(e => T(e.first) > start);
  const d = new Date(now), months = Array.from({length: 12}, (_, i) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 11 + i, 1)).toISOString().slice(0, 7)), perMonth = {};
  rows.forEach(e => { const m = e.first.slice(0, 7); if (months.includes(m)) { const k = cat(e); (perMonth[k] ||= Object.fromEntries(months.map(x => [x, 0])))[m]++; } });
  return {days, observed: obs, first, open, closed: obs.filter(e => e.closed && within(T(e.closed), now, days)), multi: obs.filter(e => e.categories.length > 1).length, byCat: sorted(byCat), openByCat: sorted(openCat), cat, months, perMonth,
    newest: first.reduce((m, e) => !m || e.first > m.first ? e : m, null), sightings: sum(obs.map(e => e.observations))};
}

/* ---------- data health ---------- */
/* Four different times are kept apart: checked, downloaded, published by the source, observed. */
function health(e, now, live) {
  if (!e || (!e.retrieved && !live)) return {state: 'UNAVAILABLE', why: e?.error || 'No copy of this dataset is available.'};
  const T = s => Date.parse(/^\d{4}-\d{2}$/.test(s) ? s + '-28T00:00Z' : s), H = 36e5, x = e.expect || {}, got = live || T(e.retrieved), age = (now - got) / H, feeds = Object.values(e.feeds || {});
  const lag = x.lag && e.latest && Number.isFinite(T(e.latest)) ? (now - T(e.latest)) / H : null;
  if (live && age < 1) return {state: 'LIVE', why: 'Read directly from the source by this page.'};
  if (age > (x.stale ?? 72)) return {state: 'STALE', why: 'No successful download for longer than this source should need.'};
  if (e.ok === false) return {state: 'CACHED', why: 'The last check failed; showing the last good copy. ' + (e.error || '')};
  if (feeds.some(f => !f.ok)) return {state: 'PARTIALLY AVAILABLE', why: 'Not refreshed: ' + Object.entries(e.feeds).filter(([, f]) => !f.ok).map(([k]) => k.toUpperCase()).join(', ') + '.'};
  if (age > (x.check ?? 24)) return {state: 'DELAYED', why: 'The scheduled refresh is running late.'};
  if (lag != null && lag > x.lag) return {state: 'DELAYED', why: 'The source has not published a newer observation when expected.'};
  return {state: 'CURRENT', why: 'Checked on schedule.'};
}

const api = {DAY, AU_KM, LD_KM, LD_PER_AU, LY_PER_PC, sum, mean, median, quantile, sd, percent, within, tQuantile, trend, rank, warmest, rolling, temperature, passTime, sizeFromH, size, asteroids,
  fireballs, fireRadius, SIZES, exoplanets, logBins, flareRank, stormScale, spaceWeather, unpack, digest, mergeEvents, events, health};
if (typeof module === 'object' && module.exports) module.exports = api; else root.Calc = api;
})(typeof window === 'object' ? window : globalThis);
