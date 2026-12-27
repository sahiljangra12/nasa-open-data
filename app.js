/* NASA Open Data Atlas — all live data is fetched in the visitor's browser from NASA's public APIs. */
{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = n => Number(n).toLocaleString('en-US');
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
const utcDay = n => { const d = new Date(Date.now() - n*864e5); return d.toISOString().slice(0,10); };
const clock = d => d.toLocaleTimeString([], {hour:'numeric', minute:'2-digit'});
const shortDate = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString([], {month:'short', day:'numeric'}); };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

let KEY = 'DEMO_KEY';
try { KEY = localStorage.getItem('nasaKey') || 'DEMO_KEY'; } catch {}

/* fetch JSON with optional cache (minutes) so reloads don't spend the API quota */
async function getJSON(url, ttl = 0, ck = String(url)) {
  if (Array.isArray(url)) {
    let last;
    for (const u of url) { try { return await getJSON(u, ttl, ck); } catch (e) { last = e; } }
    throw last;
  }
  if (ttl) {
    try { const c = JSON.parse(localStorage.getItem('c:' + ck)); if (c && Date.now() - c.t < ttl * 6e4) return c.d; } catch {}
  }
  let r;
  try { r = await fetch(url); } catch { const e = new Error(/api\.nasa\.gov/.test(url) ? 'rate' : 'net'); throw e; }
  if (!r.ok) { const e = new Error(r.status === 429 || r.status === 403 ? 'rate' : 'HTTP ' + r.status); e.status = r.status; throw e; }
  const txt = await r.text();
  const d = txt.trim() ? JSON.parse(txt) : [];
  if (ttl) { try { localStorage.setItem('c:' + ck, JSON.stringify({t: Date.now(), d})); } catch {} }
  return d;
}
const errMsg = e => e && e.message === 'rate'
  ? 'NASA\'s shared demo key is busy right now (it allows about 30 calls an hour). Add your free key in the APIs section below, or check back shortly.'
  : 'This feed did not answer just now. It will retry on the next refresh.';
const stamp = k => document.querySelectorAll(`[data-upd="${k}"]`).forEach(el => el.textContent = 'Updated ' + clock(new Date()));
const fail = (el, e) => { el.innerHTML = `<p class="err">${esc(errMsg(e))}</p>`; };

/* ---------- Map: NASA GIBS satellite layers + EONET events ---------- */
const CAT = {
  wildfires:['Wildfires','#ff7a45'], severeStorms:['Severe storms','#7aa7ff'], volcanoes:['Volcanoes','#ff3d6e'],
  seaLakeIce:['Sea & lake ice','#9fe7ff'], floods:['Floods','#3dd1ff'], earthquakes:['Earthquakes','#c69cff'],
  drought:['Drought','#e0b04a'], dustHaze:['Dust & haze','#d9c49a'], landslides:['Landslides','#c49a72'],
  manmade:['Manmade','#bbbbbb'], snow:['Snow','#ffffff'], tempExtremes:['Temperature extremes','#ff9f43'], waterColor:['Water color','#4ad9a5']
};
const catOf = e => e.categories?.[0]?.id || 'other';
const colorOf = id => (CAT[id] || ['', '#cccccc'])[1];
const nameOf = (id, fallback) => (CAT[id] || [fallback || id])[0];

