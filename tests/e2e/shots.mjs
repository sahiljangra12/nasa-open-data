/* node shots.mjs <site> <outdir>: full-page screenshots with a fixed clock and mocked services */
import {serve, mock, launch, NOW} from './lib.mjs'; import fs from 'node:fs';
const [,, dir, out] = process.argv; fs.mkdirSync(out, {recursive: true}); const s = await serve(dir), b = await launch(), res = {};
const sizes = (process.env.SIZES || '320x640,375x812,390x844,430x932,844x390,768x1024,1024x768,1280x800,1440x900,1920x1080').split(',').map(x => x.split('x').map(Number));
for (const pg of ['index.html', 'dashboards.html']) for (const [w, h] of sizes) {
  const c = await b.newContext({viewport: {width: w, height: h}, reducedMotion: 'reduce', timezoneId: 'America/New_York', locale: 'en-US'}); await mock(c, dir); const p = await c.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message)); await p.clock.setFixedTime(NOW); await p.goto(s.url + pg); await p.waitForTimeout(1500);
  await p.evaluate(async () => { document.documentElement.style.scrollBehavior = 'auto'; for (let y = 0; y < document.body.scrollHeight; y += innerHeight) { scrollTo(0, y); await new Promise(r => setTimeout(r, 40)); } scrollTo(0, 0); });
  await p.waitForTimeout(500);
  res[`${pg} ${w}`] = await p.evaluate(() => ({overflow: document.documentElement.scrollWidth - innerWidth, height: document.body.scrollHeight})); if (errs.length) res[`${pg} ${w}`].errors = errs;
  await p.screenshot({path: `${out}/${pg.split('.')[0]}-${w}x${h}.png`, fullPage: true}); await c.close(); }
console.log(JSON.stringify(res, null, 0).replaceAll('},', '},\n')); await b.close(); s.close();
