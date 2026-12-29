/* NASA Open Data Atlas - dashboards. Numbers come from calc.js, data and status from atlas.js.
   Each dashboard loads, fails and refreshes on its own. */
{
const {esc, href, fmt, sgn, dshort, dlong, stampUTC, ago, plural} = Atlas, $ = s => document.querySelector(s);
const kpis = (el, arr) => { $(el).innerHTML = arr.map(([v, l, u]) => `<div class="kpi"><b>${esc(v)}${u ? `<small>${esc(u)}</small>` : ''}</b><span>${esc(l)}</span></div>`).join(''); };
const say = (sel, text) => { const el = $(sel); el.classList.remove('err'); el.textContent = text; };
const monthName = (id, o = {month: 'long', year: 'numeric'}) => Atlas.utc(id + '-01T00:00Z', o);
const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const press = (el, b) => el.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));

if (window.Chart) {
  Chart.defaults.color = '#97a3bb';
  Chart.defaults.borderColor = 'rgba(160,185,255,.09)';
  Chart.defaults.font.family = 'Inter, system-ui, sans-serif';
  Chart.defaults.font.size = 12;
  Chart.defaults.plugins.legend.labels.boxWidth = 10;
  Chart.defaults.plugins.legend.labels.boxHeight = 10;
  Chart.defaults.plugins.tooltip.backgroundColor = '#0d1426';
  Chart.defaults.plugins.tooltip.borderColor = 'rgba(160,185,255,.25)';
  Chart.defaults.plugins.tooltip.borderWidth = 1;
  Chart.defaults.plugins.tooltip.padding = 10;
  Chart.defaults.maintainAspectRatio = false;
  Chart.defaults.animation.duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 600;
}
const charts = {}, titles = {}, waiting = {}, seen = new Set();
const drawNow = id => { seen.add(id); const cfg = waiting[id]; if (cfg) { delete waiting[id]; charts[id] = new Chart(document.getElementById(id), cfg); } return charts[id]; };
const near = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { near.unobserve(e.target); if (e.target.id === 'fMap') { mapSeen = true; if (fireballs.f) fireballs.map(fireballs.f, Date.now()); } else drawNow(e.target.id); } }), {rootMargin: '500px 0px'}) : null;
let mapSeen = !near;
document.querySelectorAll('canvas, #fMap').forEach(c => near ? near.observe(c) : seen.add(c.id));
addEventListener('beforeprint', () => Object.keys(waiting).forEach(drawNow));
/* first call draws; later calls update in place and keep series the reader has switched off */
const draw = (id, cfg, title, alt) => {
  const el = document.getElementById(id); if (!el || !window.Chart) return;
  titles[id] = title; el.setAttribute('role', 'img'); el.setAttribute('aria-label', `${title}. ${alt || ''} The values are in the table under "Data, methods and downloads".`);
  const c = charts[id];
  if (!c) { if (seen.has(id)) charts[id] = new Chart(el, cfg); else waiting[id] = cfg; return; }   /* off-screen charts wait until they are near */
  const off = new Set(c.data.datasets.filter((d, i) => !c.isDatasetVisible(i)).map(d => d.label));
  c.data = cfg.data; c.options = cfg.options; c.data.datasets.forEach((d, i) => c.setDatasetVisibility(i, !off.has(d.label))); c.update('none');
};
const note = (id, html) => { const el = $(id); el.hidden = !html; el.innerHTML = html || ''; };
/* a UTC time axis with evenly spaced ticks at midnight (or full hours for a one-day window) */
const timeAxis = (min, max) => { const H = 36e5, room = innerWidth < 600 ? 5 : 8, step = [3, 6, 24, 48, 72, 168, 336, 720].map(h => h * H).find(z => (max - min) / z <= room) || 1440 * H;
  return {type: 'linear', min, max, grid: {display: false}, afterBuildTicks: a => { a.ticks = []; for (let t = Math.ceil(min / step) * step; t <= max; t += step) a.ticks.push({value: t}); }, ticks: {autoSkip: false, maxRotation: 0, callback: v => step < 24 * H ? new Date(v).toISOString().slice(11, 16) : dshort(v)}}; };
const whole = {ticks: {precision: 0}};

/* diverging colour for temperature anomalies */
function tColor(v) {
  const stops = [[-0.6,[8,48,107]],[-0.3,[66,146,198]],[0,[247,247,247]],[0.4,[251,146,114]],[0.8,[203,24,29]],[1.3,[103,0,13]]];
  v = Math.max(stops[0][0], Math.min(stops.at(-1)[0], v));
  for (let i = 1; i < stops.length; i++) if (v <= stops[i][0]) {
    const [a, ca] = stops[i-1], [b, cb] = stops[i], t = (v - a) / (b - a);
    return `rgb(${ca.map((x, j) => Math.round(x + (cb[j] - x) * t)).join(',')})`;
  }
}

/* ---------------- Global temperature ---------------- */
let range = 1880;
const climate = {
  id: 'climate', name: 'Global temperature', view: 'current view', files: ['gistemp'],
  render([g]) {
    const t = Calc.temperature(g), yy = t.last.year, ties = t.top.length > 10 ? ` (${t.top.length} years, because of a tie)` : '', p = t.partial;
    say('#tFind', `${yy} was ${fmt(Math.abs(t.last.value), 2)} °C ${t.last.value >= 0 ? 'above' : 'below'} the 1951–1980 average, the ${t.last.rank === 1 ? 'warmest' : ordinal(t.last.rank) + ' warmest'} complete year since 1880. The ten warmest${ties} have all come since ${t.oldestTop}.` +
      (p ? ` ${p.year} so far (January to ${monthName(t.month.id, {month: 'long'})}) averages ${sgn(p.value)} °C, ${p.rank === 1 ? 'the highest' : ordinal(p.rank) + ' highest'} for those months; it is not a final annual value.` : ''));
    kpis('#tKpi', [[sgn(t.last.value), `${yy}, latest full year`, '°C'], [sgn(t.month.value), `${monthName(t.month.id)}, latest month`, '°C'],
      [t.warmest.map(r => r.year).join(', '), `Warmest year (${sgn(t.warmest[0].value)} °C)`], [t.change == null ? '—' : sgn(t.change), `Last 10 years vs 1880–1909`, '°C']]);
    const st = $('#tStripes'); st.innerHTML = g.annual.map(([y, v]) => `<i style="background:${tColor(v)}" title="${y}: ${sgn(v)} °C"></i>`).join('');
    st.setAttribute('aria-label', `Warming stripes, ${g.annual[0][0]} to ${yy}: from mostly blue (cooler than 1951–1980) to deep red (warmer).`);
    this.years(g, t);
    const top = t.top, tied = r => top.filter(x => x.rank === r.rank).length > 1;
    draw('tTop', {type: 'bar', data: {labels: top.map(r => r.year + (tied(r) ? ' =' : '')), datasets: [{label: 'Annual anomaly', data: top.map(r => r.value), backgroundColor: top.map(r => tColor(r.value)), borderRadius: 4}]},
      options: {indexAxis: 'y', plugins: {legend: {display: false}, tooltip: {callbacks: {label: c => `${sgn(c.raw)} °C, rank ${top[c.dataIndex].rank}${tied(top[c.dataIndex]) ? ' (tied)' : ''}`}}}, scales: {x: {beginAtZero: true, title: {display: true, text: '°C vs 1951–1980'}}, y: {grid: {display: false}, ticks: {autoSkip: false}}}}},
      'Warmest years on record', top.map(r => `${r.year}: ${sgn(r.value)} °C`).join('; ') + '.');
    const m = g.monthly.slice(-36);
    draw('tMonth', {type: 'bar', data: {labels: m.map(r => monthName(r[0], {month: 'short', year: '2-digit'})), datasets: [{label: 'Monthly anomaly', data: m.map(r => r[1]), backgroundColor: m.map(r => tColor(r[1])), borderRadius: 3}]},
      options: {plugins: {legend: {display: false}, tooltip: {callbacks: {label: c => `${sgn(c.raw)} °C`}}}, scales: {x: {grid: {display: false}, ticks: {maxTicksLimit: 12}}, y: {beginAtZero: true, title: {display: true, text: '°C vs 1951–1980'}}}}},
      'Monthly temperature anomaly, last 36 months', `Latest: ${monthName(t.month.id)}, ${sgn(t.month.value)} °C.`);
  },
  years(g, t) {
    const roll = Calc.rolling(g.annual), a = g.annual.map((r, i) => [...r, roll[i]]).filter(r => r[0] >= range), tr = Calc.trend(a), line = range > 1880 && tr;
    draw('tChart', {data: {labels: a.map(r => r[0]), datasets: [
      {type: 'bar', label: 'Annual anomaly', data: a.map(r => r[1]), backgroundColor: a.map(r => tColor(r[1])), borderWidth: 0, barPercentage: 1, categoryPercentage: .92, order: 2},
      {type: 'line', label: '10-year mean', data: a.map(r => r[2]), borderColor: '#ffffff', borderWidth: 2, pointRadius: 0, tension: 0, spanGaps: false, order: 1},
      ...(line ? [{type: 'line', label: 'Linear trend', data: a.map(r => tr.intercept + tr.slope * r[0]), borderColor: '#2997ff', borderDash: [6, 5], borderWidth: 2, pointRadius: 0, tension: 0, order: 0}] : [])]},
      options: {interaction: {mode: 'index', intersect: false}, scales: {x: {ticks: {maxTicksLimit: innerWidth < 600 ? 6 : 9, maxRotation: 0}, grid: {display: false}}, y: {title: {display: true, text: '°C vs 1951–1980'}}},
        plugins: {tooltip: {callbacks: {label: c => c.raw == null ? null : `${c.dataset.label}: ${sgn(c.raw)} °C`}}}}},
      `Annual temperature anomaly, ${a[0][0]}–${a.at(-1)[0]}`, `Latest: ${sgn(a.at(-1)[1])} °C.`);
    note('#tTrend', `Trend ${tr.from}–${tr.to}: <b>${sgn(tr.slope * 10)} °C per decade</b>` + (tr.ci ? ` (95% interval ${fmt((tr.slope - tr.ci) * 10, 2)} to ${fmt((tr.slope + tr.ci) * 10, 2)})` : ' (too few independent years for an interval)') +
      `. Least squares, with the interval widened because neighbouring years are alike.${range === 1880 ? ' Warming was not steady over the whole record, so a shorter period describes it better.' : ''}`);
  },
  exports([g]) { const roll = Calc.rolling(g.annual), rows = f => g.annual.map((r, i) => [r[0], r[1], roll[i]]).filter(f), c = ['year', 'anomaly_C', 'trailing_10yr_mean_C'];
    return {all: [['month', 'anomaly_C'], g.monthly, 'monthly values, complete record'], view: [c, rows(r => r[0] >= range), `annual values, ${range} onwards`], table: [c, rows(() => true).reverse()]}; }
};
$('#tRange').onclick = e => { const b = e.target.closest('button'); if (!b) return; press($('#tRange'), b); range = b.dataset.r === '30' ? (climate.data ? climate.data[0].annual.at(-1)[0] - 29 : 1996) : +b.dataset.r; if (climate.data) climate.years(climate.data[0]); };

