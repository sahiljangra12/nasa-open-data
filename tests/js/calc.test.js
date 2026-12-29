'use strict';
const test = require('node:test'), A = require('node:assert/strict'), C = require('../../calc.js');
const NOW = Date.parse('2026-12-29T10:00Z'), D = C.DAY, iso = t => new Date(t).toISOString();
const near = (a, b, tol = 1e-9) => A.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('missing values are skipped, not counted as zero', () => { A.equal(C.mean([1, null, 3]), 2); A.equal(C.mean([null]), null); A.equal(C.median([]), null); A.equal(C.percent(1, 0), null); });
test('quantiles and sd', () => { A.equal(C.median([1, 2, 3, 4]), 2.5); near(C.quantile([1, 2, 3, 4], .25), 1.75); near(C.sd([2, 4, 4, 4, 5, 5, 7, 9]), 2.13808993529939); });
test('t quantiles match printed tables', () => { near(C.tQuantile(.975, 10), 2.2281388, 1e-6); near(C.tQuantile(.975, 1), 12.7062047, 1e-5); near(C.tQuantile(.975, 200), 1.9718962, 1e-6); });
test('window is open at the start, closed at now', () => { A.equal(C.within(NOW, NOW, 7), true); A.equal(C.within(NOW + 1, NOW, 7), false); A.equal(C.within(NOW - 7 * D, NOW, 7), false); });
test('leap day: 365 days before 2024-12-29 is 2023-12-30', () => A.equal(iso(Date.parse('2024-12-29') - 365 * D).slice(0, 10), '2023-12-30'));

test('perfect line has the exact slope', () => { const t = C.trend(Array.from({length: 20}, (_, i) => [2000 + i, .02 * i])); near(t.slope, .02, 1e-12); });
test('no interval when points are too dependent', () => { const t = C.trend(Array.from({length: 12}, (_, i) => [i, i < 6 ? 0 : 1])); A.ok(t.neff < 12); const u = C.trend([[0, 0], [1, 1], [2, 0]]); A.equal(u.ci, null); });
test('autocorrelation widens the interval', () => { let v = 0; const p = Array.from({length: 60}, (_, i) => { v = .8 * v + Math.sin(i * 12.9898) * .1; return [i, i * .01 + v]; }); const t = C.trend(p); A.ok(t.neff < t.n); });

const G = (annual, monthly = [['2025-12', 1]]) => ({annual, monthly});
test('ties share a rank and are not cut off at ten', () => { const r = C.warmest([[1, 5], [2, 4], [3, 4], [4, 3]], 2); A.deepEqual(r.map(x => [x.year, x.rank]), [[1, 1], [3, 2], [2, 2]]); });
test('rolling mean needs every year', () => { const y = Array.from({length: 12}, (_, i) => [2000 + i, 1]); A.equal(C.rolling(y)[8], null); A.equal(C.rolling(y)[9], 1); A.equal(C.rolling(y.filter(r => r[0] !== 2005))[10], null); });
test('partial year is separate and compared like with like', () => { const m = []; for (const y of [2024, 2025, 2026]) for (let i = 1; i <= (y === 2026 ? 2 : 12); i++) m.push([`${y}-${String(i).padStart(2, '0')}`, i > 2 ? 9 : y - 2024]); const t = C.temperature(G([[2024, 1], [2025, 2]], m)); A.equal(t.last.year, 2025); A.deepEqual(t.partial, {year: 2026, months: 2, value: 2, rank: 1, of: 3}); });
test('no partial year once the year is complete', () => A.equal(C.temperature(G([[2025, 1]])).partial, null));

