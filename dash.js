/* NASA Open Data Atlas — live dashboards. Data comes from data/*.json (refreshed hourly
   by the repo's GitHub Action) plus EONET fetched live in the browser. */
{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = (n, d = 0) => Number(n).toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
const sgn = (n, d = 2) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n), d);
const MON = {Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11};
const dshort = t => new Date(t).toLocaleDateString([], {month:'short', day:'numeric', timeZone:'UTC'});
const dlong = t => new Date(t).toLocaleDateString([], {year:'numeric', month:'short', day:'numeric', timeZone:'UTC'});
const ago = iso => { const m = Math.round((Date.now() - Date.parse(iso)) / 6e4); return m < 60 ? `${Math.max(m,1)} min ago` : m < 2880 ? `${Math.round(m/60)} h ago` : `${Math.round(m/1440)} days ago`; };
const kpis = (el, arr) => { $(el).innerHTML = arr.map(([v, l, u]) => `<div class="kpi"><b>${v}${u ? `<small>${u}</small>` : ''}</b><span>${esc(l)}</span></div>`).join(''); };
const fail = (sel, msg) => { const el = $(sel); if (el) el.innerHTML = `<p class="err">${esc(msg)}</p>`; };
const getData = name => fetch(`data/${name}.json`, {cache: 'no-cache'}).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });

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
const charts = {};
const draw = (id, cfg) => { charts[id]?.destroy(); const c = document.getElementById(id); if (c && window.Chart) charts[id] = new Chart(c, cfg); };
const dateTicks = {callback: v => new Date(v).toLocaleDateString([], {month:'short', day:'numeric', timeZone:'UTC'}), maxTicksLimit: 7};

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
let gis;
function drawTemp(from) {
  const a = gis.annual.filter(([y]) => y >= from);
  const roll = a.map(([y], i) => { const w = gis.annual.filter(([yy]) => yy > y - 10 && yy <= y); return w.length === 10 ? +(w.reduce((s, [, v]) => s + v, 0) / 10).toFixed(3) : null; });
  draw('tChart', {data: {labels: a.map(r => r[0]), datasets: [
    {type: 'bar', label: 'Annual anomaly', data: a.map(r => r[1]), backgroundColor: a.map(r => tColor(r[1])), borderWidth: 0, barPercentage: 1, categoryPercentage: .92, order: 2},
    {type: 'line', label: '10-year mean', data: roll, borderColor: '#ffffff', borderWidth: 2, pointRadius: 0, tension: .3, spanGaps: true, order: 1}]},
    options: {interaction: {mode: 'index', intersect: false}, scales: {x: {ticks: {maxTicksLimit: innerWidth < 600 ? 6 : 9, maxRotation: 0}, grid: {display: false}}, y: {title: {display: true, text: '°C vs 1951–1980'}}},
      plugins: {tooltip: {callbacks: {label: c => `${c.dataset.label}: ${sgn(c.raw)} °C`}}}}});
}
async function loadTemp() {
  try {
    gis = await getData('gistemp');
    const an = gis.annual, last = an.at(-1), top = [...an].sort((x, y) => y[1] - x[1]);
    const mo = gis.monthly.at(-1), [my, mm] = mo[0].split('-');
    const top10min = Math.min(...top.slice(0, 10).map(r => r[0]));
    const base = an.filter(([y]) => y >= 1880 && y < 1910), rec = an.slice(-10);
    const avg = r => r.reduce((s, [, v]) => s + v, 0) / r.length;
    $('#tFind').textContent = `${last[0]} ran ${fmt(last[1], 2)} °C above the 1951–1980 average, and all ten warmest years on record have come since ${top10min}.`;
    kpis('#tKpi', [
      [sgn(last[1]), `${last[0]}, latest full year`, '°C'],
      [sgn(mo[1]), `${new Date(Date.UTC(+my, +mm - 1, 1)).toLocaleDateString([], {month: 'long', year: 'numeric', timeZone: 'UTC'})}, latest month`, '°C'],
      [String(top[0][0]), `Warmest year (${sgn(top[0][1])} °C)`],
      [sgn(avg(rec) - avg(base)), `Last 10 years vs 1880–1909`, '°C']]);
    $('#tStripes').innerHTML = an.map(([y, v]) => `<i style="background:${tColor(v)}" title="${y}: ${sgn(v)} °C"></i>`).join('');
    drawTemp(1880);
    $('#tRange').onclick = e => { const b = e.target.closest('button'); if (!b) return; $('#tRange').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); drawTemp(+b.dataset.r); };
    const t10 = top.slice(0, 10);
    draw('tTop', {type: 'bar', data: {labels: t10.map(r => String(r[0])), datasets: [{data: t10.map(r => r[1]), backgroundColor: t10.map(r => tColor(r[1])), borderRadius: 4}]},
      options: {indexAxis: 'y', plugins: {legend: {display: false}, tooltip: {callbacks: {label: c => `${sgn(c.raw)} °C`}}}, scales: {x: {min: Math.floor(t10.at(-1)[1] * 10 - 1) / 10}, y: {grid: {display: false}}}}});
    const m36 = gis.monthly.slice(-36);
    draw('tMonth', {type: 'bar', data: {labels: m36.map(r => { const [y, m] = r[0].split('-'); return new Date(Date.UTC(+y, +m - 1, 1)).toLocaleDateString([], {month: 'short', year: '2-digit', timeZone: 'UTC'}); }),
      datasets: [{data: m36.map(r => r[1]), backgroundColor: m36.map(r => tColor(r[1])), borderRadius: 3}]},
      options: {plugins: {legend: {display: false}, tooltip: {callbacks: {label: c => `${sgn(c.raw)} °C`}}}, scales: {x: {grid: {display: false}, ticks: {maxTicksLimit: 12}}, y: {beginAtZero: true}}}});
    return gis._updated;
  } catch (e) { fail('#tFind', 'Temperature data could not be loaded right now.'); }
}