let map, base, evLayer;
const LAYERS = [
  {id:'viirs', label:'True color · yesterday', layer:'VIIRS_NOAA20_CorrectedReflectance_TrueColor', lvl:9, ext:'jpg', day:1},
  {id:'aqua', label:'MODIS Aqua · yesterday', layer:'MODIS_Aqua_CorrectedReflectance_TrueColor', lvl:9, ext:'jpg', day:1},
  {id:'night', label:'Night lights', layer:'VIIRS_Black_Marble', lvl:8, ext:'png', fixed:'2016-01-01'},
  {id:'sst', label:'Sea temperature', layer:'GHRSST_L4_MUR_Sea_Surface_Temperature', lvl:7, ext:'png', day:2}
];
function setBase(l, back = 0) {
  if (base) map.removeLayer(base);
  const date = l.fixed || utcDay(l.day + back);
  const url = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${l.layer}/default/${date}/GoogleMapsCompatible_Level${l.lvl}/{z}/{y}/{x}.${l.ext}`;
  base = L.tileLayer(url, {maxNativeZoom: l.lvl - 1, maxZoom: 9, attribution: 'Imagery: <a href="https://earthdata.nasa.gov/gibs">NASA GIBS</a>', bounds: [[-85.05,-180],[85.05,180]], noWrap: false}).addTo(map);
  base.bringToBack();
  /* if a day's imagery isn't published yet, step back a day (up to 3) */
  let bad = 0, good = 0;
  base.on('tileload', () => good++);
  base.on('tileerror', () => { if (++bad === 6 && !good && !l.fixed && back < 3) setBase(l, back + 1); });
  document.querySelectorAll('#layers button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === l.id));
}
function initMap() {
  if (!window.L) { $('#map').innerHTML = '<p class="err" style="padding:20px">Map library did not load.</p>'; return; }
  const small = innerWidth < 700;
  map = L.map('map', {worldCopyJump: true, minZoom: 1, zoomControl: false, attributionControl: true, scrollWheelZoom: false, dragging: !small, tap: false})
    .setView([20, small ? -20 : 0], small ? 1 : 2);
  $('#layers').innerHTML = LAYERS.map(l => `<button type="button" data-id="${l.id}">${esc(l.label)}</button>`).join('');
  $('#layers').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setBase(LAYERS.find(l => l.id === b.dataset.id)); });
  if (!small) L.control.zoom({position: 'bottomright'}).addTo(map);
  setBase(LAYERS[0]);
  evLayer = L.layerGroup().addTo(map);
  map.on('focus', () => map.scrollWheelZoom.enable());
  map.on('blur', () => map.scrollWheelZoom.disable());
}
function pointOf(g) {
  if (!g) return null;
  let c = g.coordinates;
  while (Array.isArray(c) && Array.isArray(c[0])) c = c[0];
  return Array.isArray(c) && typeof c[0] === 'number' ? [c[1], c[0]] : null;
}

/* ---------- EONET ---------- */
async function loadEONET() {
  try {
    const j = await getJSON('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=60', 4, 'eonet');
    const ev = j.events || [];
    $('#sEvents').textContent = fmt(ev.length);
    const counts = {};
    ev.forEach(e => { const k = catOf(e); counts[k] = (counts[k] || {n:0, t:e.categories?.[0]?.title}); counts[k].n++; });
    const arr = Object.entries(counts).sort((a,b) => b[1].n - a[1].n);
    const max = arr[0]?.[1].n || 1;
    $('#eonetBars').innerHTML = arr.length ? arr.map(([k,v]) => `<div class="row"><span class="name"><span class="sw" style="display:inline-block;background:${colorOf(k)};margin-right:8px"></span>${esc(nameOf(k, v.t))}</span><span class="val">${fmt(v.n)}</span><div class="track"><i style="width:${(v.n/max*100).toFixed(1)}%;background:${colorOf(k)}"></i></div></div>`).join('') : '<p class="mute">No open events reported.</p>';
    const latest = ev.map(e => ({e, g: e.geometry?.[e.geometry.length - 1]})).filter(x => x.g)
      .sort((a,b) => new Date(b.g.date) - new Date(a.g.date)).slice(0, 8);
    $('#eonetList').innerHTML = latest.map(({e,g}) => {
      const k = catOf(e), url = e.sources?.[0]?.url || e.link;
      return `<li><span class="sw" style="background:${colorOf(k)}"></span><a class="t" href="${esc(url)}" target="_blank" rel="noopener">${esc(e.title)}</a><span class="d">${esc(shortDate(g.date))}</span></li>`;
    }).join('') || '<li class="mute">No recent updates.</li>';
    if (evLayer) {
      evLayer.clearLayers();
      ev.forEach(e => {
        const g = e.geometry?.[e.geometry.length - 1], p = pointOf(g); if (!p) return;
        const k = catOf(e), url = e.sources?.[0]?.url || e.link;
        L.circleMarker(p, {radius: 5.5, color: '#000', weight: 1, fillColor: colorOf(k), fillOpacity: .95})
          .bindPopup(`<b>${esc(e.title)}</b><br>${esc(nameOf(k, e.categories?.[0]?.title))} · ${esc(shortDate(g.date))}<br><a href="${esc(url)}" target="_blank" rel="noopener">Source</a>`)
          .addTo(evLayer);
      });
      $('#mapnote').innerHTML = arr.slice(0, 5).map(([k,v]) => `<span><i style="background:${colorOf(k)}"></i>${esc(nameOf(k, v.t))}</span>`).join('');
    }
    stamp('eonet');
  } catch (e) { fail($('#eonetBars'), e); $('#eonetList').innerHTML = ''; }
}

/* ---------- snapshot written every 3 h by the repo's GitHub Action (same origin, no limits) ---------- */
let SNAP = null;
const snap = fetch('data/snapshot.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : null).then(j => SNAP = j).catch(() => null);

/* ---------- APOD ---------- */
async function loadAPOD() {
  try {
    let j;
    try { const r = await fetch('data/apod.json', {cache: 'no-cache'}); if (!r.ok) throw 0; j = await r.json(); if (!j.url) throw 0; }
    catch { j = await getJSON(`https://api.nasa.gov/planetary/apod?api_key=${KEY}&thumbs=true`, 60, 'apod' + ymd(new Date())); }
    const m = $('#apodMedia');
    if (j.media_type === 'image') m.innerHTML = `<a href="${esc(j.page || j.hdurl || j.url)}" target="_blank" rel="noopener"><img src="${esc(j.url)}" alt="${esc(j.title)}"></a>`;
    else if (j.media_type === 'video' && /youtube|vimeo/.test(j.url)) m.innerHTML = `<iframe src="${esc(j.url)}" title="${esc(j.title)}" allowfullscreen loading="lazy"></iframe>`;
    else m.innerHTML = j.thumbnail_url ? `<a href="https://apod.nasa.gov/apod/astropix.html" target="_blank" rel="noopener"><img src="${esc(j.thumbnail_url)}" alt="${esc(j.title)}"></a>` : `<a class="btn" style="margin:20px" href="https://apod.nasa.gov/apod/astropix.html" target="_blank" rel="noopener">Open today's APOD</a>`;
    $('#apodTitle').textContent = j.title || '';
    $('#apodMeta').textContent = [j.date && new Date(j.date + 'T12:00').toLocaleDateString([], {dateStyle:'long'}), j.copyright && '© ' + j.copyright.trim()].filter(Boolean).join(' · ');
    $('#apodText').textContent = j.explanation || '';
    stamp('apod');
  } catch (e) { fail($('#apodMedia'), e); $('#apodMedia').style.aspectRatio = 'auto'; }
}
$('#apodMore').addEventListener('click', e => { const o = $('#apodText').classList.toggle('open'); e.target.textContent = o ? 'Show less' : 'Read full description'; });

/* ---------- EPIC ---------- */
let epicTimer, epicImgs = [], epicIdx = 0, epicOn = !reduced;
async function loadEPIC() {
  try {
    const j = await getJSON(['https://epic.gsfc.nasa.gov/api/natural', `https://api.nasa.gov/EPIC/api/natural?api_key=${KEY}`], 120, 'epic');
    if (!j.length) throw new Error('empty');
    epicImgs = j.map(x => {
      const [d, t] = x.date.split(' '), [Y,M,D] = d.split('-');
      return {src:`https://epic.gsfc.nasa.gov/archive/natural/${Y}/${M}/${D}/jpg/${x.image}.jpg`, d, t};
    });
    const box = $('#epicBox');
    box.innerHTML = `<img id="epicImg" src="${esc(epicImgs[0].src)}" alt="Full disc of Earth photographed by NASA's EPIC camera">`;
    epicImgs.forEach(x => { const i = new Image(); i.src = x.src; });
    epicIdx = 0; showEpic(); startEpic();
    stamp('epic');
  } catch (e) { fail($('#epicBox'), e); $('#epicBox').style.borderRadius = '12px'; $('#epicBox').style.aspectRatio = 'auto'; }
}
function showEpic() {
  const x = epicImgs[epicIdx]; if (!x) return;
  const img = $('#epicImg'); if (img) img.src = x.src;
  $('#epicCap').textContent = `${new Date(x.d + 'T12:00').toLocaleDateString([], {month:'short', day:'numeric'})}, ${x.t.slice(0,5)} UTC · frame ${epicIdx+1} of ${epicImgs.length}`;
}
function startEpic() {
  clearInterval(epicTimer);
  if (epicOn && epicImgs.length > 1) epicTimer = setInterval(() => { epicIdx = (epicIdx + 1) % epicImgs.length; showEpic(); }, 1100);
  $('#epicPlay').textContent = epicOn ? 'Pause' : 'Play';
  $('#epicPlay').setAttribute('aria-pressed', epicOn);
}
$('#epicPlay').addEventListener('click', () => { epicOn = !epicOn; startEpic(); });