/* ---------------- Asteroid close approaches ---------------- */
let ahead = 60, clock = Date.now();
const sizeText = z => z ? (z.est ? '~' : '') + fmt(+z.m.toPrecision(z.est ? 2 : 3)) : '—', sizeRange = z => z?.est ? `${fmt(+z.lo.toPrecision(2))}–${fmt(+z.hi.toPrecision(2))} m` : '';
const ld = r => fmt(r.dist, 2), hhmm = t => new Date(t).toISOString().slice(11, 16);
const asteroids = {
  id: 'asteroids', name: 'Asteroid flybys', view: 'current view', files: ['closeapproach'],
  render([j], now) {
    const a = Calc.asteroids(j, now), cp = a.closestPast, cn = a.closestNext, big = a.largestNext; clock = now;
    say('#aFind', `Upcoming: ${plural(a.next.length, 'known asteroid')} within ${fmt(j.max_ld, 1)} Moon distances in the next 60 days (${a.next7.length} in 7 days, ${a.next30.length} in 30), ${a.insideNext ? a.insideNext : 'none'} closer than the Moon. ` +
      `Past 30 days: ${plural(a.past.length, 'pass', 'passes')}, ${a.insidePast || 'none'} closer than the Moon${cp ? `; the closest was ${cp.label} at ${ld(cp)} Moon distances on ${dshort(cp.t)}` : ''}. ` +
      'Most small asteroids are found only days before or after they pass, so the upcoming count is always incomplete.');
    kpis('#aKpi', [[fmt(a.next.length), 'Known upcoming passes, next 60 days'], [fmt(a.past.length), `Passes in the last 30 days, ${a.insidePast} inside the Moon's distance`],
      [cn ? ld(cn) : '—', cn ? `Closest upcoming: ${cn.label}, ${dshort(cn.t)}` : 'Closest upcoming', cn && 'LD'], [sizeText(big?.size), big ? `Largest upcoming: ${big.label}${big.size.est ? `, estimated ${sizeRange(big.size)}` : ', measured'}` : 'Largest upcoming', big && 'm']]);
    const pt = r => ({x: r.t, y: r.dist, r: r.size ? Math.max(2.5, Math.min(14, 1.6 * Math.log2(r.size.m))) : 3, o: r});
    draw('aChart', {type: 'bubble', data: {datasets: [{label: 'Already passed', data: a.past.map(pt), backgroundColor: 'rgba(151,163,187,.45)', borderColor: 'rgba(151,163,187,.8)'}, {label: 'Upcoming', data: a.next.map(pt), backgroundColor: 'rgba(76,134,255,.55)', borderColor: '#8fb3ff'}]},
      options: {scales: {x: timeAxis(now - 31 * 864e5, now + 61 * 864e5), y: {beginAtZero: true, title: {display: true, text: 'Nominal miss distance (Moon distances)'}}},
        plugins: {tooltip: {callbacks: {label: c => { const r = c.raw.o; return [`${r.label} · ${dlong(r.t)}, ${hhmm(r.t)} UTC`, `${ld(r)} LD (${fmt(+r.km.toPrecision(3))} km) · ${fmt(r.v, 1)} km/s`, ...(r.au_min != null ? [`3-sigma range ${fmt(r.au_min * Calc.LD_PER_AU, 2)}–${fmt(r.au_max * Calc.LD_PER_AU, 2)} LD`] : []), r.size ? `${sizeText(r.size)} m across${r.size.est ? `, plausibly ${sizeRange(r.size)}` : ' (measured)'}` : 'size unknown']; }}}}},
      plugins: [{id: 'today', afterDatasetsDraw(ch) { const x = ch.scales.x.getPixelForValue(clock), {top, bottom} = ch.chartArea, g = ch.ctx; g.save(); g.strokeStyle = 'rgba(252,61,33,.8)'; g.lineWidth = 1; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(x, top); g.lineTo(x, bottom); g.stroke(); g.fillStyle = '#ff8b73'; g.font = '600 11px Inter'; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillText('Today', x + 5, top + 12); g.restore(); }}]},
      'Asteroid passes: past 30 days and next 60', `${a.past.length} passed, ${a.next.length} known upcoming.`);
    this.a = a; this.list();
    const s = a.sentryNext; note('#aRisk', (s == null ? 'JPL\'s impact-risk list was not available at the last refresh. ' : s.length ? `On JPL's Sentry list: ${s.map(r => esc(r.label)).join(', ')}. Sentry tracks small, long-term impact probabilities for future years, not danger on this pass. ` : 'None of these upcoming objects is on JPL\'s Sentry impact-risk list. ') +
      (a.phaNext == null ? '' : `${a.phaNext || 'None'} ${a.phaNext === 1 ? 'is' : 'are'} in the "potentially hazardous" class, a rule about size and orbit rather than a forecast. `) + '<a href="https://cneos.jpl.nasa.gov/sentry/" target="_blank" rel="noopener">Sentry</a>');
  },
  rows() { return ahead === 7 ? this.a.next7 : ahead === 30 ? this.a.next30 : this.a.next; },
  list() {
    $('#aTbl').innerHTML = this.rows().map(r => `<tr><td><a href="https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${encodeURIComponent(r.des)}" target="_blank" rel="noopener">${esc(r.label)}</a>${r.dist < 1 ? ' <span class="tag">inside Moon</span>' : ''}${r.pha ? ' <span class="tag" title="JPL class based on size and orbit; not a prediction">PHA class</span>' : ''}</td><td title="${r.t_sigma ? `Time uncertain by ${esc(r.t_sigma)} (h:min, 3 sigma)` : ''}">${esc(dshort(r.t))}, ${hhmm(r.t)}</td><td class="n">${ld(r)}</td><td class="n hide-s" title="${esc(sizeRange(r.size))}">${r.size ? sizeText(r.size) + ' m' : '—'}</td></tr>`).join('') || `<tr><td colspan="4">No known passes in the next ${ahead} days.</td></tr>`;
  },
  exports() { const c = ['designation', 'name', 'close_approach_utc', 'time_uncertainty_3sigma', 'distance_au', 'distance_min_au', 'distance_max_au', 'distance_LD', 'distance_km', 'relative_speed_km_s', 'H_mag', 'diameter_km_measured', 'diameter_m_estimated_albedo_0.14', 'potentially_hazardous_class', 'on_sentry_list'],
    f = r => [r.des, r.label, new Date(r.t).toISOString().slice(0, 19) + 'Z', r.t_sigma, r.au, r.au_min, r.au_max, r.dist, r.km, r.v, r.h, r.diam_km, r.size?.est ? Math.round(r.size.m) : null, r.pha, r.sentry]; return {all: [c, this.a.all.map(f), 'past 30 days and next 60'], view: [c, this.rows().map(f), `next ${ahead} days`], table: [['Object', 'Time (UTC)', 'Moon distances', 'km/s'], this.a.all.map(r => [r.label, new Date(r.t).toISOString().slice(0, 16).replace('T', ' '), ld(r), fmt(r.v, 1)])]}; }
};
$('#aRange').onclick = e => { const b = e.target.closest('button'); if (!b) return; press($('#aRange'), b); ahead = +b.dataset.r; if (asteroids.a) asteroids.list(); };