const P = (days, au, x = {}) => ({name: '(X)', des: 'X', au, h: 25, utc: iso(NOW + days * D), pha: false, sentry: false, ...x});
test('past and upcoming passes never mix', () => { const a = C.asteroids({rows: [P(-31, .001), P(-1, .001), P(0, .002), P(1, .03), P(6.9, .001), P(29, .02), P(61, .001)]}, NOW); A.deepEqual([a.past.length, a.next7.length, a.next30.length, a.next.length, a.insidePast, a.insideNext], [2, 2, 3, 3, 2, 1]); near(a.closestNext.au, .001); });
test('one lunar distance is judged before rounding', () => { const au = 384400 / 149597870.7; A.equal(C.asteroids({rows: [P(1, au * .999)]}, NOW).insideNext, 1); A.equal(C.asteroids({rows: [P(1, au * 1.0001)]}, NOW).insideNext, 0); });
test('older files: TDB text becomes UTC', () => A.equal(iso(C.passTime({date: '2027-Jan-01 00:00'})), '2026-12-31T23:58:50.816Z'));
test('size: measured beats estimated; estimate has a range', () => { A.deepEqual(C.size({diam_km: .34, h: 19}), {m: 340, est: false}); const s = C.size({h: 22}); A.ok(s.est && s.lo < s.m && s.m < s.hi); near(s.m, 141.4, .2); A.equal(C.size({h: null}), null); });
test('unknown hazard list is unknown, not "none"', () => { const a = C.asteroids({rows: [P(1, .01, {pha: null, sentry: null})]}, NOW); A.equal(a.phaNext, null); A.equal(a.sentryNext, null); });
test('no passes at all', () => { const a = C.asteroids({rows: []}, NOW); A.equal(a.closestNext, null); A.equal(a.largestNext, null); });

test('fireballs: totals, missing energy, empty years', () => { const f = C.fireballs({rows: [{date: '2026-12-01 00:00:00', lat: 1, lon: 1, kt: null, vel: null, alt: 1}, {date: '2023-12-01 00:00:00', lat: 1, lon: 1, kt: 440, vel: 1, alt: 1}], rows_unlocated: [{date: '2026-01-10 00:00:00', kt: .1, vel: null, alt: null}]}, NOW);
  A.deepEqual([f.total, f.located.length, f.unlocated.length, f.withEnergy, f.last365.length, f.missing.velocity], [3, 2, 1, 2, 2, 2]); A.deepEqual(f.perYear, [[2023, 1], [2024, 0], [2025, 0], [2026, 2]]); A.equal(f.largest.kt, 440); });
test('marker area follows energy', () => near(C.fireRadius(4) / C.fireRadius(1), 2));

const X = {cols: ['pl_name', 'disc_year', 'discoverymethod', 'pl_rade', 'pl_bmasse', 'pl_orbper', 'sy_dist', 'pl_eqt', 'hostname', 'sy_pnum', 'mass_prov', 'rade_calc'], rows: [['a b', 2026, 'Transit', 1, 1, 1, 10, 1, 'a', 2, 'Mass', 0], ['a c', 2020, 'Transit', 1.25, 1, 1, 10, 1, 'a', 2, 'Msini', 0], ['d b', 2020, 'Radial Velocity', 1, 1, 1, 1.3, 1, 'd', 1, 'M-R', 1], ['a b', 2026, 'Transit', 1, 1, 1, 10, 1, 'a', 2, 'Mass', 0], ['e b', null, 'Imaging', null, null, null, null, null, 'e', 1, null, null]]};
test('exoplanets: unique planets, hosts, measured radii only', () => { const x = C.exoplanets(X, NOW); A.deepEqual([x.count, x.hosts, x.multi, x.measuredRadius, x.earthSize, x.rocky, x.thisYear, x.transit], [4, 3, 1, 2, 1, 2, 1, 2]); A.equal(x.massKinds['Not given'], 1); near(x.nearest.ly, 4.24, .01); });
test('log bins keep every value once', () => { const v = [.1, .5, 1, 1, 10, 99, 100, 1000]; A.equal(C.sum(C.logBins(v).map(b => b.n)), v.length); A.deepEqual(C.logBins([]), []); });

const SW = {flr: [{t: iso(NOW - .5 * D), cls: 'M1.5'}, {t: iso(NOW - 20 * D), cls: 'X10.0'}, {t: iso(NOW - 50 * D), cls: 'X2.0'}], cme: [{t: iso(NOW - D * 2), speed: null}, {t: iso(NOW - D * 3), speed: 500}], gst: []};
test('space-weather windows', () => { A.deepEqual([1, 7, 30, 90].map(d => C.spaceWeather(SW, null, NOW, d).flr.length), [1, 1, 2, 3]); });
test('flare classes rank by strength, not text', () => A.equal(C.spaceWeather(SW, null, NOW, 90).strongestFlare.cls, 'X10.0'));
test('failed feed is null, quiet feed is empty', () => { const s = C.spaceWeather({cme: [], gst: []}, null, NOW); A.equal(s.flr, null); A.deepEqual(s.cme, []); A.equal(s.kp, null); });
test('CME without a speed counts as an event but not as a speed', () => { const s = C.spaceWeather(SW, null, NOW); A.equal(s.cme.length, 2); A.equal(s.speeds.length, 1); });
test('NOAA G scale from Kp, in thirds', () => A.deepEqual([4.33, 4.67, 5.33, 5.67, 6.67, 7.67, 8.67, 9].map(C.stormScale), [null, 'G1', 'G1', 'G2', 'G3', 'G4', 'G4', 'G5']));

