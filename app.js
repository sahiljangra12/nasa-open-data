/* NASA Open Data Atlas - home page. Statistics come from calc.js, the same code the dashboards use. */
{
const $ = s => document.querySelector(s);
const {esc, href} = Atlas;
const fmt = n => Number(n).toLocaleString('en-US');
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const utcDay = n => { const d = new Date(Date.now() - n*864e5); return d.toISOString().slice(0,10); };
const clock = d => d.toLocaleTimeString([], {hour:'numeric', minute:'2-digit'});
const shortDate = s => { const d = new Date(s); return isNaN(d) ? '' : Atlas.dshort(d); };   /* source dates are UTC */
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

let KEY = 'DEMO_KEY';
try { KEY = localStorage.getItem('nasaKey') || 'DEMO_KEY'; } catch {}

const got = {};   /* when each cached answer was really downloaded */
/* fetch JSON with optional cache (minutes) so reloads don't spend the API quota */
async function getJSON(url, ttl = 0, ck = String(url)) {
  if (Array.isArray(url)) {
    let last;
    for (const u of url) { try { return await getJSON(u, ttl, ck); } catch (e) { last = e; } }
    throw last;
  }
  if (ttl) {
    try { const c = JSON.parse(localStorage.getItem('c:' + ck)); if (c && Date.now() - c.t < ttl * 6e4) { got[ck] = c.t; return c.d; } } catch {}
  }
  let r;
  try { r = await fetch(url, {signal: AbortSignal.timeout?.(25000)}); } catch { const e = new Error(/api\.nasa\.gov/.test(url) ? 'rate' : 'net'); throw e; }
  if (!r.ok) { const e = new Error(r.status === 429 || r.status === 403 ? 'rate' : 'HTTP ' + r.status); e.status = r.status; throw e; }
  const txt = await r.text();
  const d = txt.trim() ? JSON.parse(txt) : [];
  got[ck] = Date.now();
  if (ttl) { try { localStorage.setItem('c:' + ck, JSON.stringify({t: Date.now(), d})); } catch {} }
  return d;
}
const errMsg = e => e && e.message === 'rate'
  ? 'NASA\'s shared demo key is busy right now (it allows about 30 calls an hour). Add your free key in the APIs section below, or check back shortly.'
  : 'This feed did not answer just now. It will retry on the next refresh.';
const stamp = (k, t = Date.now(), word = 'Updated') => document.querySelectorAll(`[data-upd="${k}"]`).forEach(el => el.textContent = `${word} ${clock(new Date(t))}`);
const fail = (el, e) => { el.innerHTML = `<p class="err">${esc(errMsg(e))}</p>`; };

/* ---------- Map: NASA GIBS satellite layers + EONET events ---------- */
const CAT = {
  wildfires:['Wildfires','#ff7a45'], severeStorms:['Severe storms','#7aa7ff'], volcanoes:['Volcanoes','#ff3d6e'],
  seaLakeIce:['Sea & lake ice','#9fe7ff'], floods:['Floods','#3dd1ff'], earthquakes:['Earthquakes','#c69cff'],
  drought:['Drought','#e0b04a'], dustHaze:['Dust & haze','#d9c49a'], landslides:['Landslides','#c49a72'],
  manmade:['Manmade','#bbbbbb'], snow:['Snow','#ffffff'], tempExtremes:['Temperature extremes','#ff9f43'], waterColor:['Water color','#4ad9a5']
};
const colorOf = id => (CAT[id] || ['', '#cccccc'])[1];
const nameOf = (id, fallback) => (CAT[id] || [fallback || id])[0];

let map, base, evLayer;
const LAYERS = [
  {id:'viirs', label:'True color', layer:'VIIRS_NOAA20_CorrectedReflectance_TrueColor', lvl:9, ext:'jpg', day:1},
  {id:'aqua', label:'MODIS Aqua', layer:'MODIS_Aqua_CorrectedReflectance_TrueColor', lvl:9, ext:'jpg', day:1},
  {id:'night', label:'Night lights', layer:'VIIRS_Black_Marble', lvl:8, ext:'png', fixed:'2016-01-01'},
  {id:'sst', label:'Sea temperature', layer:'GHRSST_L4_MUR_Sea_Surface_Temperature', lvl:7, ext:'png', day:2}
];
function setBase(l, back = 0) {
  if (base) map.removeLayer(base);
  const date = l.fixed || utcDay(l.day + back);
  const url = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${l.layer}/default/${date}/GoogleMapsCompatible_Level${l.lvl}/{z}/{y}/{x}.${l.ext}`;
  base = L.tileLayer(url, {maxNativeZoom: l.lvl - 1, maxZoom: 9, attribution: `Imagery ${l.fixed ? '2016 composite' : Atlas.dlong(date + 'T00:00Z')}: <a href="https://earthdata.nasa.gov/gibs">NASA GIBS</a>`, bounds: [[-85.05,-180],[85.05,180]], noWrap: false}).addTo(map);
  base.bringToBack();
  /* if a day's imagery isn't published yet, step back a day (up to 3) */
  let bad = 0, good = 0;
  base.on('tileload', () => good++);
  base.on('tileerror', () => { if (++bad === 6 && !good && !l.fixed && back < 3) setBase(l, back + 1); });
  document.querySelectorAll('#layers button').forEach(b => { const on = b.dataset.id === l.id; b.setAttribute('aria-pressed', on); const x = LAYERS.find(q => q.id === b.dataset.id); b.textContent = x.label + (x.fixed ? '' : ' · ' + Atlas.dshort(utcDay(x.day + (on ? back : 0)) + 'T00:00Z')); });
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

/* ---------- EONET: read live, or from this site's stored copy when the service does not answer ---------- */
let evState = null;   /* {v: statistics, live: true|false, t: time downloaded, names} */
async function openEvents() {
  try { const j = await getJSON('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=60', 4, 'eonet'); if (!Array.isArray(j.events)) throw new Error('unexpected answer');
    const names = {}; j.events.forEach(e => (e.categories || []).forEach(c => { names[c.id] = c.title; }));
    return {v: Calc.events(j.events.map(e => { try { return Calc.digest(e); } catch { return null; } }).filter(Boolean), Date.now(), 60), live: true, t: got.eonet, names}; }
  catch (e) { const j = await Atlas.data('eonet'); return {v: Calc.events(Calc.unpack(j), Date.now(), 60), live: false, t: Date.parse(Atlas.entry('eonet')?.retrieved || j._updated), names: j.category_titles || {}}; }
}
async function loadEONET() {
  try {
    const x = evState = await openEvents(), ev = x.v.open, arr = x.v.openByCat, max = arr[0]?.[1] || 1, nm = k => nameOf(k, x.names[k]);
    $('#sEvents').textContent = fmt(ev.length);
    $('#eonetBars').innerHTML = arr.length ? arr.map(([k, n]) => `<div class="row"><span class="name"><span class="sw" style="display:inline-block;background:${colorOf(k)};margin-right:8px"></span>${esc(nm(k))}</span><span class="val">${fmt(n)}</span><div class="track"><i style="width:${(n / max * 100).toFixed(1)}%;background:${colorOf(k)}"></i></div></div>`).join('') : '<p class="mute">EONET lists no open events.</p>';
    const latest = [...ev].sort((a, b) => a.last < b.last ? 1 : -1), url = e => href(e.source_url || `https://eonet.gsfc.nasa.gov/api/v3/events/${e.id}`), cat = e => e.categories[0] || 'other';
    $('#eonetList').innerHTML = latest.slice(0, 8).map(e => `<li><span class="sw" style="background:${colorOf(cat(e))}"></span><a class="t" href="${url(e)}" target="_blank" rel="noopener">${esc(e.title)}</a><span class="d">${esc(shortDate(e.last))}</span></li>`).join('') || '<li class="mute">No recent updates.</li>';
    if (evLayer) {
      evLayer.clearLayers();
      ev.filter(e => e.lat != null).forEach(e => L.circleMarker([e.lat, e.lon], {radius: 5.5, color: '#000', weight: 1, fillColor: colorOf(cat(e)), fillOpacity: .95})
        .bindPopup(`<b>${esc(e.title)}</b><br>${esc(nm(cat(e)))} · last observed ${esc(shortDate(e.last))}<br><a href="${url(e)}" target="_blank" rel="noopener">Source</a>`).addTo(evLayer));
      $('#mapnote').innerHTML = arr.slice(0, 5).map(([k]) => `<span><i style="background:${colorOf(k)}"></i>${esc(nm(k))}</span>`).join('');
    }
    if (x.live) stamp('eonet', x.t); else document.querySelectorAll('[data-upd="eonet"]').forEach(el => { el.textContent = 'EONET not answering; stored copy from ' + Atlas.stampUTC(x.t); });
    return x.live;
  } catch (e) { evState = null; if (!$('#eonetBars .row')) { fail($('#eonetBars'), e); $('#eonetList').innerHTML = ''; } throw e; }
}