/* ---------------- Asteroid close approaches ---------------- */
const parseCad = s => { const m = s.match(/(\d{4})-(\w{3})-(\d{2}) (\d{2}):(\d{2})/); return m ? Date.UTC(+m[1], MON[m[2]], +m[3], +m[4], +m[5]) : NaN; };
const sizeM = r => r.diam_km ? {m: r.diam_km * 1000, est: false} : r.h != null ? {m: 1329 / Math.sqrt(0.14) * 10 ** (-r.h / 5) * 1000, est: true} : null;
async function loadAst() {
  try {
    const j = await getData('closeapproach'), now = Date.now();
    const rows = j.rows.map(r => ({...r, t: parseCad(r.date), sz: sizeM(r)})).filter(r => !isNaN(r.t));
    const past = rows.filter(r => r.t < now), next = rows.filter(r => r.t >= now).sort((a, b) => a.t - b.t);
    const closest = [...next].sort((a, b) => a.ld - b.ld)[0], biggest = [...next].filter(r => r.sz).sort((a, b) => b.sz.m - a.sz.m)[0];
    const inside = rows.filter(r => r.ld < 1).length;
    $('#aFind').textContent = `${next.length} asteroids will pass within ${fmt(j.max_ld, 1)} Moon distances in the next 60 days; ${inside} of the ${rows.length} passes in this window come closer than the Moon. Most small rocks are only spotted days before they pass, so the future side fills in as surveys find them.`;
    const nm = r => r.name.replace(/[()]/g, '').trim();
    kpis('#aKpi', [
      [fmt(next.length), 'Upcoming passes, next 60 days'],
      [fmt(past.length), 'Passes in the last 30 days'],
      [closest ? fmt(closest.ld, 2) : '—', closest ? `Closest upcoming: ${nm(closest)}, ${dshort(closest.t)}` : 'Closest upcoming', 'LD'],
      [biggest ? (biggest.sz.est ? '~' : '') + fmt(biggest.sz.m) : '—', biggest ? `Largest upcoming: ${nm(biggest)}` : 'Largest upcoming', 'm']]);
    const pt = r => ({x: r.t, y: r.ld, r: r.sz ? Math.max(2.5, Math.min(14, 1.6 * Math.log2(r.sz.m))) : 3, n: nm(r), s: r.sz, v: r.v});
    draw('aChart', {type: 'bubble', data: {datasets: [
      {label: 'Already passed', data: past.map(pt), backgroundColor: 'rgba(151,163,187,.45)', borderColor: 'rgba(151,163,187,.8)'},
      {label: 'Upcoming', data: next.map(pt), backgroundColor: 'rgba(76,134,255,.55)', borderColor: '#8fb3ff'}]},
      options: {scales: {x: {type: 'linear', ticks: dateTicks, grid: {display: false}}, y: {beginAtZero: true, title: {display: true, text: 'Miss distance (Moon distances)'}}},
        plugins: {tooltip: {callbacks: {label: c => { const d = c.raw; return [`${d.n} · ${dlong(d.x)}`, `${fmt(d.y, 2)} LD · ${fmt(d.v, 1)} km/s`, d.s ? `${d.s.est ? '~' : ''}${fmt(d.s.m)} m across` : '']; }}}}},
      plugins: [{id: 'today', afterDatasetsDraw(ch) { const x = ch.scales.x.getPixelForValue(now), {top, bottom} = ch.chartArea, g = ch.ctx; g.save(); g.strokeStyle = 'rgba(252,61,33,.8)'; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(x, top); g.lineTo(x, bottom); g.stroke(); g.fillStyle = '#ff8b73'; g.font = '600 11px Inter'; g.fillText('Today', x + 5, top + 12); g.restore(); }}]});
    $('#aTbl').innerHTML = next.slice(0, 30).map(r => `<tr><td><a href="https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${encodeURIComponent(r.des)}" target="_blank" rel="noopener">${esc(nm(r))}</a>${r.ld < 1 ? ' <span class="tag">inside Moon</span>' : ''}</td><td>${esc(dshort(r.t))}, ${new Date(r.t).toISOString().slice(11, 16)}</td><td class="n">${fmt(r.ld, 2)}</td><td class="n hide-s">${r.sz ? (r.sz.est ? '~' : '') + fmt(r.sz.m) + ' m' : '—'}</td></tr>`).join('');
    return j._updated;
  } catch (e) { fail('#aFind', 'Close-approach data could not be loaded right now.'); }
}