const E = (id, first, last, closed, cats = ['wildfires'], observations = 1) => ({id, title: id, categories: cats, closed: closed == null ? null : iso(NOW - closed * D), first: iso(NOW - first * D).slice(0, 16) + 'Z', last: iso(NOW - last * D).slice(0, 16) + 'Z', observations, lon: 0, lat: 0});
test('observed, first observed, open and closed are different counts', () => { const v = C.events([E('a', 400, 3, null, ['floods', 'severeStorms'], 9), E('b', 20, 10, 8), E('c', 2, 1, null), E('d', 800, 500, 400)], NOW, 365); A.deepEqual([v.observed.length, v.first.length, v.open.length, v.closed.length, v.multi, v.sightings], [3, 2, 2, 1, 1, 11]); A.equal(C.events([E('a', 400, 3, null), E('b', 20, 10, 8)], NOW, 7).observed.length, 1); });
test('monthly bars count each event once', () => { const v = C.events([E('a', 2, 1, null, ['floods', 'snow'])], NOW, 365); A.equal(v.months.length, 12); A.equal(v.months.at(-1), '2026-12'); A.equal(C.sum(Object.values(v.perMonth).flatMap(Object.values)), 1); });
test('live digest: repeated times, polygons, bad coordinates', () => { const g = (d, c, type = 'Point') => ({date: d, type, coordinates: c}); const e = C.digest({id: 'x', title: 't', categories: [{id: 'floods'}], geometry: [g('2026-12-02T00:00Z', [[[0, 0], [4, 0], [4, 2], [0, 2], [0, 0]]], 'Polygon'), g('2026-12-01T00:00Z', [9, 9]), g('2026-12-01T00:00Z', [9, 9])]}); A.deepEqual([e.first, e.last, e.observations, e.lon, e.lat], ['2026-12-01T00:00Z', '2026-12-02T00:00Z', 2, 2, 1]); A.equal(C.digest({geometry: []}), null); A.equal(C.digest({geometry: [g('2026-12-01', [0, 95])]}).lat, null); });
test('live update keeps the first sighting', () => { const m = C.mergeEvents([E('a', 50, 9, null, ['floods'], 5)], [E('a', 8, 1, 0, ['floods'], 2)]); A.equal(m.length, 1); A.equal(m[0].observations, 5); A.ok(m[0].closed); A.equal(m[0].first, E('a', 50, 9).first); });

const H = (x = {}) => ({retrieved: iso(NOW - 36e5 * 2), checked: iso(NOW), ok: true, latest: iso(NOW - D), expect: {check: 14, stale: 72, lag: null}, ...x});
test('health states', () => { const s = (e, live) => C.health(e, NOW, live).state;
  A.equal(s(null), 'UNAVAILABLE'); A.equal(s({ok: false, error: 'x'}), 'UNAVAILABLE'); A.equal(s(H()), 'CURRENT'); A.equal(s(H({ok: false, error: 'HTTP 500'})), 'CACHED'); A.equal(s(H({feeds: {flr: {ok: false}, cme: {ok: true}}})), 'PARTIALLY AVAILABLE');
  A.equal(s(H({retrieved: iso(NOW - 36e5 * 20)})), 'DELAYED'); A.equal(s(H({retrieved: iso(NOW - 36e5 * 100)})), 'STALE'); A.equal(s(H(), NOW - 6e4), 'LIVE'); A.equal(s(H({expect: {check: 48, stale: 1080, lag: 1800}, latest: '2026-08'})), 'DELAYED'); });
test('monthly data is not stale after an hour', () => A.equal(C.health(H({latest: '2026-11', retrieved: iso(NOW - 36e5 * 30), expect: {check: 48, stale: 1080, lag: 1800}}), NOW).state, 'CURRENT'));