/* ---------- NeoWs ---------- */
async function loadNEO() {
  const t = ymd(new Date());
  try {
    const j = await getJSON(`https://api.nasa.gov/neo/rest/v1/feed?start_date=${t}&end_date=${t}&api_key=${KEY}`, 60, 'neo' + t);
    const list = Object.values(j.near_earth_objects || {}).flat().map(a => {
      const c = a.close_approach_data?.[0] || {};
      return {name: a.name.replace(/[()]/g, '').trim(), url: a.nasa_jpl_url, haz: a.is_potentially_hazardous_asteroid,
        dia: a.estimated_diameter?.meters?.estimated_diameter_max, lunar: +c.miss_distance?.lunar, kmh: +c.relative_velocity?.kilometers_per_hour};
    }).filter(a => a.lunar > 0).sort((a,b) => a.lunar - b.lunar);

    const k = $('#neoKpi').querySelectorAll('b');
    k[0].textContent = fmt(list.length);
    k[1].textContent = fmt(list.filter(a => a.haz).length);
    k[2].textContent = list[0] ? list[0].lunar.toFixed(1) : '—';
    const maxL = Math.max(...list.map(a => a.lunar), 1);
    $('#neoRows').innerHTML = list.slice(0, 7).map(a => `<div class="row"><span class="name"><a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.name)}</a>${a.haz ? '<span class="tag">hazard class</span>' : ''}</span><span class="val">${a.lunar.toFixed(1)} LD · ~${fmt(Math.round(a.dia))} m</span><div class="track"><i style="width:${Math.max(3, 100 - a.lunar/maxL*100).toFixed(1)}%;background:${a.haz ? 'var(--red)' : 'var(--blue)'}"></i></div></div>`).join('')
      + '<p class="src" style="margin:4px 0 0">Longer bar = closer pass. 1 LD ≈ 384,400 km. "Hazard class" is NASA\'s size-and-orbit flag, not a threat today.</p>';
    stamp('neo');
  } catch (e) { fail($('#neoRows'), e); }
}

/* ---------- DONKI ---------- */
async function loadDONKI() {
  const s = ymd(daysAgo(30)), e = ymd(new Date()), q = `startDate=${s}&endDate=${e}&api_key=${KEY}`;
  const [f, c, g] = await Promise.allSettled([
    getJSON(`https://api.nasa.gov/DONKI/FLR?${q}`, 60, 'flr' + e),
    getJSON(`https://api.nasa.gov/DONKI/CME?${q}`, 60, 'cme' + e),
    getJSON(`https://api.nasa.gov/DONKI/GST?${q}`, 60, 'gst' + e)]);
  await snap;
  const S = SNAP?.donki || {};
  const pick = (res, k) => res.status === 'fulfilled' ? res.value : (S[k] || null);
  const F = pick(f, 'flr'), C = pick(c, 'cme'), G = pick(g, 'gst');
  if (!F && !C && !G) { fail($('#flareBars'), f.reason); return; }
  const fl = F || [], cm = C || [], gs = G || [];
  const k = $('#dKpi').querySelectorAll('b');
  k[0].textContent = F ? fmt(fl.length) : '—';
  k[1].textContent = C ? fmt(cm.length) : '—';
  k[2].textContent = G ? fmt(gs.length) : '—';
  const cls = {X:0, M:0, C:0, B:0};
  fl.forEach(x => { const l = (x.classType || '')[0]; if (l in cls) cls[l]++; });
  const names = {X:'X-class (strongest)', M:'M-class (strong)', C:'C-class (moderate)', B:'B-class (weak)'};
  const mx = Math.max(...Object.values(cls), 1);
  $('#flareBars').innerHTML = !F ? '<p class="src" style="margin:0">Flare feed unavailable right now.</p>' : Object.entries(cls).filter(([l,n]) => n || l !== 'B').map(([l,n]) => `<div class="row"><span class="name">${names[l]}</span><span class="val">${n}</span><div class="track"><i style="width:${(n/mx*100).toFixed(1)}%;background:${l==='X'?'var(--red)':l==='M'?'#ff9f43':'var(--blue)'}"></i></div></div>`).join('');
  const items = [
    ...fl.map(x => ({t: x.peakTime || x.beginTime, txt: `${x.classType} solar flare${x.sourceLocation ? ' at ' + x.sourceLocation : ''}`, c: '#ff9f43', u: x.link})),
    ...cm.map(x => { const a = (x.cmeAnalyses || []).find(y => y.isMostAccurate) || x.cmeAnalyses?.[0];
      return {t: x.startTime, txt: `Coronal mass ejection${a?.speed ? ' · ' + fmt(Math.round(a.speed)) + ' km/s' : ''}`, c: '#c69cff', u: x.link}; }),
    ...gs.map(x => ({t: x.startTime, txt: `Geomagnetic storm · peak Kp ${Math.max(...(x.allKpIndex || []).map(y => y.kpIndex), 0)}`, c: '#3ddc97', u: x.link}))
  ].sort((a,b) => new Date(b.t) - new Date(a.t)).slice(0, 6);
  $('#dList').innerHTML = items.map(x => `<li><span class="sw" style="background:${x.c}"></span><a class="t" href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.txt)}</a><span class="d">${esc(shortDate(x.t))}</span></li>`).join('');
  stamp('donki');
}

/* ---------- Exoplanets ---------- */
async function loadPlanets() {
  try {
    await snap;
    if (!SNAP?.exoplanets) throw new Error('none');
    $('#sPlanets').textContent = fmt(SNAP.exoplanets);
  } catch { $('#sPlanets').innerHTML = '<a href="https://exoplanetarchive.ipac.caltech.edu" target="_blank" rel="noopener" style="font-size:18px">Open archive</a>'; }
}