/* ---------------- Fireballs ---------------- */
let fireMap, fireLayer;
const place = r => r.lat == null ? 'location not reported' : `${Math.abs(r.lat).toFixed(1)}°${r.lat >= 0 ? 'N' : 'S'}, ${Math.abs(r.lon).toFixed(1)}°${r.lon >= 0 ? 'E' : 'W'}`;
const energy = kt => kt == null ? 'not reported' : fmt(kt, kt < 1 ? 3 : kt < 10 ? 1 : 0) + ' kt';
const fireballs = {
  id: 'fireballs', name: 'Fireballs', files: ['fireballs'],
  render([j], now) {
    const f = Calc.fireballs(j, now), y = new Date(now).getUTCFullYear(), n = f.newest, all = f.unlocated != null; this.f = f;
    say('#fFind', `${plural(f.total, all ? 'fireball' : 'located fireball')} reported since ${f.since}${all ? `, ${fmt(f.located.length)} with a known location` : ''}; ${f.last365.length} in the past 12 months. This is not a complete count: it holds what US government sensors detected and released, sometimes weeks later, so recent months can still fill in.`);
    kpis('#fKpi', [[fmt(f.located.length), 'Fireballs with a known location' + (all ? `, of ${fmt(f.total)} reported` : '')], [fmt(f.last365.length), 'Reported in the last 12 months'],
      [f.largest ? fmt(f.largest.kt, f.largest.kt < 10 ? 1 : 0) : '—', f.largest ? `Largest estimated impact energy, ${dlong(f.largest.t)}` : 'Largest', f.largest && 'kt'], [dshort(n.t), `Latest report, ${place(n)}`]]);
    draw('fYear', {type: 'bar', data: {labels: f.perYear.map(r => r[0]), datasets: [{label: 'Fireballs', data: f.perYear.map(r => r[1]), backgroundColor: f.perYear.map(r => r[0] === y ? '#ffd166' : 'rgba(255,179,71,.7)'), borderRadius: 3}]},
      options: {plugins: {legend: {display: false}, tooltip: {callbacks: {label: c => `${plural(c.raw, 'fireball')}${+c.label === y ? ' (year so far)' : ''}`}}}, scales: {x: {grid: {display: false}, ticks: {maxTicksLimit: 8}}, y: {beginAtZero: true, ...whole}}}},
      'Fireball reports per year', `${y} so far: ${f.perYear.at(-1)[1]}.`);
    $('#fYearSub').textContent = all ? 'All reported events; the latest year is unfinished' : 'With a known location; the latest year is unfinished';
    if (mapSeen) this.map(f, now);
  },
  map(f, now) {
    if (!window.L) { $('#fMap').innerHTML = '<p class="err" style="padding:20px">The map library did not load. The locations are in the table below.</p>'; return; }
    if (!fireMap) {
      fireMap = L.map('fMap', {worldCopyJump: true, minZoom: 1, scrollWheelZoom: false, preferCanvas: true}).setView([15, 0], innerWidth < 700 ? 1 : 2);
      L.tileLayer('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png', {maxNativeZoom: 7, maxZoom: 8, attribution: 'NASA GIBS Black Marble'}).addTo(fireMap); fireLayer = L.layerGroup().addTo(fireMap);
    }
    fireLayer.clearLayers();
    [...f.located].sort((a, b) => (b.kt || 0) - (a.kt || 0)).forEach(r => L.circleMarker([r.lat, r.lon], {radius: Calc.fireRadius(r.kt), color: '#ffd166', weight: 1, fillColor: Calc.within(r.t, now, 365) ? '#fc3d21' : '#ffb347', fillOpacity: .5})
      .bindPopup(`<b>${esc(dlong(r.t))}</b><br>${esc(place(r))}<br>Impact energy: ${esc(energy(r.kt))}<br>Altitude: ${r.alt != null ? esc(fmt(r.alt, 1)) + ' km' : 'not reported'}<br>Speed: ${r.vel != null ? esc(fmt(r.vel, 1)) + ' km/s' : 'not reported'}`).addTo(fireLayer));
  },
  exports() { const c = ['time_utc', 'lat_deg', 'lon_deg', 'altitude_km', 'velocity_km_s', 'radiated_energy_1e10_J', 'impact_energy_kt'], f = r => [new Date(r.t).toISOString().slice(0, 19) + 'Z', r.lat, r.lon, r.alt, r.vel, r.e, r.kt];
    return {all: [c, this.f.all.map(f), 'all reported events'], table: [['Date', 'Location', 'Impact energy', 'Speed'], this.f.all.map(r => [dlong(r.t), place(r), energy(r.kt), r.vel == null ? 'not reported' : fmt(r.vel, 1) + ' km/s'])]}; }
};

