/* Shared by the home page and the dashboards: loading data, honest status, exports. */
(function () {
'use strict';
const STATE_CLASS = {LIVE: 'ok', CURRENT: 'ok', DELAYED: 'old', 'PARTIALLY AVAILABLE': 'old', CACHED: 'old', STALE: 'old', UNAVAILABLE: 'bad'};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
/* only web links from the data are ever put in an href */
const href = u => /^https?:\/\//i.test(String(u ?? '')) ? esc(u) : '#';
const fmt = (n, d = 0) => Number(n).toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
const sgn = (n, d = 2) => { const s = fmt(Math.abs(n), d); return (Number(s) === 0 ? '' : n > 0 ? '+' : '−') + s; };
const utc = (t, o) => new Date(t).toLocaleDateString('en-US', {timeZone: 'UTC', ...o});
const dshort = t => utc(t, {month: 'short', day: 'numeric'}), dlong = t => utc(t, {year: 'numeric', month: 'short', day: 'numeric'});
const stampUTC = t => { if (!t) return 'not recorded'; if (/^\d{4}$/.test(t)) return t; if (/^\d{4}-\d{2}$/.test(t)) return utc(t + '-01T00:00Z', {month: 'long', year: 'numeric'}); const d = new Date(t); if (isNaN(d)) return String(t); const s = d.toISOString(); return `${dlong(d)}${/^\d{4}-\d{2}-\d{2}$/.test(t) ? '' : ', ' + s.slice(11, 16) + ' UTC'}`; };
const ago = (t, now = Date.now()) => { const m = Math.max(0, Math.round((now - (typeof t === 'number' ? t : Date.parse(t))) / 6e4)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const plural = (n, one, many = one + 's') => `${fmt(n)} ${n === 1 ? one : many}`;

/* ---------- loading ---------- */
const flying = new Map();
function getJSON(url, {timeout = 20000, cache = 'no-cache'} = {}) {   /* identical requests in flight are shared */
  if (flying.has(url)) return flying.get(url);
  const c = new AbortController(), k = setTimeout(() => c.abort(), timeout);
  const p = fetch(url, {cache, signal: c.signal}).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).finally(() => { clearTimeout(k); flying.delete(url); });
  flying.set(url, p); return p;
}
let manifest = null; const files = {};
const entry = n => manifest?.datasets?.[n] || null;
async function loadManifest() { const m = await getJSON('data/manifest.json'); if (!m?.datasets) throw new Error('bad manifest'); return manifest = m; }
/* a file is downloaded again only when its checksum changed */
async function data(name) {
  const sha = entry(name)?.sha256 || 'none', have = files[name];
  if (have && have.sha === sha) return have.json;
  const json = await getJSON(`data/${name}.json`);
  if (!json || typeof json !== 'object') throw new Error('bad file');
  files[name] = {sha, json}; return json;
}
/* before the first manifest exists, fall back to the stamp inside the file */
const health = (name, now, live) => Calc.health(entry(name) || (files[name]?.json?._updated ? {retrieved: files[name].json._updated, checked: files[name].json._updated, ok: true, expect: {check: 24, stale: 1080}} : null), now, live);

/* one refresh at a time; nothing while the tab is hidden; a check as soon as it is shown again */
function schedule(job, minutes = 5) {
  let busy = false, last = Date.now();
  const go = async () => { if (busy || document.hidden) return; busy = true; try { await job(); } catch (e) { console.warn('refresh', e.message); } finally { last = Date.now(); busy = false; } };
  setInterval(() => { if (Date.now() - last >= minutes * 6e4 - 1000) go(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 12e4) go(); });
  return go;
}

/* ---------- live additions (both services allow direct browser use) ---------- */
async function liveEvents(days) { const j = await getJSON(`https://eonet.gsfc.nasa.gov/api/v3/events?status=all&days=${days}`, {timeout: 25000, cache: 'default'}); if (!Array.isArray(j.events)) throw new Error('unexpected answer'); return j.events.map(e => { try { return Calc.digest(e); } catch { return null; } }).filter(Boolean); }
async function liveKp() {
  const j = await getJSON('https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json', {cache: 'default'}), kp = [], kp_forecast = [];
  j.forEach(r => { const t = r.time_tag && r.time_tag.slice(0, 16) + 'Z', v = r.kp == null ? NaN : +r.kp; if (!t || isNaN(Date.parse(t)) || !(v >= 0 && v <= 9)) return; if (r.observed === 'observed') kp.push([t, v]); else if (r.observed === 'estimated' || r.observed === 'predicted') kp_forecast.push([t, v, r.observed]); });
  if (!kp.length) throw new Error('no observations'); return {kp, kp_forecast};
}

/* ---------- exports ---------- */
function save(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 3e4); }
/* quotes where needed; text that a spreadsheet would run as a formula is neutralised */
const cell = v => { if (v == null) return ''; if (Array.isArray(v)) v = v.join('; '); if (typeof v === 'number' || typeof v === 'boolean') return String(v); v = String(v); if (/^[=+@\t\r]|^-(?!\d)/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
const csv = (cols, rows, meta) => '\ufeff' + Object.entries(meta).map(([k, v]) => `# ${k}: ${String(v).replace(/[\r\n]+/g, ' ')}`).join('\r\n') + '\r\n' + [cols, ...rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';

/* the chart, redrawn at `scale` times its screen size on the page's panel colour, with title and source */
function redraw(chart, ctx, w, h, title, source) {
  const pad = 20, top = 62;
  ctx.fillStyle = '#111113'; ctx.fillRect(0, 0, w + 2 * pad, h + top + 40);
  ctx.fillStyle = '#f5f5f7'; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.font = '600 17px "Inter Tight", Inter, Arial, sans-serif'; ctx.fillText(title, pad, 34);
  ctx.fillStyle = '#a1a1a6'; ctx.font = '11px Inter, Arial, sans-serif'; { const cut = ctx.measureText(source).width > w ? source.indexOf('Chart: ') : -1; if (cut > 0) { ctx.fillText(source.slice(0, cut), pad, h + top + 14); ctx.fillText(source.slice(cut), pad, h + top + 29); } else ctx.fillText(source, pad, h + top + 24); }
  ctx.save(); ctx.translate(pad, top - 8);
  const swap = [...[chart, ...Object.values(chart.scales), chart.legend, chart.titleBlock, chart.tooltip].filter(o => o && 'ctx' in o).map(o => [o, 'ctx']), ...chart.getSortedVisibleDatasetMetas().map(m => [m.controller, '_ctx'])].map(([o, k]) => [o, k, o[k]]);
  try { swap.forEach(([o, k]) => { o[k] = ctx; }); chart.stop(); chart.draw(); } finally { swap.forEach(([o, k, c]) => { o[k] = c; }); ctx.restore(); }
}
async function png(chart, name, title, source, scale = 3) {
  await document.fonts?.ready; const c = document.createElement('canvas'); c.width = (chart.width + 40) * scale; c.height = (chart.height + 102) * scale;
  const g = c.getContext('2d'); g.scale(scale, scale); const clear = g.clearRect; g.clearRect = () => {};   /* keep the panel colour */
  try { redraw(chart, g, chart.width, chart.height, title, source); } finally { g.clearRect = clear; chart.draw(); }
  const b = await new Promise(r => c.toBlob(r, 'image/png')); save(name, b); return b;
}
/* The part of the canvas API that Chart.js uses, written out as SVG. */
function svgContext(real) {
  const n = v => +(+v).toFixed(2), x = esc, out = [], defs = []; let id = 0;
  let s = {m: [1, 0, 0, 1, 0, 0], clip: '', fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', globalAlpha: 1, font: '12px sans-serif', textAlign: 'start', textBaseline: 'alphabetic', dash: [], lineDashOffset: 0}; const stack = []; let d = [], cur = null;
  const P = (a, b) => { const m = s.m; return [m[0] * a + m[2] * b + m[4], m[1] * a + m[3] * b + m[5]]; }, add = (c, ...p) => { const q = p.map(([a, b]) => P(a, b).map(n).join(' ')); d.push(c + q.join(' ')); cur = p.at(-1); };
  const mul = b => { const a = s.m; s.m = [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]; };
  const k = () => Math.sqrt(Math.abs(s.m[0] * s.m[3] - s.m[1] * s.m[2])), common = () => (s.globalAlpha < 1 ? ` opacity="${n(s.globalAlpha)}"` : '') + (s.clip ? ` clip-path="url(#${s.clip})"` : ''), col = c => typeof c === 'string' ? x(c) : '#888';
  const f = {canvas: real.canvas, save() { stack.push({...s, m: [...s.m], dash: [...s.dash]}); }, restore() { if (stack.length) s = stack.pop(); }, translate(a, b) { mul([1, 0, 0, 1, a, b]); }, scale(a, b) { mul([a, 0, 0, b, 0, 0]); }, rotate(a) { mul([Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]); },
    transform(...m) { mul(m); }, setTransform() {}, resetTransform() {}, clearRect() {}, beginPath() { d = []; cur = null; }, closePath() { d.push('Z'); }, moveTo(a, b) { add('M', [a, b]); }, lineTo(a, b) { add(cur ? 'L' : 'M', [a, b]); }, bezierCurveTo(a, b, c, e, g, h) { add('C', [a, b], [c, e], [g, h]); }, quadraticCurveTo(a, b, c, e) { add('Q', [a, b], [c, e]); },
    rect(a, b, w, h) { add('M', [a, b]); add('L', [a + w, b]); add('L', [a + w, b + h]); add('L', [a, b + h]); d.push('Z'); },
    arc(cx, cy, r, a, b, ccw) { if (r <= 0) return this.lineTo(cx, cy); let sw = ccw ? a - b : b - a; const full = Math.abs(sw) >= 2 * Math.PI - 1e-6; sw = full ? 2 * Math.PI : ((sw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); const N = Math.max(1, Math.ceil(sw / (Math.PI / 2))), st = (ccw ? -1 : 1) * sw / N, at = t => [cx + r * Math.cos(t), cy + r * Math.sin(t)], q = 4 / 3 * Math.tan(st / 4) * r; this.lineTo(...at(a));
      for (let i = 0; i < N; i++) { const t = a + i * st, u = t + st, p = at(t), z = at(u); add('C', [p[0] - q * Math.sin(t), p[1] + q * Math.cos(t)], [z[0] + q * Math.sin(u), z[1] - q * Math.cos(u)], z); } },
    ellipse(cx, cy, r, r2, rot, a, b, c) { this.arc(cx, cy, r, a, b, c); }, arcTo(a, b) { this.lineTo(a, b); }, roundRect(a, b, w, h) { this.rect(a, b, w, h); },
    fill(r) { if (d.length) out.push(`<path d="${d.join('')}" fill="${col(s.fillStyle)}"${r === 'evenodd' ? ' fill-rule="evenodd"' : ''}${common()}/>`); }, stroke(p) { if (p?.ops) { d = []; cur = null; p.ops.forEach(([m, a]) => f[m](...a)); } if (d.length && s.lineWidth > 0) out.push(`<path d="${d.join('')}" fill="none" stroke="${col(s.strokeStyle)}" stroke-width="${n(s.lineWidth * k())}" stroke-linecap="${s.lineCap}" stroke-linejoin="${s.lineJoin}"${s.dash.length ? ` stroke-dasharray="${s.dash.map(n).join(' ')}"` : ''}${common()}/>`); },
    clip() { const i = 'c' + (++id); defs.push(`<clipPath id="${i}"><path d="${d.join('')}"/></clipPath>`); s.clip = i; }, fillRect(a, b, w, h) { const o = d; d = []; cur = null; this.rect(a, b, w, h); this.fill(); d = o; }, strokeRect(a, b, w, h) { const o = d; d = []; cur = null; this.rect(a, b, w, h); this.stroke(); d = o; },
    fillText(t, a, b) { const m = /^(?:(\w+)\s+)??(?:(bold|\d{3})\s+)?([\d.]+)px(?:\/\S+)?\s+(.+)$/.exec(s.font) || [], z = +(m[3] || 12), dy = {top: .8, hanging: .8, middle: .35, bottom: -.2}[s.textBaseline] || 0; out.push(`<g${common()}><text transform="matrix(${s.m.map(n).join(' ')})" x="${n(a)}" y="${n(b + dy * z)}" fill="${col(s.fillStyle)}" font-family="${x((m[4] || 'sans-serif').replace(/"/g, "'"))}" font-size="${z}"${m[2] ? ` font-weight="${m[2]}"` : ''} text-anchor="${{center: 'middle', right: 'end', end: 'end'}[s.textAlign] || 'start'}">${x(t)}</text></g>`); }, strokeText() {},
    measureText(t) { real.save(); real.font = s.font; const r = real.measureText(t); real.restore(); return r; }, setLineDash(a) { s.dash = a || []; }, getLineDash() { return s.dash; }, drawImage() {}, isPointInPath() { return false; }, createLinearGradient() { return {addColorStop() {}}; },
    svg: (w, h, t) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(w)} ${n(h)}" width="${n(w)}" height="${n(h)}" role="img"><title>${x(t)}</title><defs>${defs.join('')}</defs>${out.join('')}</svg>`};
  for (const p of ['fillStyle', 'strokeStyle', 'lineWidth', 'lineCap', 'lineJoin', 'globalAlpha', 'font', 'textAlign', 'textBaseline', 'lineDashOffset']) Object.defineProperty(f, p, {get: () => s[p], set: v => { s[p] = v; }});
  return f;
}
/* Chart.js caches lines as Path2D objects, which cannot be read back; record the calls instead */
class PathLog { constructor() { this.ops = []; } } for (const m of ['moveTo', 'lineTo', 'bezierCurveTo', 'quadraticCurveTo', 'arc', 'rect', 'closePath']) PathLog.prototype[m] = function (...a) { this.ops.push([m, a]); };
function svg(chart, name, title, source) { const c = svgContext(chart.ctx), real = window.Path2D, forget = () => chart.getSortedVisibleDatasetMetas().forEach(m => { if (m.dataset) m.dataset._path = undefined; });
  forget(); window.Path2D = PathLog; try { redraw(chart, c, chart.width, chart.height, title, source); } finally { window.Path2D = real; forget(); chart.draw(); }
  const t = c.svg(chart.width + 40, chart.height + 102, title); save(name, new Blob([t], {type: 'image/svg+xml'})); return t; }
async function copy(text) { try { await navigator.clipboard.writeText(text); return true; } catch { const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} t.remove(); return ok; } }

window.Atlas = {STATE_CLASS, esc, href, fmt, sgn, utc, dshort, dlong, stampUTC, ago, plural, getJSON, loadManifest, entry, data, health, schedule, liveEvents, liveKp, save, csv, cell, png, svg, copy, get manifest() { return manifest; }};
})();