/* ---------- CMR: Earth-science catalog ---------- */
const CMR = 'https://cmr.earthdata.nasa.gov/search/collections.json';
let cmrState = {q:'', apply:null, page:1};
async function loadTopics() {
  try {
    const r = await fetch(`${CMR}?page_size=0&include_facets=v2`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const hits = r.headers.get('CMR-Hits');
    const j = await r.json();
    if (hits) $('#sCmr').textContent = fmt(hits);
    else { try { const u = await getJSON('https://cmr.earthdata.nasa.gov/search/collections.umm_json?page_size=0'); $('#sCmr').textContent = fmt(u.hits); } catch {} }
    const kw = (j.feed?.facets?.children || []).find(f => /keyword/i.test(f.title));
    const tops = (kw?.children || []).filter(t => t.count).sort((a,b) => b.count - a.count);
    $('#topics').innerHTML = tops.map((t, i) => `<button class="topic" type="button" data-i="${i}" aria-pressed="false"><b>${esc(t.title)}</b><span>${fmt(t.count)}</span></button>`).join('');
    $('#topics').onclick = e => {
      const b = e.target.closest('.topic'); if (!b) return;
      const on = b.getAttribute('aria-pressed') !== 'true';
      document.querySelectorAll('.topic').forEach(x => x.setAttribute('aria-pressed', 'false'));
      b.setAttribute('aria-pressed', on);
      const t = tops[+b.dataset.i];
      cmrState.apply = on ? t.links?.apply : null; cmrState.topic = on ? t.title : '';
      cmrState.page = 1; searchCMR();
    };
  } catch (e) { $('#topics').innerHTML = `<p class="err">${esc(errMsg(e))}</p>`; }
}
async function searchCMR(more) {
  const out = $('#cmrOut');
  if (!more) out.innerHTML = '<div class="skel"></div>';
  const u = new URL(cmrState.apply || CMR);
  u.searchParams.delete('include_facets');
  u.searchParams.set('page_size', 12);
  u.searchParams.set('page_num', cmrState.page);
  if (cmrState.q) u.searchParams.set('keyword', cmrState.q); else u.searchParams.delete('keyword');
  if (!cmrState.q) u.searchParams.set('sort_key[]', '-usage_score');
  try {
    let r = await fetch(u);
    if (r.status === 400 && u.searchParams.has('sort_key[]')) { u.searchParams.delete('sort_key[]'); r = await fetch(u); }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const hits = +r.headers.get('CMR-Hits') || null;
    const j = await r.json(), ents = j.feed?.entry || [];
    const html = ents.map(x => {
      const t0 = x.time_start ? x.time_start.slice(0,4) : '', t1 = x.time_end ? x.time_end.slice(0,4) : 'present';
      const sum = (x.summary || '').replace(/\s+/g, ' ');
      return `<article class="res"><b>${esc(x.title || x.dataset_id)}</b>
        <div class="meta"><span>${esc(x.short_name)}${x.version_id ? ' v' + esc(x.version_id) : ''}</span>${x.data_center ? `<span>${esc(x.data_center)}</span>` : ''}${t0 ? `<span>${esc(t0)}–${esc(t1)}</span>` : ''}${x.online_access_flag ? '<span style="color:var(--ok)">Downloadable</span>' : ''}</div>
        <p>${esc(sum.length > 230 ? sum.slice(0, 230).replace(/\s\S*$/, '') + '…' : sum)}</p>
        <div class="acts"><a href="https://search.earthdata.nasa.gov/search?p=${esc(x.id)}" target="_blank" rel="noopener">Open in Earthdata Search</a><a href="https://cmr.earthdata.nasa.gov/search/concepts/${esc(x.id)}.html" target="_blank" rel="noopener">Full metadata</a></div></article>`;
    }).join('');
    if (more) out.insertAdjacentHTML('beforeend', html); else out.innerHTML = html || '<p class="none">No datasets match. Try a broader word.</p>';
    const shown = out.querySelectorAll('.res').length;
    const label = [cmrState.topic, cmrState.q && `"${cmrState.q}"`].filter(Boolean).join(' + ');
    $('#cmrStatus').textContent = label ? `${hits ? fmt(hits) : shown} datasets for ${label}. Showing ${shown}.` : `Showing ${shown} of the most-used collections${hits ? ' out of ' + fmt(hits) : ''}.`;
    $('#cmrMore').hidden = !(hits && shown < hits && ents.length);
  } catch (e) { out.innerHTML = `<p class="err">${esc(errMsg(e))}</p>`; }
}
$('#cmrForm').addEventListener('submit', e => { e.preventDefault(); cmrState.q = $('#cmrQ').value.trim(); cmrState.page = 1; searchCMR(); });
$('#cmrMore').addEventListener('click', () => { cmrState.page++; searchCMR(true); });

/* ---------- Image library ---------- */
const IMGQ = ['Artemis', 'James Webb', 'Mars', 'Hubble', 'Space station', 'Earth from space', 'Sun', 'Saturn'];
async function loadImages(q) {
  const g = $('#gallery');
  g.innerHTML = '<div class="skel" style="grid-column:1/-1"></div>';
  document.querySelectorAll('#imgChips .chip').forEach(c => c.setAttribute('aria-pressed', c.dataset.q === q));
  try {
    const j = await getJSON(`https://images-api.nasa.gov/search?q=${encodeURIComponent(q)}&media_type=image&page_size=24`, 30, 'img:' + q);
    const items = (j.collection?.items || []).filter(i => i.links?.[0]?.href);
    g.innerHTML = items.map(i => { const d = i.data?.[0] || {};
      return `<a href="https://images.nasa.gov/details/${encodeURIComponent(d.nasa_id)}" target="_blank" rel="noopener"><img src="${esc(i.links[0].href)}" alt="${esc(d.title)}" loading="lazy"><span>${esc(d.title)}</span></a>`; }).join('') || '<p class="none">No images found.</p>';
  } catch (e) { g.innerHTML = `<p class="err">${esc(errMsg(e))}</p>`; }
}
$('#imgChips').innerHTML = IMGQ.map(q => `<button class="chip" type="button" data-q="${esc(q)}" aria-pressed="false">${esc(q)}</button>`).join('');
$('#imgChips').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) { $('#imgQ').value = ''; loadImages(b.dataset.q); } });
$('#imgForm').addEventListener('submit', e => { e.preventDefault(); const q = $('#imgQ').value.trim(); if (q) loadImages(q); });