/* ---------------- Exoplanets ---------------- */
const METHODS = [['Transit', '#c69cff'], ['Radial Velocity', '#4c86ff'], ['Microlensing', '#3ddc97'], ['Imaging', '#ffb347'], ['Other', '#97a3bb']];
const DIST = {pl_rade: ['Radius', 'Earth radii', .1], pl_bmasse: ['Mass', 'Earth masses', .5], pl_orbper: ['Orbital period', 'days', .5], sy_dist: ['Distance', 'parsecs', .25]};
let dist = 'pl_rade';
const exoplanets = {
  id: 'exoplanets', name: 'Exoplanets', files: ['exoplanets'],
  render([j], now) {
    const x = Calc.exoplanets(j, now), i = x.ix, R = x.rows, meth = r => METHODS.some(([m]) => m === r[i.discoverymethod]) ? r[i.discoverymethod] : 'Other', known = x.measuredRadius != null; this.x = x;
    say('#xFind', `${fmt(x.count)} confirmed planets beyond the Sun${x.hosts ? `, around ${fmt(x.hosts)} stars or systems (${fmt(x.multi)} with more than one known planet)` : ''}. ${Math.round(Calc.percent(x.transit, x.count))}% were found by watching a star dim as a planet crossed it, a method that favours large planets on short orbits. The totals show what our telescopes can find, not how common planets are.`);
    kpis('#xKpi', [[fmt(x.count), 'Confirmed exoplanets'], [fmt(x.thisYear), `Added with a ${x.year} discovery year`], [fmt(x.rocky), `Up to 1.6 Earth radii${known ? `, of ${fmt(x.measuredRadius)} with a measured radius` : ''}. Similar size does not mean Earth-like`],
      [x.nearest ? fmt(x.nearest.ly, 1) : '—', x.nearest ? `Nearest system: ${x.nearest.name.replace(/ [a-z]$/, '')}` : 'Nearest', 'ly']]);
    const ys = R.map(r => r[i.disc_year]).filter(Boolean), y0 = Math.min(...ys), years = Array.from({length: Math.max(...ys) - y0 + 1}, (_, k) => y0 + k), n = {}; R.forEach(r => { const k = meth(r) + r[i.disc_year]; n[k] = (n[k] || 0) + 1; });
    draw('xYear', {type: 'bar', data: {labels: years, datasets: METHODS.map(([m, c]) => ({label: m, backgroundColor: c, data: years.map(y => n[m + y] || 0)}))},
      options: {interaction: {mode: 'index', intersect: false}, scales: {x: {stacked: true, grid: {display: false}, ticks: {maxTicksLimit: 10}}, y: {stacked: true, ...whole, title: {display: true, text: 'Planets'}}}}}, 'Exoplanet discoveries per year, by method', `${fmt(x.transit)} of ${fmt(x.count)} by transit.`);
    const measured = r => !known || r[i.rade_calc] === 0;
    draw('xScatter', {type: 'scatter', data: {datasets: METHODS.map(([m, c]) => ({label: m, backgroundColor: c + 'aa', pointRadius: 1.8, pointHoverRadius: 5, data: R.filter(r => meth(r) === m && r[i.pl_orbper] > 0 && r[i.pl_rade] > 0 && measured(r)).map(r => ({x: r[i.pl_orbper], y: r[i.pl_rade], n: r[0]}))}))},
      options: {scales: {x: {type: 'logarithmic', grid: {display: false}, title: {display: true, text: 'Orbital period (days, log scale)'}, ticks: {maxRotation: 0, autoSkip: false, callback: v => ({0.1: '0.1', 1: '1', 10: '10', 100: '100', 1000: '1k', 10000: '10k', 100000: '100k'})[v] ?? ''}}, y: {type: 'logarithmic', title: {display: true, text: 'Radius (Earth = 1, log scale)'}, ticks: {callback: v => [0.5, 1, 2, 5, 10, 20].includes(v) ? v : ''}}},
        plugins: {tooltip: {callbacks: {label: c => `${c.raw.n}: ${fmt(c.raw.y, 2)} R⊕, ${fmt(c.raw.x, c.raw.x < 10 ? 2 : 0)} days`}}}}}, 'Planet size against orbital period', 'Both axes are logarithmic.');
    if (known) $('#xScatSub').textContent = 'Measured radius (Earth = 1) against orbital period, log scales. Radii only estimated from mass are left out.';
    if ($('#xMore').open) this.dist();
  },
  dist() {
    const x = this.x, i = x.ix, [name, unit, step] = DIST[dist], src = dist === 'pl_rade' ? x.radii : x.rows, v = src.map(r => r[i[dist]]), bins = Calc.logBins(v, step), q = p => Calc.quantile(v, p), g = n => fmt(+n.toPrecision(3), n < 10 ? 2 : 0), lab = n => +n.toPrecision(2) + '';
    draw('xDist', {type: 'bar', data: {labels: bins.map(b => lab(b.from)), datasets: [{label: 'Planets', data: bins.map(b => b.n), backgroundColor: '#c69cff', barPercentage: 1, categoryPercentage: .94}]},
      options: {plugins: {legend: {display: false}, tooltip: {callbacks: {title: c => `${lab(bins[c[0].dataIndex].from)} to ${lab(bins[c[0].dataIndex].to)} ${unit}`, label: c => plural(c.raw, 'planet')}}}, scales: {x: {grid: {display: false}, title: {display: true, text: `${name} (${unit}, equal steps on a log scale; label = lower edge)`}}, y: {beginAtZero: true, ...whole}}}},
      `Exoplanets by ${name.toLowerCase()}`, `Median ${g(q(.5))} ${unit}.`);
    const has = v.filter(z => z != null).length, mk = x.massKinds;
    $('#xDistNote').textContent = `${fmt(has)} of ${fmt(x.count)} planets have a ${dist === 'pl_rade' && x.measuredRadius != null ? 'measured radius' : 'value'}; median ${g(q(.5))}, middle half ${g(q(.25))} to ${g(q(.75))} ${unit}.` +
      (dist === 'pl_rade' ? ' By size: ' + x.sizes.map(([n, c]) => `${n} ${fmt(c)}`).join(', ') + '. These are Kepler mission size classes; size alone says nothing about habitability.' : '') +
      (dist === 'pl_bmasse' && mk ? ` Of all planets, ${fmt(mk.Mass || 0)} have a measured mass, ${fmt((mk.Msini || 0) + (mk['Msin(i)/sin(i)'] || 0))} a minimum mass or one derived from it, and ${fmt(mk['M-R'] || 0)} only an estimate from their radius.` : '');
  },
  exports([j]) { const c = ['planet', 'discovery_year', 'discovery_method', 'radius_earth', 'mass_earth', 'orbital_period_days', 'distance_pc', 'equilibrium_temp_K', 'host_star', 'planets_in_system', 'mass_type', 'radius_is_estimated', 'controversial']; return {all: [c.slice(0, j.cols.length), j.rows, 'one row per confirmed planet'], table: [['Planet', 'Year', 'Method', 'Radius (Earth = 1)'], [...j.rows].sort((a, b) => (b[1] || 0) - (a[1] || 0)).slice(0, 200).map(r => [r[0], r[1], r[2], r[3] == null ? '—' : fmt(r[3], 2) + (r[11] ? ' (estimated)' : '')]), 'The 200 most recent; the CSV has every planet.']}; }
};
$('#xMore').addEventListener('toggle', () => { if ($('#xMore').open && exoplanets.x) exoplanets.dist(); });
$('#xPick').onclick = e => { const b = e.target.closest('button'); if (!b) return; press($('#xPick'), b); dist = b.dataset.k; if (exoplanets.x) exoplanets.dist(); };