/* ---------------- Fireballs ---------------- */
async function loadFire() {
  try {
    const j = await getData('fireballs'), rows = j.rows.map(r => ({...r, t: Date.parse(r.date.replace(' ', 'T') + 'Z')}));
    const yr = new Date().getUTCFullYear(), last12 = rows.filter(r => r.t > Date.now() - 365 * 864e5);
    const big = [...rows].filter(r => r.kt).sort((a, b) => b.kt - a.kt)[0], newest = [...rows].sort((a, b) => b.t - a.t)[0];
    const firstY = new Date(Math.min(...rows.map(r => r.t))).getUTCFullYear();
    $('#fFind').textContent = `${fmt(rows.length)} located fireballs since ${firstY}; ${last12.length} in the past 12 months. Most burn up harmlessly over the oceans.`;
    const place = r => `${Math.abs(r.lat).toFixed(1)}°${r.lat >= 0 ? 'N' : 'S'}, ${Math.abs(r.lon).toFixed(1)}°${r.lon >= 0 ? 'E' : 'W'}`;
    kpis('#fKpi', [
      [fmt(rows.length), 'Fireballs with a known location'],
      [fmt(last12.length), 'In the last 12 months'],
      [big ? fmt(big.kt, big.kt < 10 ? 1 : 0) : '—', big ? `Largest, ${dlong(big.t)}` : 'Largest', 'kt'],
      [newest ? dshort(newest.t) : '—', newest ? `Latest report, ${place(newest)}` : 'Latest report']]);
    const counts = {}; rows.forEach(r => { const y = new Date(r.t).getUTCFullYear(); counts[y] = (counts[y] || 0) + 1; });
    const ys = Object.keys(counts).map(Number).sort();
    draw('fYear', {type: 'bar', data: {labels: ys, datasets: [{data: ys.map(y => counts[y]), backgroundColor: ys.map(y => y === yr ? '#ffd166' : 'rgba(255,179,71,.7)'), borderRadius: 3}]},
      options: {plugins: {legend: {display: false}, tooltip: {callbacks: {label: c => `${c.raw} fireballs${+c.label === yr ? ' (year so far)' : ''}`}}}, scales: {x: {grid: {display: false}, ticks: {maxTicksLimit: 8}}}}});
    if (window.L) {
      const m = L.map('fMap', {worldCopyJump: true, minZoom: 1, scrollWheelZoom: false}).setView([15, 0], innerWidth < 700 ? 1 : 2);
      L.tileLayer('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png', {maxNativeZoom: 7, maxZoom: 8, attribution: 'NASA GIBS Black Marble'}).addTo(m);
      [...rows].sort((a, b) => (b.kt || 0) - (a.kt || 0)).forEach(r => {
        L.circleMarker([r.lat, r.lon], {radius: Math.max(2.5, Math.min(18, 2.5 + Math.sqrt(r.kt || 0.05) * 2.2)), color: '#ffd166', weight: 1, fillColor: r.t > Date.now() - 365 * 864e5 ? '#fc3d21' : '#ffb347', fillOpacity: .5})
          .bindPopup(`<b>${esc(dlong(r.t))}</b><br>${esc(place(r))}<br>Impact energy: ${r.kt != null ? esc(fmt(r.kt, 2)) + ' kt' : 'n/a'}${r.alt != null ? `<br>Altitude: ${esc(fmt(r.alt, 1))} km` : ''}${r.vel != null ? `<br>Speed: ${esc(fmt(r.vel, 1))} km/s` : ''}`).addTo(m);
      });
    }
    return j._updated;
  } catch (e) { fail('#fFind', 'Fireball data could not be loaded right now.'); }
}