/* ---------- Directory of NASA data archives ---------- */
const CATS = [
 {id:'earth', name:'Earth science', c:'#3ddc97', note:'Satellite, airborne and ground data on air, water, land, ice and life. Most of it is searchable together through Earthdata Search.', items:[
  ['Earthdata Search','Search and download from every NASA Earth-science archive (EOSDIS) at once.','https://search.earthdata.nasa.gov',1],
  ['Worldview','Browse daily global satellite imagery back to 2000, layer by layer.','https://worldview.earthdata.nasa.gov'],
  ['GIBS imagery service','Tiled global imagery (1,000+ layers) for maps and apps; the map above uses it.','https://nasa-gibs.github.io/gibs-api-docs/',1],
  ['EONET natural events','Curated feed of wildfires, storms, volcanoes, ice and more, with sources.','https://eonet.gsfc.nasa.gov',1],
  ['GES DISC','Atmospheric composition, precipitation (GPM, IMERG) and reanalysis (MERRA-2).','https://disc.gsfc.nasa.gov'],
  ['PO.DAAC','Physical oceanography: sea surface temperature, sea level, ocean winds, SWOT.','https://podaac.jpl.nasa.gov'],
  ['OB.DAAC','Ocean biology and colour: chlorophyll, PACE, MODIS ocean colour.','https://oceancolor.gsfc.nasa.gov'],
  ['NSIDC DAAC','Snow, sea ice, glaciers, ice sheets and frozen ground (ICESat-2, SMAP).','https://nsidc.org/data'],
  ['LP DAAC','Land processes: land cover, vegetation indices, elevation, Landsat-Sentinel HLS.','https://lpdaac.usgs.gov'],
  ['LAADS DAAC','MODIS and VIIRS atmosphere and land products at full resolution.','https://ladsweb.modaps.eosdis.nasa.gov'],
  ['ASF DAAC','Synthetic aperture radar: Sentinel-1, NISAR, ALOS, UAVSAR.','https://asf.alaska.edu'],
  ['ORNL DAAC','Biogeochemistry and ecosystems: carbon, field campaigns, GEDI forest structure.','https://daac.ornl.gov'],
  ['ASDC (Langley)','Radiation budget, clouds, aerosols and tropospheric chemistry (CERES, TEMPO).','https://asdc.larc.nasa.gov'],
  ['GHRC','Lightning, hurricanes and hydrology from field campaigns and satellites.','https://ghrc.nsstc.nasa.gov'],
  ['SEDAC','Socioeconomic data: population grids, hazards, human footprint.','https://www.earthdata.nasa.gov/centers/sedac-daac'],
  ['CDDIS','Space geodesy: GNSS, laser ranging, Earth orientation.','https://cddis.nasa.gov'],
  ['FIRMS','Active fire detections within three hours of satellite pass.','https://firms.modaps.eosdis.nasa.gov'],
  ['POWER','Solar and weather data shaped for energy, buildings and farming.','https://power.larc.nasa.gov'],
  ['GISTEMP','NASA GISS global surface temperature record since 1880.','https://data.giss.nasa.gov/gistemp/'],
  ['Sea level portal','Satellite and tide-gauge sea level data and projections.','https://sealevel.nasa.gov']]},
 {id:'planetary', name:'Planetary science', c:'#ff9f43', note:'Everything returned from planets, moons, comets and asteroids, archived for good in the Planetary Data System.', items:[
  ['Planetary Data System (PDS)','The permanent archive for all NASA planetary mission data.','https://pds.nasa.gov'],
  ['PDS Imaging','Camera data from Mars rovers, orbiters, Cassini, Juno and more.','https://pds-imaging.jpl.nasa.gov'],
  ['PDS Geosciences','Surface and interior data for Mars, the Moon, Venus and Mercury.','https://pds-geosciences.wustl.edu'],
  ['PDS Atmospheres','Planetary atmospheres, weather stations and probes.','https://pds-atmospheres.nmsu.edu'],
  ['PDS Small Bodies','Asteroid, comet and dust data.','https://pds-smallbodies.astro.umd.edu'],
  ['PDS Planetary Plasma','Fields and particles around the planets.','https://pds-ppi.igpp.ucla.edu'],
  ['PDS Rings','Ring systems of Saturn, Uranus, Neptune and Jupiter.','https://pds-rings.seti.org'],
  ['NASA Trek','Map portals for the Moon, Mars, Vesta and other worlds.','https://trek.nasa.gov'],
  ['NeoWs asteroid feed','Near-Earth asteroid close approaches by date.','https://api.nasa.gov',1],
  ['JPL Small-Body Database','Orbits and physical data for 1.4 million+ asteroids and comets.','https://ssd.jpl.nasa.gov/tools/sbdb_query.html'],
  ['JPL Horizons','Precise positions of solar system bodies and spacecraft.','https://ssd.jpl.nasa.gov/horizons/'],
  ['CNEOS','Close approaches, impact-risk table and fireball reports.','https://cneos.jpl.nasa.gov'],
  ['NSSDCA','NASA Space Science Data Coordinated Archive and mission catalog.','https://nssdc.gsfc.nasa.gov']]},
 {id:'astro', name:'Astrophysics', c:'#c69cff', note:'Telescope data from radio to gamma rays, split across archives by wavelength.', items:[
  ['MAST','Hubble, James Webb, TESS, Kepler and other optical/UV missions.','https://archive.stsci.edu'],
  ['HEASARC','X-ray and gamma-ray astronomy: Chandra, Fermi, Swift, NICER, XRISM.','https://heasarc.gsfc.nasa.gov'],
  ['IRSA','Infrared: Spitzer, WISE/NEOWISE, 2MASS, SPHEREx.','https://irsa.ipac.caltech.edu'],
  ['NASA Exoplanet Archive','Every confirmed exoplanet with its parameters; the count above comes from here.','https://exoplanetarchive.ipac.caltech.edu',1],
  ['NED','NASA/IPAC Extragalactic Database: galaxies, redshifts, distances.','https://ned.ipac.caltech.edu'],
  ['LAMBDA','Cosmic microwave background data and tools.','https://lambda.gsfc.nasa.gov'],
  ['Fermi Science Support Center','Gamma-ray photon data and analysis tools.','https://fermi.gsfc.nasa.gov/ssc/'],
  ['Astrophysics Data System','Literature search linked to the data behind papers.','https://ui.adsabs.harvard.edu']]},
 {id:'helio', name:'Heliophysics & space weather', c:'#ffd166', note:'The Sun, the solar wind and their effect on Earth\'s magnetic field and upper atmosphere.', items:[
  ['DONKI','Space weather event database: flares, CMEs, storms; feeds this page.','https://kauai.ccmc.gsfc.nasa.gov/DONKI/',1],
  ['CDAWeb (SPDF)','Time-series data from 100+ heliophysics missions.','https://cdaweb.gsfc.nasa.gov'],
  ['OMNIWeb','Solar wind and magnetic field data at Earth since 1963.','https://omniweb.gsfc.nasa.gov'],
  ['SDO data','Solar Dynamics Observatory images and magnetograms.','https://sdo.gsfc.nasa.gov/data/'],
  ['Solar Data Analysis Center','Solar mission archives (SOHO, STEREO, more).','https://umbra.nascom.nasa.gov'],
  ['Helioviewer','Browse and stack solar imagery across missions.','https://helioviewer.org'],
  ['CCMC','Space weather models you can run or browse.','https://ccmc.gsfc.nasa.gov']]},
 {id:'bio', name:'Life & physical sciences in space', c:'#ff6b9a', note:'Biology, human health and physics experiments flown on the ISS and other missions.', items:[
  ['Open Science Data Repository','Spaceflight omics, phenotype and imaging data (includes GeneLab).','https://osdr.nasa.gov'],
  ['Physical Sciences Informatics','Microgravity physics and materials experiments.','https://psi.ndc.nasa.gov'],
  ['Life Sciences Data Archive','Human and animal research from spaceflight.','https://lsda.jsc.nasa.gov'],
  ['Astromaterials curation','Apollo lunar samples, meteorites and returned samples.','https://curator.jsc.nasa.gov']]},
 {id:'aero', name:'Aeronautics', c:'#4ad9a5', note:'Flight, air traffic and safety data from NASA\'s aviation research.', items:[
  ['DASHlink','Flight data sets and machine learning for aviation safety.','https://c3.ndc.nasa.gov/dashlink/'],
  ['Aviation Safety Reporting System','Confidential pilot and controller incident reports, searchable.','https://asrs.arc.nasa.gov'],
  ['Prognostics data repository','Run-to-failure data: batteries, turbofan engines, bearings.','https://www.nasa.gov/intelligent-systems-division/discovery-and-systems-health/pcoe/pcoe-data-set-repository/']]},
 {id:'tech', name:'Technology, research & code', c:'#7aa7ff', note:'What NASA builds and publishes: projects, patents, software, reports.', items:[
  ['data.nasa.gov','NASA\'s open data portal across all mission directorates.','https://data.nasa.gov'],
  ['api.nasa.gov','One key for APOD, NeoWs, DONKI, EPIC and more.','https://api.nasa.gov',1],
  ['TechPort','Every NASA technology project, with budgets and status.','https://techport.nasa.gov'],
  ['Technology Transfer','NASA patents available to license.','https://technology.nasa.gov'],
  ['NASA Software Catalog','1,000+ NASA software programs free to use.','https://software.nasa.gov'],
  ['NTRS','NASA Technical Reports Server: papers and reports since 1917.','https://ntrs.nasa.gov'],
  ['NASA on GitHub','NASA\'s open-source code.','https://github.com/nasa']]},
 {id:'media', name:'Images, video & visualisation', c:'#fc3d21', note:'Public-domain photos, film and science visualisations.', items:[
  ['NASA Image and Video Library','140,000+ public-domain images, video and audio.','https://images.nasa.gov',1],
  ['APOD','A new space image every day since 1995.','https://apod.nasa.gov',1],
  ['EPIC','Full-disc Earth images several times a day from DSCOVR.','https://epic.gsfc.nasa.gov',1],
  ['Astronaut photography','Over 4 million photos taken by astronauts from orbit.','https://eol.jsc.nasa.gov'],
  ['Scientific Visualization Studio','Data visualisations and animations, free to reuse.','https://svs.gsfc.nasa.gov']]}
];
let catSel = 'all';
function renderCatalog() {
  const q = $('#catFind').value.trim().toLowerCase();
  const total = CATS.reduce((s,c) => s + c.items.length, 0);
  $('#catChips').innerHTML = [`<button class="chip" type="button" data-c="all" aria-pressed="${catSel==='all'}">All<small>${total}</small></button>`]
    .concat(CATS.map(c => `<button class="chip" type="button" data-c="${c.id}" aria-pressed="${catSel===c.id}">${esc(c.name)}<small>${c.items.length}</small></button>`)).join('');
  let shown = 0;
  const html = CATS.filter(c => catSel === 'all' || c.id === catSel).map(c => {
    const it = c.items.filter(([n,d,u]) => !q || (n + ' ' + d + ' ' + c.name).toLowerCase().includes(q));
    shown += it.length;
    if (!it.length) return '';
    return `<div class="cat"><div class="cat-h"><h3>${esc(c.name)}</h3><p>${esc(c.note)}</p></div><div class="grid">${it.map(([n,d,u,live]) =>
      `<a class="ds" style="--c:${c.c}" href="${esc(u)}" target="_blank" rel="noopener"><b>${esc(n)}</b><span>${esc(d)}</span><em>${live ? '<span class="lv">Live here · </span>' : ''}${esc(u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</em></a>`).join('')}</div></div>`;
  }).join('');
  $('#catOut').innerHTML = html || '<p class="none">No archive matches that filter.</p>';
  $('#catCount').textContent = `${shown} of ${total} archives · ${CATS.length} categories`;
}
$('#catChips').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) { catSel = b.dataset.c; renderCatalog(); } });
$('#catFind').addEventListener('input', renderCatalog);