/* ---------- snapshot written by the repo's GitHub Action (same origin, no limits) ---------- */
let SNAP = null;
const snap = fetch('data/snapshot.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : null).then(j => SNAP = j).catch(() => null);

/* ---------- APOD ---------- */
async function loadAPOD() {
  try {
    let j;
    try { const r = await fetch('data/apod.json', {cache: 'no-cache'}); if (!r.ok) throw 0; j = await r.json(); if (!j.url) throw 0; }
    catch { j = await getJSON(`https://api.nasa.gov/planetary/apod?api_key=${KEY}&thumbs=true`, 60, 'apod' + ymd(new Date())); }
    const m = $('#apodMedia');
    if (j.media_type === 'image') m.innerHTML = `<a href="${href(j.page || j.hdurl || j.url)}" target="_blank" rel="noopener"><img src="${esc(j.url)}" alt="${esc(j.title)}"></a>`;
    else if (j.media_type === 'video' && /^https:\/\/([\w-]+\.)*(youtube|youtube-nocookie|vimeo)\.com\//.test(j.url)) m.innerHTML = `<iframe src="${esc(j.url)}" title="${esc(j.title)}" allowfullscreen loading="lazy"></iframe>`;
    else m.innerHTML = j.thumbnail_url ? `<a href="https://apod.nasa.gov/apod/astropix.html" target="_blank" rel="noopener"><img src="${esc(j.thumbnail_url)}" alt="${esc(j.title)}"></a>` : `<a class="btn" style="margin:20px" href="https://apod.nasa.gov/apod/astropix.html" target="_blank" rel="noopener">Open today's APOD</a>`;
    $('#apodTitle').textContent = j.title || '';
    $('#apodMeta').textContent = [j.date && new Date(j.date + 'T12:00').toLocaleDateString([], {dateStyle:'long'}), j.copyright && '© ' + j.copyright.trim()].filter(Boolean).join(' · ');
    $('#apodText').textContent = j.explanation || '';
    stamp('apod'); return true;
  } catch (e) { fail($('#apodMedia'), e); $('#apodMedia').style.aspectRatio = 'auto'; throw e; }
}
$('#apodMore').addEventListener('click', e => { const o = $('#apodText').classList.toggle('open'); e.target.textContent = o ? 'Show less' : 'Read full description'; });

/* ---------- EPIC ---------- */
let epicTimer, epicImgs = [], epicIdx = 0, epicOn = !reduced;
async function loadEPIC() {
  try {
    const j = await getJSON(['https://epic.gsfc.nasa.gov/api/natural', `https://api.nasa.gov/EPIC/api/natural?api_key=${KEY}`], 120, 'epic');
    if (!j.length) throw new Error('empty');
    if (epicImgs.length && epicImgs.at(-1).src.includes(j.at(-1).image)) return true;   /* same frames as before */
    epicImgs = j.map(x => {
      const [d, t] = x.date.split(' '), [Y,M,D] = d.split('-');
      return {src:`https://epic.gsfc.nasa.gov/archive/natural/${Y}/${M}/${D}/jpg/${x.image}.jpg`, d, t};
    });
    /* NASA sometimes publishes no new frames for days: say so instead of "today" */
    const newest = Date.parse(epicImgs.at(-1).d + 'T00:00Z'), late = Date.now() - newest > 3 * 864e5, sec = $('#epicBox').closest('section');
    sec.querySelector('.eyebrow').textContent = (late ? 'Latest available' : 'Live') + ' · DSCOVR EPIC camera'; sec.querySelector('h2').textContent = late ? `Earth on ${Atlas.dshort(newest)}.` : 'Earth, today.';
    const box = $('#epicBox');
    box.innerHTML = `<img id="epicImg" src="${esc(epicImgs[0].src)}" alt="Full disc of Earth photographed by NASA's EPIC camera">`;
    epicImgs.forEach(x => { const i = new Image(); i.src = x.src; });
    epicIdx = 0; showEpic(); startEpic();
    stamp('epic', got.epic); return true;
  } catch (e) { if (epicImgs.length) throw e; fail($('#epicBox'), e); $('#epicBox').style.borderRadius = '12px'; $('#epicBox').style.aspectRatio = 'auto'; throw e; }
}
function showEpic() {
  const x = epicImgs[epicIdx]; if (!x) return;
  const img = $('#epicImg'); if (img) img.src = x.src;
  $('#epicCap').textContent = `${new Date(x.d + 'T12:00').toLocaleDateString([], {month:'short', day:'numeric'})}, ${x.t.slice(0,5)} UTC · frame ${epicIdx+1} of ${epicImgs.length}`;
}
function startEpic() {
  clearInterval(epicTimer);
  if (epicOn && epicImgs.length > 1) epicTimer = setInterval(() => { if (document.hidden) return; epicIdx = (epicIdx + 1) % epicImgs.length; showEpic(); }, 1100);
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
  ['DONKI','Space weather event database: flares, CMEs, storms; feeds this page.','https://ccmc.gsfc.nasa.gov/tools/DONKI/',1],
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
  ['api.nasa.gov','One key for APOD, NeoWs, EPIC and more.','https://api.nasa.gov',1],
  ['TechPort','Every NASA technology project, with budgets and status.','https://techport.nasa.gov'],
  ['Technology Transfer','NASA patents available to license.','https://technology.nasa.gov'],
  ['NASA Software Catalog','1,000+ NASA software programs free to use.','https://software.nasa.gov'],
  ['NTRS','NASA Technical Reports Server: papers and reports since 1917.','https://ntrs.nasa.gov'],
  ['NASA on GitHub','NASA\'s open-source code.','https://github.com/nasa']]},
 {id:'media', name:'Images, video & visualisation', c:'#fc3d21', note:'Photos, film and science visualisations.', items:[
  ['NASA Image and Video Library','140,000+ images, video and audio, most free to use.','https://images.nasa.gov',1],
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
 ['EPIC','Full-disc Earth images from DSCOVR','None','Several a day','https://epic.gsfc.nasa.gov/about/api'],
 ['NeoWs','Near-Earth asteroid flybys by date','api.nasa.gov key','Daily','https://api.nasa.gov'],
 ['DONKI','Flares, CMEs, geomagnetic storms','None','As events are analysed','https://ccmc.gsfc.nasa.gov/tools/DONKI/'],
 ['CNEOS close approaches','Asteroid flybys with distance, speed and uncertainty','None','Continuous','https://ssd-api.jpl.nasa.gov/doc/cad.html'],
 ['CNEOS fireballs','Bright meteors recorded by US government sensors','None','Irregular','https://ssd-api.jpl.nasa.gov/doc/fireball.html'],
 ['GISTEMP','Monthly global temperature anomalies since 1880','None','Monthly','https://data.giss.nasa.gov/gistemp/'],
 ['NOAA SWPC','Kp index and GOES flare list (NOAA, not NASA)','None','Every 3 hours','https://www.swpc.noaa.gov/products/planetary-k-index'],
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

/* ---------- Six questions, answered from the validated data files ---------- */
const setQ = (id, a, unit, say, viz = '') => { const el = document.getElementById('q-' + id); if (!el) return;
  el.querySelector('.ans').innerHTML = `${esc(a)}${unit ? `<small>${esc(unit)}</small>` : ''}`;
  el.querySelector('.say').textContent = say; el.dataset.ok = a !== '—'; const v = el.querySelector('.viz'); v.className = 'viz' + (viz.startsWith('<i') ? ' stripes' : ''); v.innerHTML = viz; };
const tCol = v => { const st = [[-0.6,[8,48,107]],[-0.3,[66,146,198]],[0,[230,234,245]],[0.4,[251,146,114]],[0.8,[203,24,29]],[1.3,[103,0,13]]]; v = Math.max(-0.6, Math.min(1.3, v));
  for (let i = 1; i < st.length; i++) if (v <= st[i][0]) { const [a, ca] = st[i-1], [b, cb] = st[i], t = (v - a) / (b - a); return `rgb(${ca.map((x, j) => Math.round(x + (cb[j] - x) * t)).join(',')})`; } };
const bars = (vals, col) => { const m = Math.max(...vals, 1), w = 100 / vals.length;
  return `<svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">${vals.map((v, i) => `<rect x="${(i * w + w * .15).toFixed(2)}" y="${(40 - v / m * 38).toFixed(2)}" width="${(w * .7).toFixed(2)}" height="${(v / m * 38).toFixed(2)}" rx=".6" fill="${col}" opacity="${(.45 + .55 * i / vals.length).toFixed(2)}"/>`).join('')}</svg>`; };
/* a word in the small heading, only when a source is not up to date */
const flag = (id, name) => { const el = document.querySelector(`#q-${id} .eyebrow`), h = Atlas.health(name, Date.now()), ok = h.state === 'CURRENT' || h.state === 'LIVE'; let f = el.querySelector('em'); if (ok) return f?.remove(); if (!f) { f = document.createElement('em'); f.style.cssText = 'font-style:normal;color:#ffb347'; el.append(f); } f.textContent = ` · ${h.state.toLowerCase()}`; f.title = h.why; };
async function loadQuestions() {
  const now = Date.now(), S = Atlas.sgn;
  const jobs = {
    temp: ['gistemp', g => { const t = Calc.temperature(g), l = t.last, n = t.top.length;
      return [S(l.value), '°C', `${t.change > 0 ? 'Yes. ' : ''}${l.year} was ${Math.abs(l.value).toFixed(2)} °C ${l.value >= 0 ? 'above' : 'below'} the 1951–1980 average, and the ten warmest years on record${n > 10 ? ` (${n} with a tie)` : ''} have all come since ${t.oldestTop}.`, g.annual.map(([y, v]) => `<i style="background:${tCol(v)}" title="${y}"></i>`).join('')]; }],
    ast: ['closeapproach', j => { const a = Calc.asteroids(j, now), c = a.closestNext; $('#sNeo').textContent = fmt(a.next.length);
      const t0 = now - 30 * 864e5, t1 = now + 60 * 864e5, X = t => ((t - t0) / (t1 - t0) * 300).toFixed(1);
      const dots = `<svg viewBox="0 0 300 40" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><line x1="${X(now)}" x2="${X(now)}" y1="0" y2="40" stroke="#fc3d21" stroke-width="1" stroke-dasharray="3 3"/>${a.all.map(r => `<circle cx="${X(r.t)}" cy="${(3 + r.dist / 20 * 34).toFixed(2)}" r="1.6" fill="${r.t > now ? '#ffffff' : 'rgba(255,255,255,.32)'}"/>`).join('')}</svg>`;
      return [fmt(a.next.length), 'flybys', c ? `Known passes within ${Atlas.fmt(j.max_ld, 1)} Moon distances over the next 60 days, ${a.insideNext || 'none'} of them closer than the Moon. The closest, ${c.label}, passes on ${Atlas.dshort(c.t)} at ${c.dist.toFixed(1)} times the Moon's distance. More are usually found shortly before they arrive.` : 'No close passes are known for the next 60 days. More are usually found shortly before they arrive.', dots]; }],
    fire: ['fireballs', j => { const f = Calc.fireballs(j, now), n = f.last365.length;
      return [fmt(n), 'in 12 months', n ? `US government sensors reported about one every ${Math.round(365 / n)} days. The list is not complete, and reports can arrive weeks late.` : 'No reports in the past 12 months; reports can arrive weeks late.', bars(f.perYear.slice(-20).map(r => r[1]), '#ffffff')]; }],
    exo: ['exoplanets', j => { const x = Calc.exoplanets(j, now), y = j.rows.map(r => r[x.ix.disc_year]);
      return [fmt(x.count), 'planets', `Confirmed so far. ${fmt(x.rocky)}${x.measuredRadius ? ' with a measured radius' : ''} are no more than 1.6 times as wide as Earth, small enough that many may be rocky. Similar size does not make a planet Earth-like or habitable.`, bars(Array.from({length: 25}, (_, i) => y.filter(v => v === x.year - 24 + i).length), '#ffffff')]; }],
    sun: ['donki', j => { const w = Calc.spaceWeather(j, null, now, 90); if (!w.cme) return ['—', '', 'No space-weather data is available right now. This is a gap in the data, not a quiet Sun.'];
      const wk = Array.from({length: 13}, (_, i) => w.cme.filter(r => { const d = (now - r.ms) / 6048e5; return d >= 12 - i && d < 13 - i; }).length), k = w.strongestStorm;
      return [fmt(w.cme.length), 'eruptions', `Coronal mass ejections logged in the last 90 days${w.fastest ? `; the fastest was measured at ${fmt(Math.round(w.fastest.speed))} km/s` : ''}.${k ? ` The strongest storm at Earth reached Kp ${k.kp.toFixed(2)} on a scale of 0 to 9.` : w.gst ? ' No geomagnetic storm was logged at Earth.' : ''}`, bars(wk, '#ffffff')]; }]
  };
  const done = await Promise.all(Object.entries(jobs).map(async ([k, [file, f]]) => { try { setQ(k, ...f(await Atlas.data(file))); flag(k, file); return true; } catch (e) { console.warn('q', k, e.message); if (document.getElementById('q-' + k)?.dataset.ok !== 'true') setQ(k, '—', '', 'This answer could not be loaded right now. It is tried again automatically.'); return false; } }));
  return done.every(Boolean);
}
function eventAnswer() {
  if (!evState) { if (document.getElementById('q-ev').dataset.ok !== 'true') setQ('ev', '—', '', 'The event feed could not be loaded right now. It is tried again automatically.'); return; }
  const {v, live, t, names} = evState, n = v.open.length, top = v.openByCat.slice(0, 3).map(([k, c]) => `${fmt(c)} ${nameOf(k, names[k]).toLowerCase()}`), cols = ['#ff7a45', '#9fe7ff', '#ff3d6e', '#7aa7ff', '#ffd166']; let x = 0;
  const stack = `<svg viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true" style="height:14px;border-radius:7px">${v.openByCat.map(([, c], i) => { const w = c / (n || 1) * 100, r = `<rect x="${x.toFixed(2)}" y="0" width="${w.toFixed(2)}" height="12" fill="${cols[i % 5]}"/>`; x += w; return r; }).join('')}</svg>`;
  setQ('ev', fmt(n), 'open events', `Observed in the last 60 days and not yet marked closed${top.length ? `, including ${top.join(', ')}` : ''}. ${live ? '' : `EONET is not answering, so this is the stored copy from ${Atlas.stampUTC(t)}. `}EONET is a curated list, not every event on Earth.`, stack);
}

/* ---------- boot + live refresh ---------- */
const has = id => !!document.getElementById(id);
const keyed = () => [loadAPOD(), loadEPIC(), has('neoRows') ? loadNEO() : 0];
function refreshKeyed() { return Promise.allSettled(keyed()); }
const events = () => loadEONET().finally(eventAnswer);
/* the pill counts the feeds that really answered */
function pill(results) { const ok = results.filter(r => r.status === 'fulfilled' && r.value !== false).length, n = results.length; $('#liveTxt').textContent = `${ok === n ? 'All' : ok + ' of'} ${n} feeds answered · checked ${clock(new Date())}`; $('#liveTxt').previousElementSibling.style.background = ok === n ? '' : ok ? '#ffb347' : '#fc3d21'; }
let lastKeyed = Date.now(), slow = [];
const quick = async () => { try { await Atlas.loadManifest(); } catch (e) { console.warn('manifest', e.message); } return Promise.allSettled([loadQuestions(), events()]); };
async function tick() { if (Date.now() - lastKeyed > 30 * 6e4) { lastKeyed = Date.now(); slow = await refreshKeyed(); slow = slow.filter((_, i) => i < 2); } pill([...await quick(), ...slow]); }
initMap();
renderCatalog();
(async () => { const [a, b] = await Promise.all([quick(), Promise.allSettled(keyed().slice(0, 2))]); slow = b; pill([...a, ...b]); })();
loadPlanets(); loadTopics(); searchCMR();
/* the image library is far down the page: fetch it when it comes near */
new IntersectionObserver((e, o) => { if (e[0].isIntersecting) { o.disconnect(); if (!$('#gallery').childElementCount) loadImages(IMGQ[0]); } }, {rootMargin: '1200px'}).observe($('#images'));
Atlas.schedule(tick, 5);

}