/* ---------------- Space weather ---------------- */
let win = 90, kpLive = null;
const span = d => d === 1 ? '24 hours' : d + ' days', num0 = (a, f = a => fmt(a.length)) => a == null ? '—' : f(a), kpv = v => fmt(v, 2);
const spaceweather = {
  id: 'spaceweather', name: 'Space weather', view: 'current view', files: ['donki', 'swpc'], optional: ['swpc'],
  render([d, s0], now) {
    const s = s0 || kpLive ? {...s0, ...(kpLive ? {kp: [...new Map([...(s0?.kp || []), ...kpLive.kp])], kp_forecast: kpLive.kp_forecast} : {})} : null, w = Calc.spaceWeather(d, s, now, win), T = span(win); this.w = w;
    const fe = Atlas.entry('donki')?.feeds || {}, gone = k => d[k] == null, down = ['flr', 'cme', 'gst'].filter(gone), old = ['flr', 'cme', 'gst'].filter(k => !gone(k) && d[k + '_stale']), NM = {flr: 'flares', cme: 'coronal mass ejections', gst: 'geomagnetic storms'};
    const strong = w.goes && w.goes.filter(r => /^[CMX]/.test(r.v)), part = [];
    if (w.cme) part.push(`${w.cme.length ? plural(w.cme.length, 'coronal mass ejection') : 'No coronal mass ejections'} in DONKI for the past ${T}` + (w.fastest ? `; the fastest was measured at ${fmt(w.fastest.speed)} km/s on ${dshort(w.fastest.t)}` : ''));
    if (w.gst) part.push(w.strongestStorm ? `the strongest geomagnetic storm reached Kp ${kpv(w.strongestStorm.kp)} (NOAA ${Calc.stormScale(w.strongestStorm.kp) || 'below G1'}) on ${dshort(w.strongestStorm.t)}` : w.gst.length ? 'storms were logged without a Kp value' : 'no geomagnetic storms were logged');
    if (w.latestKp) part.push(`the latest 3-hour Kp from NOAA is ${kpv(w.latestKp.v)} (${dshort(w.latestKp.ms)}, ${hhmm(w.latestKp.ms)} UTC)`);
    say('#sFind', part.map(p => p[0].toUpperCase() + p.slice(1)).join('. ') + (part.length ? '.' : '') + (down.length ? ` No data available for ${down.map(k => NM[k]).join(' and ')}; that is a gap in the data, not a quiet Sun.` : '') + (old.length ? ` Not refreshed at the last check, showing the last good copy: ${old.map(k => NM[k] + (fe[k]?.retrieved ? ` (from ${stampUTC(fe[k].retrieved)})` : '')).join(', ')}.` : ''));
    kpis('#sKpi', [[num0(w.cme), `Coronal mass ejections, ${T}`], [w.fastest ? fmt(w.fastest.speed) : '—', w.fastest ? 'Fastest eruption' : 'Fastest eruption: none measured', w.fastest && 'km/s'],
      [num0(w.flr), w.flr ? `Solar flares logged by DONKI${w.strongestFlare ? `, strongest ${w.strongestFlare.cls}` : ''}` : 'Solar flares (feed unavailable)'], [num0(w.gst), w.gst ? `Geomagnetic storms${w.strongestStorm ? ` (max Kp ${kpv(w.strongestStorm.kp)})` : ''}` : 'Geomagnetic storms (feed unavailable)']]);
    const x = timeAxis(now - win * 864e5, now), sp = w.speeds || [], miss = w.cme ? w.cme.length - sp.length : 0, plane = sp.filter(r => /plane/i.test(r.tech || '')).length;
    draw('sCme', {type: 'scatter', data: {datasets: [{label: 'CME', data: sp.map(r => ({x: r.ms, y: r.speed, o: r})), backgroundColor: sp.map(r => r.speed >= 1000 ? '#fc3d21' : r.speed >= 500 ? '#ffb347' : 'rgba(255,209,102,.7)'), pointRadius: 4, pointHoverRadius: 7}]},
      options: {plugins: {legend: {display: false}, tooltip: {callbacks: {label: c => { const r = c.raw.o; return [`${dlong(r.ms)}, ${hhmm(r.ms)} UTC · ${fmt(r.speed)} km/s${r.type ? ' · type ' + r.type : ''}`, r.tech ? 'Method: ' + r.tech : ''].filter(Boolean); }}}}, scales: {x, y: {beginAtZero: true, title: {display: true, text: 'km/s'}}}}}, `Coronal mass ejection speeds, past ${T}`, w.fastest ? `Fastest ${fmt(w.fastest.speed)} km/s.` : 'No speeds in this window.');
    note('#sCmeNote', w.cme == null ? 'No coronal mass ejection data is available right now.' : !w.cme.length ? `DONKI answered and lists no coronal mass ejections in the past ${T}.` : [miss && `${fmt(miss)} without a measured speed ${miss === 1 ? 'is' : 'are'} not plotted.`, plane && `${fmt(plane)} speeds are plane-of-sky values, which can understate the true speed.`].filter(Boolean).join(' '));
    const step = win <= 30 ? 1 : 7, day = t => Math.floor(t / 864e5), b0 = step === 7 ? day(now - win * 864e5) - new Date(now - win * 864e5).getUTCDay() : day(now - win * 864e5) + (win === 1 ? 0 : 1), nb = Math.floor((day(now) - b0) / step) + 1, bins = Array.from({length: nb}, (_, k) => b0 + k * step), cls = [['X', '#fc3d21'], ['M', '#ffb347'], ['C', '#4c86ff'], ['B', '#97a3bb'], ['A', '#5b6478']].filter(([c], k) => k < 3 || w.flr?.some(r => r.cls[0] === c));
    draw('sFlr', {type: 'bar', data: {labels: bins.map(k => dshort(k * 864e5)), datasets: cls.map(([c, col]) => ({label: c + '-class', backgroundColor: col, data: bins.map(k => (w.flr || []).filter(r => r.cls[0] === c && day(r.ms) >= k && day(r.ms) < k + step).length)}))},
      options: {scales: {x: {stacked: true, grid: {display: false}, title: {display: true, text: step === 7 ? 'Week starting' : 'Day (UTC)'}}, y: {stacked: true, suggestedMax: 2, ...whole}}}}, `Solar flares logged by DONKI, past ${T}`, `${num0(w.flr)} flares.`);
    const G = c => strong.filter(r => r.v[0] === c).length;
    note('#sFlrNote', (w.flr == null ? 'DONKI flare data is unavailable. ' : !w.flr.length ? `DONKI answered and lists no flares in this window. ` : '') + (strong ? `DONKI logs selected flares. NOAA's GOES satellite list, a separate record, has ${G('X')} X, ${G('M')} M and ${G('C')} C-class since ${dshort(w.goesSince)}.` : 'DONKI logs selected flares, not every one.'));
    const kp = w.kp || [], fc = w.forecast.filter(r => r.ms + 108e5 > now), kc = v => v >= 6.66 ? '#fc3d21' : v >= 4.66 ? '#ffb347' : '#3ddc97', from = Math.max(now - win * 864e5, w.kpSince ?? 0), pts = [...kp.map(r => ({x: r.ms + 54e5, y: r.v, t: r.ms, k: 'observed'})), ...fc.map(r => ({x: r.ms + 54e5, y: r.v, t: r.ms, k: r.kind}))];
    draw('sKp', {type: 'bar', data: {datasets: [['Observed', p => p.k === 'observed', 1], ['Estimate or forecast', p => p.k !== 'observed', .35]].map(([label, f, a]) => { const p = pts.filter(f); return {label, data: p, backgroundColor: p.map(q => kc(q.y) + (a < 1 ? '55' : '')), borderColor: p.map(q => kc(q.y)), borderWidth: a < 1 ? 1 : 0, borderDash: [3, 3], grouped: false, barThickness: Math.max(1.5, Math.min(14, ($('#sKp').parentElement.clientWidth - 60) / Math.max(8, (now + 3 * 864e5 - from) / 108e5) - 1))}; })},
      options: {plugins: {legend: {labels: {generateLabels: () => [['Observed', '#3ddc97'], ['Estimate or forecast', '#3ddc9755']].map(([text, c], k) => ({text, fillStyle: c, strokeStyle: '#3ddc97', lineWidth: k, fontColor: '#97a3bb', datasetIndex: k}))}}, tooltip: {callbacks: {title: () => '', label: c => `${dshort(c.raw.t)}, ${hhmm(c.raw.t)}–${hhmm(c.raw.t + 108e5)} UTC: Kp ${kpv(c.raw.y)} (${c.raw.k})`}}},
        scales: {x: timeAxis(from, Math.max(now, ...pts.map(p => p.x + 54e5))), y: {min: 0, max: 9, ticks: {stepSize: 3}, title: {display: true, text: 'Kp index'}}}}}, 'Planetary Kp index, observed and forecast', w.latestKp ? `Latest observed ${kpv(w.latestKp.v)}.` : 'No observations.');
    note('#sKpNote', !kp.length ? 'NOAA Kp values are not available right now.' : `Kp runs from 0 to 9; storms start at 5 (NOAA scale G1). ${from > now - win * 864e5 + 864e5 ? `This site has collected Kp since ${dshort(w.kpSince)}, so the window is not yet full. ` : ''}Faint bars are NOAA's own estimates and forecast, not measurements. Preliminary real-time values can differ from the final index.`);
    const link = (r, f) => ({t: r.ms, u: r.link, ...f}), items = [...[...sp].sort((a, b) => b.speed - a.speed).slice(0, 4).map(r => link(r, {c: '#ffb347', txt: `Coronal mass ejection at ${fmt(r.speed)} km/s`})), ...[...(w.flr || [])].sort((a, b) => Calc.flareRank(b.cls) - Calc.flareRank(a.cls)).slice(0, 3).map(r => link(r, {c: '#fc3d21', txt: `${r.cls} solar flare${r.loc ? ' from ' + r.loc : ''}`})),
      ...[...(w.gst || [])].filter(r => r.kp != null).sort((a, b) => b.kp - a.kp).slice(0, 3).map(r => link(r, {c: '#3ddc97', txt: `Geomagnetic storm, Kp ${kpv(r.kp)}`}))].sort((a, b) => b.t - a.t);
    $('#sList').innerHTML = items.map(x => `<li><span class="sw" style="background:${x.c}"></span><a href="${href(x.u)}" target="_blank" rel="noopener" style="text-decoration:none">${esc(x.txt)}</a><span class="d">${esc(dlong(x.t))}</span></li>`).join('') || `<li class="note">${down.length === 3 ? 'No event data is available.' : `No events in the past ${T}.`}</li>`;
  },
  exports([d, s]) { const c = ['type', 'time_utc', 'value', 'unit', 'detail', 'provider', 'link'], f = w => [...(w.cme || []).map(r => ['CME', r.t, r.speed, 'km/s', r.tech, 'NASA DONKI', r.link]), ...(w.flr || []).map(r => ['flare', r.t, r.cls, 'GOES class', r.loc, 'NASA DONKI', r.link]), ...(w.gst || []).map(r => ['geomagnetic storm', r.t, r.kp, 'max Kp', '', 'NASA DONKI', r.link]), ...(w.kp || []).map(r => ['Kp observed', r.t, r.v, 'Kp', '3-hour interval start', 'NOAA SWPC', '']), ...(w.goes || []).map(r => ['flare', r.t, r.v, 'GOES class', 'X-ray list', 'NOAA SWPC', ''])].sort((a, b) => a[1] < b[1] ? 1 : -1), a = f(Calc.spaceWeather(d, s, Date.now(), 90)), v = f(this.w);
    return {all: [c, a, 'past 90 days'], view: [c, v, `past ${span(win)}`], table: [['Type', 'Time (UTC)', 'Value', 'Provider'], v.map(r => [r[0], r[1].slice(0, 16).replace('T', ' '), r[2] == null ? 'not measured' : `${r[2]} ${r[3] === 'km/s' ? 'km/s' : ''}`, r[5]])]}; }
};
$('#sRange').onclick = e => { const b = e.target.closest('button'); if (!b) return; press($('#sRange'), b); win = +b.dataset.r; if (spaceweather.data) spaceweather.render(spaceweather.data, Date.now()); };