/* ---------------- Exoplanets ---------------- */
const METHODS = [['Transit', '#c69cff'], ['Radial Velocity', '#4c86ff'], ['Microlensing', '#3ddc97'], ['Imaging', '#ffb347'], ['Other', '#97a3bb']];
async function loadExo() {
  try {
    const j = await getData('exoplanets'), ix = Object.fromEntries(j.cols.map((c, i) => [c, i]));
    const R = j.rows, meth = r => METHODS.some(([m]) => m === r[ix.discoverymethod]) ? r[ix.discoverymethod] : 'Other';
    const yNow = new Date().getUTCFullYear();
    const thisY = R.filter(r => r[ix.disc_year] === yNow).length;
    const transit = R.filter(r => r[ix.discoverymethod] === 'Transit').length;
    const near = R.filter(r => r[ix.sy_dist] != null).sort((a, b) => a[ix.sy_dist] - b[ix.sy_dist])[0];
    const earthish = R.filter(r => r[ix.pl_rade] != null && r[ix.pl_rade] <= 1.6).length;
    $('#xFind').textContent = `${fmt(j.count)} confirmed planets beyond the Sun; ${Math.round(transit / j.count * 100)}% were found by watching a star dim as a planet crossed it.`;
    kpis('#xKpi', [
      [fmt(j.count), 'Confirmed exoplanets'],
      [fmt(thisY), `Added with a ${yNow} discovery year`],
      [fmt(earthish), 'Rocky-size (≤1.6 Earth radii)'],
      [near ? fmt(near[ix.sy_dist] * 3.2616, 1) : '—', near ? `Nearest system: ${near[ix.pl_name].replace(/ [a-z]$/, '')}` : 'Nearest', 'ly']]);
    const years = [...new Set(R.map(r => r[ix.disc_year]).filter(Boolean))].sort();
    draw('xYear', {type: 'bar', data: {labels: years, datasets: METHODS.map(([m, c]) => ({label: m, backgroundColor: c, data: years.map(y => R.filter(r => r[ix.disc_year] === y && meth(r) === m).length)}))},
      options: {interaction: {mode: 'index', intersect: false}, scales: {x: {stacked: true, grid: {display: false}, ticks: {maxTicksLimit: 10}}, y: {stacked: true}}}});
    draw('xScatter', {type: 'scatter', data: {datasets: METHODS.map(([m, c]) => ({label: m, backgroundColor: c + 'aa', pointRadius: 1.8, pointHoverRadius: 5,
      data: R.filter(r => meth(r) === m && r[ix.pl_orbper] > 0 && r[ix.pl_rade] > 0).map(r => ({x: r[ix.pl_orbper], y: r[ix.pl_rade], n: r[ix.pl_name]}))}))},
      options: {scales: {x: {type: 'logarithmic', grid: {display: false}, title: {display: true, text: 'Orbital period (days)'}, ticks: {maxRotation: 0, autoSkip: false, callback: v => ({0.1: '0.1', 1: '1', 10: '10', 100: '100', 1000: '1k', 10000: '10k', 100000: '100k'})[v] ?? ''}},
        y: {type: 'logarithmic', title: {display: true, text: 'Radius (Earth = 1)'}, ticks: {callback: v => [0.5, 1, 2, 5, 10, 20].includes(v) ? v : ''}}},
        plugins: {tooltip: {callbacks: {label: c => `${c.raw.n}: ${fmt(c.raw.y, 2)} R⊕, ${fmt(c.raw.x, c.raw.x < 10 ? 2 : 0)} days`}}}}});
    return j._updated;
  } catch (e) { fail('#xFind', 'Exoplanet data could not be loaded right now.'); }
}