/* ---------- API table ---------- */
const APIS = [
 ['APOD','Daily astronomy image and explanation','api.nasa.gov key','Daily','https://api.nasa.gov'],
 ['EPIC','Full-disc Earth images from DSCOVR','api.nasa.gov key','Several a day','https://epic.gsfc.nasa.gov/about/api'],
 ['NeoWs','Near-Earth asteroid flybys by date','api.nasa.gov key','Daily','https://api.nasa.gov'],
 ['DONKI','Flares, CMEs, geomagnetic storms','api.nasa.gov key','As events occur','https://kauai.ccmc.gsfc.nasa.gov/DONKI/'],
 ['EONET','Open natural events worldwide','None','Hourly to daily','https://eonet.gsfc.nasa.gov/docs/v3'],
 ['CMR','Search all EOSDIS dataset collections','None','Continuous','https://cmr.earthdata.nasa.gov/search/site/docs/search/api.html'],
 ['GIBS','Global satellite imagery tiles','None','Daily','https://nasa-gibs.github.io/gibs-api-docs/'],
 ['Exoplanet Archive TAP','SQL queries over exoplanet tables','None','Weekly','https://exoplanetarchive.ipac.caltech.edu/docs/TAP/usingTAP.html'],
 ['Image and Video Library','Search NASA media','None','Continuous','https://images.nasa.gov/docs/images.nasa.gov_api_docs.pdf']
];
$('#apiRows').innerHTML = APIS.map(([n,w,k,f,u]) => `<tr><td data-l="API"><a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}</a></td><td data-l="Gives">${esc(w)}</td><td data-l="Key">${esc(k)}</td><td data-l="Updates">${esc(f)}</td></tr>`).join('');
$('#keySave').addEventListener('click', () => {
  const v = $('#keyIn').value.trim();
  try { if (v) localStorage.setItem('nasaKey', v); else localStorage.removeItem('nasaKey'); Object.keys(localStorage).filter(k => k.startsWith('c:')).forEach(k => localStorage.removeItem(k)); } catch {}
  KEY = v || 'DEMO_KEY';
  $('#keyIn').value = '';
  $('#keyMsg').textContent = v ? 'Saved in this browser. Reloading the live feeds with your key…' : 'Back on the demo key.';
  refreshKeyed();
});
if (KEY !== 'DEMO_KEY') $('#keyMsg').textContent = 'Using your own key from this browser.';