/* ---------------- Earth events ---------------- */
const ECOL = {wildfires: '#ff7a45', severeStorms: '#7aa7ff', volcanoes: '#ff3d6e', seaLakeIce: '#9fe7ff', floods: '#3dd1ff', earthquakes: '#c69cff', drought: '#e0b04a', dustHaze: '#d9c49a', landslides: '#c49a72', snow: '#ffffff', tempExtremes: '#ff9f43', waterColor: '#4ad9a5', manmade: '#bbbbbb'};
let evLive = null;
const events = {
  id: 'events', name: 'Earth events', view: 'open only', files: ['eonet'],
  render([j], now) {
    const rows = evLive ? Calc.mergeEvents(Calc.unpack(j), evLive) : Calc.unpack(j), v = Calc.events(rows, now, 365), names = {...j.category_titles}, nm = k => names[k] || (k === 'other' ? 'Uncategorised' : k), top = v.byCat[0]; this.v = v; this.nm = nm;
    say('#eFind', `EONET lists ${plural(v.observed.length, 'natural event')} observed in the past 12 months, ${fmt(v.first.length)} of them first seen in that time; ${top ? `${nm(top[0]).toLowerCase()} made up ${Math.round(Calc.percent(top[1], v.observed.length))}%` : 'none has a type'}. ${fmt(v.open.length)} have not been marked closed. It is a curated list, not a census of disasters: the counts reflect which sources report to it, not severity or harm.`);
    kpis('#eKpi', [[fmt(v.observed.length), 'Events observed in the last 12 months'], [fmt(v.open.length), 'Not yet marked closed'], [top ? fmt(top[1]) : '—', top ? `${nm(top[0])}, most listed type` : 'Most listed type'], [v.newest ? dshort(v.newest.first) : '—', v.newest ? `Newest: ${v.newest.title}` : 'Newest']]);
    const cats = v.byCat.map(r => r[0]).filter(k => v.perMonth[k]);
    draw('eMonth', {type: 'bar', data: {labels: v.months.map(m => monthName(m, {month: 'short', year: '2-digit'})), datasets: cats.map(k => ({label: nm(k), backgroundColor: ECOL[k] || '#97a3bb', data: v.months.map(m => v.perMonth[k][m])}))},
      options: {interaction: {mode: 'index', intersect: false}, scales: {x: {stacked: true, grid: {display: false}}, y: {stacked: true, ...whole}}, plugins: {tooltip: {callbacks: {footer: c => c[0]?.dataIndex === 11 ? 'Month so far' : ''}}}}}, 'Earth events per month, by type', 'Each event is counted once, in the month it was first observed.');
    draw('eOpen', {type: 'bar', data: {labels: v.openByCat.map(([k]) => nm(k)), datasets: [{label: 'Open events', data: v.openByCat.map(r => r[1]), backgroundColor: v.openByCat.map(([k]) => ECOL[k] || '#97a3bb'), borderRadius: 4}]},
      options: {indexAxis: 'y', plugins: {legend: {display: false}}, scales: {x: {beginAtZero: true, ...whole}, y: {grid: {display: false}}}}}, 'Events not yet closed, by type', v.openByCat.map(([k, n]) => `${nm(k)} ${n}`).join('; ') + '.');
    note('#eNote', `${fmt(v.observed.length)} events were seen ${fmt(v.sightings)} times in all; each is counted once.${v.multi ? ` ${plural(v.multi, 'event')} with more than one type ${v.multi === 1 ? 'is' : 'are'} counted under the first.` : ''} The latest month is unfinished. "Closed" is set by EONET's sources and can lag.`);
  },
  exports() { const c = ['id', 'title', 'categories', 'first_observed_utc', 'last_observed_utc', 'closed_utc', 'observations', 'lat_deg', 'lon_deg', 'source'], f = e => [e.id, e.title, e.categories, e.first, e.last, e.closed, e.observations, e.lat, e.lon, e.source_url], all = [...this.v.observed].sort((a, b) => a.last < b.last ? 1 : -1);
    return {all: [c, all.map(f), 'events observed in the past 12 months'], view: [c, all.filter(e => !e.closed).map(f), 'open events only'], table: [['Event', 'Type', 'First seen', 'Last seen', 'Status'], all.slice(0, 200).map(e => [e.title, e.categories.map(this.nm).join(', '), dlong(e.first), dlong(e.last), e.closed ? 'closed' : 'open']), 'The 200 most recently observed; the CSV has all.']}; }
};