/* ---------------- Space weather ---------------- */
async function loadSW() {
  try {
    const j = await getData('donki');
    if (!j.cme && !j.flr && !j.gst) {
      $('#sFind').textContent = 'NASA\'s DONKI space-weather service is not responding right now. This dashboard fills in on its own at the next hourly refresh that reaches it.';
      kpis('#sKpi', [['—', 'Coronal mass ejections'], ['—', 'Fastest eruption'], ['—', 'Solar flares'], ['—', 'Geomagnetic storms']]);
      ['#sCme', '#sFlr'].forEach(id => { $(id).parentElement.innerHTML = '<p class="note">Waiting for DONKI. Checked every hour.</p>'; });
      $('#sList').innerHTML = '<li class="note" style="display:block">Live event list from <a href="https://kauai.ccmc.gsfc.nasa.gov/DONKI/" target="_blank" rel="noopener" style="color:#8fb3ff">DONKI</a> will appear here.</li>';
      return null;
    }
    const cme = (j.cme || []).filter(r => r.t), flr = j.flr, gst = j.gst || [];
    const stale = j.cme_stale || j.flr_stale || j.gst_stale;
    const speeds = cme.filter(r => r.speed);
    const fast = [...speeds].sort((a, b) => b.speed - a.speed)[0];
    const maxKp = gst.length ? Math.max(...gst.map(r => r.kp)) : null;
    const big = flr ? [...flr].filter(r => r.cls).sort((a, b) => b.cls.localeCompare(a.cls, 'en', {numeric: true})) : [];
    const rank = c => ({X: 3, M: 2, C: 1})[c?.[0]] || 0;
    big.sort((a, b) => rank(b.cls) - rank(a.cls) || parseFloat(b.cls.slice(1)) - parseFloat(a.cls.slice(1)));
    $('#sFind').textContent = `${cme.length} coronal mass ejections left the Sun in the last 90 days` + (fast ? `; the fastest launched at ${fmt(fast.speed)} km/s on ${dshort(fast.t)}.` : '.') + (maxKp != null ? ` Strongest geomagnetic storm reached Kp ${fmt(maxKp, 1)}.` : '') + (stale ? ' (Some figures are from the last successful refresh.)' : '');
    kpis('#sKpi', [
      [fmt(cme.length), 'Coronal mass ejections'],
      [fast ? fmt(fast.speed) : '—', 'Fastest eruption', 'km/s'],
      [flr ? fmt(flr.length) : '—', flr ? 'Solar flares logged' : 'Solar flares (feed unavailable)'],
      [gst.length ? fmt(gst.length) : '0', maxKp != null ? `Geomagnetic storms (max Kp ${fmt(maxKp, 1)})` : 'Geomagnetic storms']]);
    draw('sCme', {type: 'scatter', data: {datasets: [{label: 'CME', data: speeds.map(r => ({x: Date.parse(r.t), y: r.speed, ty: r.type})),
      backgroundColor: speeds.map(r => r.speed >= 1000 ? '#fc3d21' : r.speed >= 500 ? '#ffb347' : 'rgba(255,209,102,.7)'), pointRadius: 4, pointHoverRadius: 7}]},
      options: {plugins: {legend: {display: false}, tooltip: {callbacks: {label: c => `${dlong(c.raw.x)} · ${fmt(c.raw.y)} km/s${c.raw.ty ? ' · type ' + c.raw.ty : ''}`}}},
        scales: {x: {type: 'linear', ticks: dateTicks, grid: {display: false}}, y: {beginAtZero: true, title: {display: true, text: 'km/s'}}}}});
    if (flr && flr.length) {
      const wk = {}; flr.forEach(r => { const d = new Date(r.t); const k = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - d.getUTCDay()); wk[k] = wk[k] || {X: 0, M: 0, C: 0}; const c = r.cls?.[0]; if (c in wk[k]) wk[k][c]++; });
      const ks = Object.keys(wk).map(Number).sort();
      draw('sFlr', {type: 'bar', data: {labels: ks.map(k => dshort(k)), datasets: [['X', '#fc3d21'], ['M', '#ffb347'], ['C', '#4c86ff']].map(([c, col]) => ({label: c + '-class', backgroundColor: col, data: ks.map(k => wk[k][c])}))},
        options: {scales: {x: {stacked: true, grid: {display: false}, title: {display: true, text: 'Week starting'}}, y: {stacked: true, ticks: {precision: 0}}}}});
    } else {
      $('#sFlr').parentElement.innerHTML = `<p class="note">${flr ? 'No flares were logged in this window.' : 'NASA\'s flare feed did not answer on the last refresh. It is retried every hour.'}</p>`;
    }
    const items = [
      ...speeds.sort((a, b) => b.speed - a.speed).slice(0, 4).map(r => ({t: r.t, c: '#ffb347', txt: `Coronal mass ejection at ${fmt(r.speed)} km/s`, u: r.link})),
      ...big.slice(0, 3).map(r => ({t: r.t, c: '#fc3d21', txt: `${r.cls} solar flare${r.loc ? ' from ' + r.loc : ''}`, u: r.link})),
      ...gst.sort((a, b) => b.kp - a.kp).slice(0, 3).map(r => ({t: r.t, c: '#3ddc97', txt: `Geomagnetic storm, Kp ${fmt(r.kp, 1)}`, u: r.link}))
    ].sort((a, b) => Date.parse(b.t) - Date.parse(a.t));
    $('#sList').innerHTML = items.map(x => `<li><span class="sw" style="background:${x.c}"></span><a href="${esc(x.u)}" target="_blank" rel="noopener" style="text-decoration:none">${esc(x.txt)}</a><span class="d">${esc(dlong(x.t))}</span></li>`).join('') || '<li class="note">No events in this window.</li>';
    return j._updated;
  } catch (e) { fail('#sFind', 'Space-weather data could not be loaded right now.'); }
}