/* ---------- Six questions, answered from the hourly data ---------- */
const QS = [
 {id:'temp', w:'w7', c:'#ff6b3d', q:'Is Earth getting hotter?', why:'Every tenth of a degree shifts heatwaves, rainfall and sea level. This is the record scientists use to track it.', link:'dashboards.html#climate'},
 {id:'ast', w:'w5', c:'#4c86ff', q:'Is any asteroid coming close?', why:'NASA tracks every known rock that passes near Earth. Most are small and harmless, but finding them early is how we stay safe.', link:'dashboards.html#asteroids'},
 {id:'ev', c:'#3ddc97', q:'What is NASA watching on Earth right now?', why:'Satellites spot wildfires, storms and volcanic eruptions as they happen, often before they reach the news.', link:'dashboards.html#events'},
 {id:'fire', c:'#ffb347', q:'How often do space rocks explode in our sky?', why:'Bright fireballs hit the atmosphere every few weeks. Counting them tells us how much natural debris reaches Earth.', link:'dashboards.html#fireballs'},
 {id:'exo', c:'#c69cff', q:'Are there other Earth-like worlds?', why:'Each new planet narrows the search for places where life could exist beyond our solar system.', link:'dashboards.html#exoplanets'},
 {id:'sun', w:'w5', c:'#ffd166', q:'Is the Sun calm or stormy?', why:'Solar eruptions can disrupt satellites, GPS and power grids, and cause auroras far from the poles.', link:'dashboards.html#spaceweather'}
];
const HOW = `  <div class="how-tile tile reveal-skip">
   <div><b>1 · Source</b><h4>Straight from NASA</h4><p>GISS, JPL, the Exoplanet Archive, EONET and DONKI publish the raw data. Nothing here is typed in by hand.</p></div>
   <div><b>2 · Refresh</b><h4>Pulled every hour</h4><p>An automatic job fetches the latest files hourly, so the numbers move when NASA's do.</p></div>
   <div><b>3 · Use it</b><h4>Read it, then go deeper</h4><p>Each answer links to a dashboard, and each dashboard links to the original dataset you can download and cite.</p></div>
  </div>`;
const qCard = x => `<a class="q ${x.w || ''}" id="q-${x.id}" style="--c:${x.c}" href="${x.link}"><h3>${esc(x.q)}</h3><div class="ans">…</div><div class="viz"></div><p class="say">Loading the latest NASA data…</p><p class="why">${esc(x.why)}</p><span class="go">See the dashboard →</span></a>`;
const drawQs = () => { const g = $('#qgrid'); if (g) g.innerHTML = QS.map(qCard).join('') + HOW; };
const setQ = (id, a, unit, say, viz = '') => { const el = document.getElementById('q-' + id); if (!el) return;
  el.querySelector('.ans').innerHTML = `${esc(a)}${unit ? `<small>${esc(unit)}</small>` : ''}`;
  el.querySelector('.say').textContent = say; const v = el.querySelector('.viz'); v.className = 'viz' + (viz.startsWith('<i') ? ' stripes' : ''); v.innerHTML = viz; };
const tCol = v => { const st = [[-0.6,[8,48,107]],[-0.3,[66,146,198]],[0,[230,234,245]],[0.4,[251,146,114]],[0.8,[203,24,29]],[1.3,[103,0,13]]]; v = Math.max(-0.6, Math.min(1.3, v));
  for (let i = 1; i < st.length; i++) if (v <= st[i][0]) { const [a, ca] = st[i-1], [b, cb] = st[i], t = (v - a) / (b - a); return `rgb(${ca.map((x, j) => Math.round(x + (cb[j] - x) * t)).join(',')})`; } };
const bars = (vals, col) => { const m = Math.max(...vals, 1), w = 100 / vals.length;
  return `<svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">${vals.map((v, i) => `<rect x="${(i * w + w * .15).toFixed(2)}" y="${(40 - v / m * 38).toFixed(2)}" width="${(w * .7).toFixed(2)}" height="${(v / m * 38).toFixed(2)}" rx=".6" fill="${col}" opacity="${(.45 + .55 * i / vals.length).toFixed(2)}"/>`).join('')}</svg>`; };