/* ---------------- "Data, methods and downloads" under each dashboard ---------------- */
const DASH = [climate, asteroids, fireballs, exoplanets, spaceweather, events], REPO = 'https://github.com/sahiljangra12/nasa-open-data/blob/main/';
const INFO = {
  climate: {charts: ['tChart', 'tTop', 'tMonth'], src: 'https://data.giss.nasa.gov/gistemp/', limits: 'Anomalies are differences from the 1951–1980 mean, not absolute temperatures. NASA revises past months as late reports arrive. Annual values carry an uncertainty of about ±0.05 °C in recent decades and ±0.1 °C or more in the 1800s, so ranks a few hundredths apart are not meaningful.',
    cite: d => `GISTEMP Team, ${d.slice(0, 4)}: GISS Surface Temperature Analysis (GISTEMP), version 4. NASA Goddard Institute for Space Studies. Dataset accessed ${d} at https://data.giss.nasa.gov/gistemp/. Lenssen, N., G.A. Schmidt, M. Hendrickson, P. Jacobs, M. Menne, and R. Ruedy, 2024: A GISTEMPv4 observational uncertainty ensemble. J. Geophys. Res. Atmos., 129, no. 17, e2023JD040179, doi:10.1029/2023JD040179.`},
  asteroids: {charts: ['aChart'], src: 'https://cneos.jpl.nasa.gov/ca/', limits: 'Lists only known objects. Distances are nominal, with a 3-sigma range in the CSV. A size marked ~ is worked out from brightness and can be wrong by a factor of two. A close pass is not an impact risk; JPL assesses that separately in Sentry.', cite: d => `NASA/JPL Center for Near-Earth Object Studies (CNEOS), SBDB Close-Approach Data API v1.5. Accessed ${d} at https://ssd-api.jpl.nasa.gov/doc/cad.html.`},
  fireballs: {charts: ['fYear'], src: 'https://cneos.jpl.nasa.gov/fireballs/', limits: 'Not a complete record: it depends on which events US government sensors detect and release. Changes from year to year may reflect reporting, not nature. Many events lack a speed or altitude; blanks mean not reported.', cite: d => `NASA/JPL Center for Near-Earth Object Studies (CNEOS), Fireball Data API. Accessed ${d} at https://ssd-api.jpl.nasa.gov/doc/fireball.html.`},
  exoplanets: {charts: ['xYear', 'xScatter', 'xDist'], src: 'https://exoplanetarchive.ipac.caltech.edu/cgi-bin/TblView/nph-tblView?app=ExoTbls&config=PSCompPars', limits: 'The composite table combines values from different papers, so one row may not be self-consistent. Many masses and radii are estimates from a mass-radius relation and are marked as such. Each discovery method favours certain planets.', cite: d => `NASA Exoplanet Science Institute, Planetary Systems Composite Table, IPAC, doi:10.26133/NEA13. Accessed ${d}. This site made use of the NASA Exoplanet Archive, which is operated by the California Institute of Technology, under contract with the National Aeronautics and Space Administration under the Exoplanet Exploration Program.`},
  spaceweather: {charts: ['sCme', 'sFlr', 'sKp'], src: 'https://ccmc.gsfc.nasa.gov/tools/DONKI/', limits: 'DONKI holds near-real-time research analyses that may be revised; it is not an official forecast. NOAA\'s Space Weather Prediction Center is the US government source for forecasts. NASA and NOAA values are shown side by side, never merged.', cite: d => `NASA Community Coordinated Modeling Center (CCMC), Space Weather Database Of Notifications, Knowledge, Information (DONKI). Accessed ${d} at https://ccmc.gsfc.nasa.gov/tools/DONKI/. Kp index and GOES X-ray flares: NOAA Space Weather Prediction Center, accessed ${d} at https://services.swpc.noaa.gov/.`},
  events: {charts: ['eMonth', 'eOpen'], src: 'https://eonet.gsfc.nasa.gov/docs/v3', limits: 'A curated selection, not a census. Coverage differs by type and country. Event counts say nothing about people affected, severity or cost. Locations are the latest reported position; areas are shown as one central point. EONET gives some flood outlines with latitude and longitude reversed: impossible positions are left blank, but a reversed one that is still possible cannot be detected.', cite: d => `NASA Earth Observatory Natural Event Tracker (EONET), API v3. Accessed ${d} at https://eonet.gsfc.nasa.gov/docs/v3.`}
};
const day = () => new Date().toISOString().slice(0, 10);
const meta = (d, what) => { const e = Atlas.entry(d.files[0]) || {}; return {dataset: d.name, contents: what, source: e.source || '', source_url: INFO[d.id].src, retrieved_utc: e.retrieved || d.data[0]._updated || '', exported_utc: new Date().toISOString().slice(0, 19) + 'Z', latest_observation: e.latest || '', units: Object.entries(e.units || {}).map(([k, v]) => `${k} = ${v}`).join('; ') || 'in column names', ...(e.baseline ? {baseline: e.baseline} : {}), processing: `NASA Open Data Atlas ${e.transform || ''}, code ${String(e.code || '').slice(0, 10) || 'n/a'}`, missing_values: 'empty cell = not reported, never zero', citation: INFO[d.id].cite(day()), notice: 'Not an official NASA product. https://sahillab.com/nasa-open-data/'}; };
const srcLine = (d, id) => { const k = id === 'sKp' ? 1 : 0, e = Atlas.entry(d.files[k]); return `Source: ${e?.source || d.name}. Retrieved ${stampUTC(e?.retrieved || d.data[k]?._updated)}. Chart: NASA Open Data Atlas, sahillab.com`; };
DASH.forEach(d => {
  const box = document.createElement('div'); box.className = 'card c12 lab'; const I = INFO[d.id], a = d.id;
  box.innerHTML = `<details><summary>Data, methods and downloads</summary><div class="lab-in"><div class="ctl" role="group" aria-label="Downloads">
    <button type="button" data-x="csv">CSV, complete</button>${d.view ? `<button type="button" data-x="view">CSV, ${d.view}</button>` : ''}<button type="button" data-x="json">JSON</button>${I.charts.length > 1 ? `<select aria-label="Chart to export">${I.charts.map(c => `<option value="${c}">${c}</option>`).join('')}</select>` : ''}<button type="button" data-x="png">Chart PNG</button><button type="button" data-x="svg">Chart SVG</button><button type="button" data-x="cite">Copy citation</button></div>
    <p class="note" role="status" data-msg></p><dl class="facts"></dl><p class="note"><b>Limits.</b> ${esc(I.limits)}</p>
    <p class="get"><a href="${REPO}METHODOLOGY.md#${a}" target="_blank" rel="noopener">Methodology</a> · <a href="${REPO}DATA_DICTIONARY.md#${a}" target="_blank" rel="noopener">Data dictionary</a> · <a href="${REPO}REPRODUCIBILITY.md" target="_blank" rel="noopener">Reproduce it</a> · <a href="${I.src}" target="_blank" rel="noopener">Original source</a></p>
    <details class="tbl2"><summary>View the data as a table</summary><div class="tblwrap" tabindex="0" role="region" aria-label="${esc(d.name)} data"></div></details></div></details>`;
  document.querySelector(`#${d.id} .grid`).append(box); d.box = box;
  const q = s => box.querySelector(s), msg = t => { q('[data-msg]').textContent = t; }, sel = q('select');
  q('details').addEventListener('toggle', () => facts(d)); q('.tbl2').addEventListener('toggle', () => table(d));
  box.addEventListener('click', async e => {
    const x = e.target.dataset?.x; if (!x) return; if (!d.data) return msg('This dataset has not loaded, so there is nothing to export.');
    const file = `nasa-atlas-${d.id}`, id = sel ? sel.value : I.charts[0];
    try {
      if (x === 'csv' || x === 'view') { const [c, r, what] = d.exports(d.data)[x === 'csv' ? 'all' : 'view']; Atlas.save(`${file}${x === 'view' ? '-view' : ''}-${day()}.csv`, new Blob([Atlas.csv(c, r, meta(d, (x === 'view' ? 'FILTERED: ' : 'COMPLETE: ') + what))], {type: 'text/csv;charset=utf-8'})); msg(`CSV saved: ${what}, ${plural(r.length, 'row')}.`); }
      else if (x === 'json') { Atlas.save(`${file}-${day()}.json`, new Blob([JSON.stringify({metadata: meta(d, 'COMPLETE: files as collected'), manifest: d.files.map(Atlas.entry), data: Object.fromEntries(d.files.map((f, k) => [f, d.data[k]]))}, null, 1)], {type: 'application/json'})); msg('JSON saved, with full provenance.'); }
      else if (x === 'png' || x === 'svg') { if (id === 'xDist' && !charts.xDist) { $('#xMore').open = true; exoplanets.dist(); } if (!drawNow(id)) return msg('This chart is not drawn yet.'); await Atlas[x](charts[id], `${file}-${id}.${x}`, titles[id], srcLine(d, id)); msg(`${x.toUpperCase()} saved: ${titles[id]}.`); }
      else if (x === 'cite') msg(await Atlas.copy(I.cite(day())) ? 'Citation copied.' : 'Copying was blocked. Citation: ' + I.cite(day()));
    } catch (err) { console.warn(err); msg('The export did not work in this browser.'); }
  });
});
const CH = {tChart: 'Annual anomaly', tTop: 'Warmest years', tMonth: 'Last 36 months', xYear: 'Discoveries per year', xScatter: 'Size vs. orbit', xDist: 'Distribution', sCme: 'CME speeds', sFlr: 'Flares', sKp: 'Kp index', eMonth: 'Events per month', eOpen: 'Open events'};
document.querySelectorAll('.lab option').forEach(o => { o.textContent = 'Chart: ' + (CH[o.value] || o.value); });
function facts(d) {
  if (!d.box.querySelector('details').open) return; const h = d.health(), rows = [];
  d.files.forEach((f, k) => { const e = Atlas.entry(f); if (!e) return; const p = d.files.length > 1 ? (f === 'swpc' ? 'NOAA: ' : 'NASA: ') : '';
    if (!k) rows.push(['Status', `${h.state}. ${h.why}`]);
    rows.push([p + 'Checked by this site', stampUTC(e.checked)], [p + 'Last successful download', e.retrieved ? stampUTC(e.retrieved) : 'never'], ...(k ? [] : [['Source last published', e.published ? stampUTC(e.published) : `not stated by the source (${e.cadence})`]]), [p + (f === 'closeapproach' ? 'Last event in the file' : 'Latest observation'), e.latest ? stampUTC(e.latest) : 'none in the window']);
    if (e.coverage) rows.push(['Coverage', e.coverage.map(stampUTC).join(' to ')]);
    if (e.feeds) Object.entries(e.feeds).forEach(([n, x]) => rows.push([`Feed ${n.toUpperCase()}`, x.ok ? `ok, ${plural(x.valid, 'record')}, latest ${x.latest ? stampUTC(x.latest) : 'none in the window'}` : `failed (${x.error}); last good copy ${x.retrieved ? stampUTC(x.retrieved) : 'does not exist'}`]));
    else rows.push(['Records', `${fmt(e.valid ?? 0)} valid of ${fmt(e.records ?? 0)}${e.duplicates ? `, ${e.duplicates} duplicates removed` : ''}`]);
    const miss = Object.entries(e.missing || {}).filter(([, n]) => n); if (miss.length) rows.push(['Missing values', miss.map(([n, c]) => `${n} ${fmt(c)}`).join(', ')]);
    const bad = (e.validation || []).filter(c => c.result !== 'pass'); if (e.validation?.length) rows.push(['Validation', `${e.validation.length - bad.length} of ${e.validation.length} checks passed${bad.length ? '; to review: ' + bad.map(c => c.check).join(', ') : ''}`]);
    if (e.baseline) rows.push(['Baseline', e.baseline]); rows.push([p + 'File checksum', (e.sha256 || '').slice(0, 16) + '…']); });
  const html = rows.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join(''), el = d.box.querySelector('.facts'); if (el.innerHTML !== html) el.innerHTML = html || '<div><dt>Status</dt><dd>No status file yet.</dd></div>';
}
function table(d) { const t = d.box.querySelector('.tbl2'); if (!t.open || !d.data) return; const [c, r, n] = d.exports(d.data).table; t.querySelector('.tblwrap').innerHTML = `${n ? `<p class="note">${esc(n)}</p>` : ''}<table><thead><tr>${c.map(x => `<th scope="col">${esc(x)}</th>`).join('')}</tr></thead><tbody>${r.map(x => `<tr>${x.map(v => `<td>${esc(v ?? '—')}</td>`).join('')}</tr>`).join('')}</tbody></table>`; }