/* ---------------- Earth events (live EONET) ---------------- */
const ECOL = {wildfires: '#ff7a45', severeStorms: '#7aa7ff', volcanoes: '#ff3d6e', seaLakeIce: '#9fe7ff', floods: '#3dd1ff', earthquakes: '#c69cff', drought: '#e0b04a', dustHaze: '#d9c49a', landslides: '#c49a72', snow: '#ffffff', tempExtremes: '#ff9f43', waterColor: '#4ad9a5', manmade: '#bbbbbb'};
async function loadEvents() {
  try {
    const r = await fetch('https://eonet.gsfc.nasa.gov/api/v3/events?status=all&days=365');
    if (!r.ok) throw new Error(r.status);
    const ev = (await r.json()).events || [];
    const cat = e => e.categories?.[0] || {id: 'other', title: 'Other'};
    const first = e => Date.parse(e.geometry?.[0]?.date);
    const titles = {}; ev.forEach(e => titles[cat(e).id] = cat(e).title);
    const open = ev.filter(e => !e.closed);
    const byCat = {}; ev.forEach(e => byCat[cat(e).id] = (byCat[cat(e).id] || 0) + 1);
    const top = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    $('#eFind').textContent = `NASA logged ${fmt(ev.length)} natural events in the past 12 months; ${top[0] ? titles[top[0][0]].toLowerCase() : 'events'} made up ${top[0] ? Math.round(top[0][1] / ev.length * 100) : 0}% of them. ${fmt(open.length)} have not yet been marked closed.`;
    const newest = [...ev].sort((a, b) => first(b) - first(a))[0];
    kpis('#eKpi', [
      [fmt(ev.length), 'Events in the last 12 months'],
      [fmt(open.length), 'Not yet marked closed'],
      [top[0] ? fmt(top[0][1]) : '—', top[0] ? `${titles[top[0][0]]}, most common` : 'Most common type'],
      [newest ? dshort(first(newest)) : '—', newest ? `Newest: ${newest.title}` : 'Newest']]);
    const months = []; const d0 = new Date(); for (let i = 11; i >= 0; i--) { const d = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() - i, 1)); months.push(d.toISOString().slice(0, 7)); }
    const cats = top.map(([k]) => k);
    draw('eMonth', {type: 'bar', data: {labels: months.map(m => new Date(m + '-01T00:00Z').toLocaleDateString([], {month: 'short', year: '2-digit', timeZone: 'UTC'})),
      datasets: cats.map(k => ({label: titles[k], backgroundColor: ECOL[k] || '#97a3bb', data: months.map(m => ev.filter(e => cat(e).id === k && new Date(first(e)).toISOString().slice(0, 7) === m).length)}))},
      options: {interaction: {mode: 'index', intersect: false}, scales: {x: {stacked: true, grid: {display: false}}, y: {stacked: true, ticks: {precision: 0}}}}});
    const oc = {}; open.forEach(e => oc[cat(e).id] = (oc[cat(e).id] || 0) + 1);
    const ot = Object.entries(oc).sort((a, b) => b[1] - a[1]);
    draw('eOpen', {type: 'bar', data: {labels: ot.map(([k]) => titles[k]), datasets: [{data: ot.map(([, n]) => n), backgroundColor: ot.map(([k]) => ECOL[k] || '#97a3bb'), borderRadius: 4}]},
      options: {indexAxis: 'y', plugins: {legend: {display: false}}, scales: {x: {ticks: {precision: 0}}, y: {grid: {display: false}}}}});
    return new Date().toISOString();
  } catch (e) { fail('#eFind', 'The live EONET feed did not answer. Reload to try again.'); }
}

/* ---------------- freshness + boot ---------------- */
const NAMES = [['Global temperature', loadTemp], ['Asteroid flybys', loadAst], ['Fireballs', loadFire], ['Exoplanets', loadExo], ['Space weather', loadSW], ['Earth events', loadEvents]];
const st = NAMES.map(() => undefined);
const chips = () => { $('#fresh').innerHTML = NAMES.map(([n], i) => { const t = st[i]; const old = t && Date.now() - Date.parse(t) > 6 * 36e5;
  return `<span class="${t ? (old ? 'old' : 'ok') : ''}"><b>${esc(n)}</b> · ${t === undefined ? 'loading…' : t ? (i === 5 ? 'live' : 'updated ' + esc(ago(t))) : 'unavailable'}</span>`; }).join(''); };
chips();
NAMES.forEach(([, f], i) => f().catch(() => null).then(t => { st[i] = t || null; chips(); }));
}