const sign = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2);
const dget = n => fetch(`data/${n}.json`, {cache: 'no-cache'}).then(r => { if (!r.ok) throw 0; return r.json(); });
async function loadQuestions() {
  drawQs();
  const MON = {Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11};
  const jobs = {
    temp: async () => { const g = await dget('gistemp'), a = g.annual.at(-1), top = [...g.annual].sort((x, y) => y[1] - x[1]);
      const since = Math.min(...top.slice(0, 10).map(r => r[0]));
      return [sign(a[1]), '°C', `Yes. ${a[0]} was ${a[1].toFixed(2)} °C warmer than the 1951–1980 average, and all ten hottest years on record came after ${since - 1}.`, g.annual.map(([y, v]) => `<i style="background:${tCol(v)}" title="${y}"></i>`).join('')]; },
    ast: async () => { const j = await dget('closeapproach'), now = Date.now();
      const t = s => { const m = s.match(/(\d{4})-(\w{3})-(\d{2}) (\d{2}):(\d{2})/); return m ? Date.UTC(+m[1], MON[m[2]], +m[3], +m[4], +m[5]) : NaN; };
      const next = j.rows.map(r => ({...r, t: t(r.date)})).filter(r => r.t >= now).sort((a, b) => a.ld - b.ld);
      const c = next[0];
      $('#sNeo').textContent = next.length;
      const t0 = now - 30 * 864e5, t1 = now + 60 * 864e5, all = j.rows.map(r => ({...r, t: t(r.date)})).filter(r => !isNaN(r.t));
      const dots = `<svg viewBox="0 0 300 40" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><line x1="${((now - t0) / (t1 - t0) * 300).toFixed(1)}" x2="${((now - t0) / (t1 - t0) * 300).toFixed(1)}" y1="0" y2="40" stroke="#fc3d21" stroke-width="1" stroke-dasharray="3 3"/>${all.map(r => `<circle cx="${((r.t - t0) / (t1 - t0) * 300).toFixed(2)}" cy="${(3 + r.ld / 20 * 34).toFixed(2)}" r="1.6" fill="${r.t >= now ? '#ffffff' : 'rgba(255,255,255,.32)'}"/>`).join('')}</svg>`;
      return [String(next.length), 'flybys', c ? `Over the next 60 days. The closest, ${c.name.replace(/[()]/g, '').trim()}, passes on ${new Date(c.t).toLocaleDateString([], {month: 'short', day: 'numeric', timeZone: 'UTC'})} at ${c.ld.toFixed(1)} times the Moon's distance. Every one passes clear of Earth.` : 'No close passes in the next 60 days.', dots]; },
    ev: async () => { const j = await getJSON('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=60', 4, 'eonet'); const ev = j.events || [];
      const n = {}; ev.forEach(e => { const k = e.categories?.[0]?.title || 'Other'; n[k] = (n[k] || 0) + 1; });
      const top = Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${v} ${k.toLowerCase()}`);
      const tot = ev.length || 1, cols = ['#ff7a45', '#9fe7ff', '#ff3d6e', '#7aa7ff', '#ffd166'];
      const stack = `<svg viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true" style="height:14px;border-radius:7px">${(() => { let x = 0; return Object.entries(n).sort((a, b) => b[1] - a[1]).map(([, v], i) => { const w = v / tot * 100, r = `<rect x="${x.toFixed(2)}" y="0" width="${w.toFixed(2)}" height="12" fill="${cols[i % 5]}"/>`; x += w; return r; }).join(''); })()}</svg>`;
      return [String(ev.length), 'open events', `Active right now, including ${top.join(', ')}.`, stack]; },
    fire: async () => { const j = await dget('fireballs'), yr = Date.now() - 365 * 864e5;
      const r = j.rows.filter(x => Date.parse(x.date.replace(' ', 'T') + 'Z') > yr);
      const yN = new Date().getUTCFullYear(), per = Array.from({length: 20}, (_, i) => j.rows.filter(x => +x.date.slice(0, 4) === yN - 19 + i).length);
      return [String(r.length), 'in 12 months', `About one every ${Math.round(365 / Math.max(r.length, 1))} days was big enough for US sensors to record. Almost all burn up harmlessly.`, bars(per, '#ffffff')]; },
    exo: async () => { const j = await dget('exoplanets'), ix = j.cols.indexOf('pl_rade');
      const rocky = j.rows.filter(r => r[ix] != null && r[ix] <= 1.6).length;
      const yi = j.cols.indexOf('disc_year'), yN = new Date().getUTCFullYear(), per = Array.from({length: 25}, (_, i) => j.rows.filter(r => r[yi] === yN - 24 + i).length);
      return [j.count.toLocaleString('en-US'), 'planets', `Confirmed so far. ${rocky.toLocaleString('en-US')} of them are close to Earth's size, small enough to likely be rocky.`, bars(per, '#ffffff')]; },
    sun: async () => { const j = await dget('donki');
      if (!j.cme) return ['—', '', 'NASA\'s space-weather service is not responding right now. This answer fills in at the next hourly refresh.'];
      const sp = j.cme.filter(r => r.speed), fast = Math.max(0, ...sp.map(r => r.speed)), kp = Math.max(0, ...(j.gst || []).map(r => r.kp));
      const wk = Array.from({length: 13}, (_, i) => j.cme.filter(r => { const d = (Date.now() - Date.parse(r.t)) / 6048e5; return d >= 12 - i && d < 13 - i; }).length);
      return [String(j.cme.length), 'eruptions', `Coronal mass ejections in the last 90 days; the fastest left the Sun at ${Math.round(fast).toLocaleString('en-US')} km/s.${kp ? ` Strongest storm at Earth: Kp ${kp.toFixed(1)}.` : ''}`, bars(wk, '#ffffff')]; }
  };
  await Promise.all(Object.entries(jobs).map(([k, f]) => f().then(v => setQ(k, ...v)).catch(e => { console.warn('q', k, e); setQ(k, '—', '', 'This answer could not be loaded right now. It retries automatically.'); })));
}

/* ---------- boot + live refresh ---------- */
const has = id => !!document.getElementById(id);
function refreshKeyed() { loadAPOD(); loadEPIC(); if (has('neoRows')) loadNEO(); if (has('flareBars')) loadDONKI(); }
function refreshOpen() { loadEONET(); }
initMap();
renderCatalog();
loadQuestions();
Promise.allSettled([loadEONET(), loadAPOD(), loadEPIC(), has('neoRows') ? loadNEO() : 0, has('flareBars') ? loadDONKI() : 0, loadPlanets(), loadTopics(), searchCMR(), loadImages(IMGQ[0])])
  .then(() => { $('#liveTxt').textContent = 'Live · updated ' + clock(new Date()); });
setInterval(() => { refreshOpen(); $('#liveTxt').textContent = 'Live · updated ' + clock(new Date()); }, 5 * 6e4);
setInterval(refreshKeyed, 30 * 6e4);

}