/* ---------------- status, loading and refresh ---------------- */
let linked = true;   /* did the last look at the status file work? */
DASH.forEach(d => { d.health = () => d.data ? Atlas.health(d.files[0], Date.now(), d.liveAt) : {state: 'UNAVAILABLE', why: d.error || ''}; });
const chips = () => { const html = DASH.map(d => { if (!d.data && !d.error) return `<span><b>${esc(d.name)}</b> · loading…</span>`; const h = d.health(), e = Atlas.entry(d.files[0]), t = d.liveAt || e?.checked || d.data?.[0]?._updated;
  return `<span class="${Atlas.STATE_CLASS[h.state]}" title="${esc(h.why)}"><b>${esc(d.name)}</b> · ${h.state.toLowerCase()}${h.state === 'UNAVAILABLE' || !t ? '' : ` · checked ${esc(ago(t))}`}</span>`; }).join('') + (linked ? '' : '<span class="old">Could not reach this site for an update; times shown are from the last contact</span>'); if ($('#fresh').innerHTML !== html) $('#fresh').innerHTML = html; DASH.forEach(facts); };
/* what the reader would see change: file versions, plus counts that move with the clock */
const signature = (d, now) => JSON.stringify([d.files.map(f => Atlas.entry(f)?.sha256), d.liveAt, d === asteroids && d.data ? (a => [a.past.length, a.next.length, a.next7.length, a.next30.length])(Calc.asteroids(d.data[0], now)) : d === spaceweather || d === events ? Math.floor(now / 36e5) : Math.floor(now / 864e5)]);
async function load(d) {
  try {
    const got = await Promise.all(d.files.map(f => Atlas.data(f).catch(e => { if (d.optional?.includes(f)) return null; throw e; })));
    if (d === spaceweather && ['flr', 'cme', 'gst'].every(k => got[0][k] == null)) { d.noDonki = true; if (!got[1]) throw new Error('no space-weather data collected yet'); }
    const before = d.data; d.data = got;
    try { show(d); d.error = null; } catch (e) { d.data = before; d.sig = null; if (!before) document.querySelectorAll(`#${d.id} .kpis`).forEach(k => { k.innerHTML = ''; }); throw e; }   /* a file that cannot be used never replaces one that can */
  } catch (e) { fail(d, e); }
}
function show(d) { const now = Date.now(), sig = signature(d, now); if (sig === d.sig) return; d.render(d.data, now); d.sig = sig; table(d); }
/* a failed reload keeps what is on screen; only a first load with nothing to show reports an error */
function fail(d, e) { console.warn(d.id, e.message); d.error = e.message; if (d.data) return; const p = document.querySelector(`#${d.id} .finding`); p.classList.add('err'); p.textContent = `${d.name} data could not be loaded right now. This is a problem with the connection or the source, not a reading of zero. It is tried again every few minutes.`; }
async function live() {
  await Promise.all([
    Atlas.liveKp().then(k => { kpLive = k; if (spaceweather.data) { spaceweather.sig = null; show(spaceweather); } }).catch(e => console.warn('live Kp', e.message)),
    (async () => { try { if (events.data) evLive = await Atlas.liveEvents(10); else { const all = await Atlas.liveEvents(365); events.data = [{rows: all.map(e => Object.values(e)), cols: Object.keys(all[0]), category_titles: {}}]; events.error = null; } events.liveAt = Date.now(); show(events); } catch (e) { console.warn('live EONET', e.message); if (!events.data) fail(events, e); } })()]);
}
async function refresh() { try { await Atlas.loadManifest(); linked = true; } catch (e) { linked = false; console.warn('manifest', e.message); } await Promise.all(DASH.map(load)); chips(); hold(); await live(); chips(); }
/* text filled in above a linked section pushes it down: hold the position until the reader moves */
let moved = !location.hash; ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach(t => addEventListener(t, () => { moved = true; }, {passive: true, once: true}));
const hold = () => { if (!moved) document.getElementById(location.hash.slice(1))?.scrollIntoView({behavior: 'instant', block: 'start'}); };
chips(); refresh().then(() => { hold(); setTimeout(hold, 600); }); Atlas.schedule(refresh, 5); setInterval(() => { if (!document.hidden) { chips(); DASH.forEach(d => { if (d.data) show(d); }); } }, 6e4);
}
