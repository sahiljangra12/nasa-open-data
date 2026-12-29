import {createRequire} from 'node:module'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const req = createRequire(process.env.NODE_MODULES_FROM ? process.env.NODE_MODULES_FROM + '/x.js' : import.meta.url);
export const {chromium} = req('playwright'); export const need = req;
const MIME = {html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',jpg:'image/jpeg',mp4:'video/mp4',png:'image/png',svg:'image/svg+xml',md:'text/plain',cff:'text/plain'};
export const NOW = Date.parse('2026-12-29T10:00:00Z');
export function serve(dir) { return new Promise(r => { const s = http.createServer((q, a) => { let p = path.join(dir, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (p.endsWith('/')) p += 'index.html'; fs.readFile(p, (e, b) => { if (e) { a.writeHead(404); return a.end(); } a.writeHead(200, {'content-type': MIME[p.split('.').pop()] || 'application/octet-stream'}); a.end(b); }); }).listen(0, () => r({url: `http://localhost:${s.address().port}/`, close: () => s.close()})); }); }
const PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==', 'base64');
/* outside services are mocked; `down` makes them fail */
export async function mock(ctx, dir, {down = [], calls = []} = {}) {
  const lf = path.dirname(need.resolve('leaflet/package.json')) + '/dist/', J = o => ({status: 200, contentType: 'application/json', headers: {'access-control-allow-origin': '*', 'access-control-expose-headers': 'CMR-Hits', 'cmr-hits': '61234'}, body: typeof o === 'string' ? o : JSON.stringify(o)});
  await ctx.route(u => !u.href.startsWith('http://localhost'), async r => { const u = r.request().url(); calls.push(u);
    if (down.some(d => u.includes(d))) return r.fulfill({status: 503, body: 'down', headers: {'access-control-allow-origin': '*'}});
    if (u.includes('leaflet.min.css')) return r.fulfill({contentType: 'text/css', body: fs.readFileSync(lf + 'leaflet.css')});
    if (u.includes('leaflet.min.js')) return r.fulfill({contentType: 'text/javascript', body: fs.readFileSync(lf + 'leaflet.js')});
    if (u.includes('eonet.gsfc')) { const j = JSON.parse(fs.readFileSync(dir + '/eonet-live.json')), q = new URL(u).searchParams, cut = NOW - (+q.get('days') || 9999) * 864e5; return r.fulfill(J({events: j.events.filter(e => (q.get('status') !== 'open' || !e.closed) && e.geometry.some(g => Date.parse(g.date) > cut))})); }
    if (u.includes('k-index-forecast')) return r.fulfill(J(fs.readFileSync(dir + '/kp-live.json', 'utf8')));
    if (u.includes('epic.gsfc') && u.includes('/api/')) return r.fulfill(J([1, 2].map(i => ({image: 'epic_' + i, date: `2026-12-28 0${i}:00:00`}))));
    if (u.includes('cmr.earthdata')) return r.fulfill(J({feed: {facets: {children: [{title: 'Keywords', children: [{title: 'Oceans', count: 900, links: {apply: 'https://cmr.earthdata.nasa.gov/search/collections.json?science=oceans'}}]}]}, entry: Array.from({length: 12}, (_, i) => ({id: 'C' + i + (new URL(u).searchParams.get('page_num') || ''), title: 'Dataset ' + i, short_name: 'D' + i, summary: 'Text', time_start: '2000-01-01', online_access_flag: true}))}}));
    if (u.includes('images-api')) return r.fulfill(J({collection: {metadata: {total_hits: 100}, items: Array.from({length: 6}, (_, i) => ({data: [{nasa_id: 'n' + i, title: 'Image ' + i}], links: [{href: 'https://images-assets.nasa.gov/' + i + '.png'}]}))}}));
    if (/\.(png|jpe?g)|dynamicimage/.test(u)) return r.fulfill({contentType: 'image/png', body: PX});
    return r.fulfill({status: 200, contentType: u.includes('.css') || u.includes('fonts.g') ? 'text/css' : 'text/javascript', body: ''}); }); }
export const launch = () => chromium.launch({executablePath: process.env.CHROMIUM || undefined, args: ['--no-sandbox']});
