// Capturas en puntos de la vuelta con el piloto automático (?auto=1&fast=1).
const { chromium } = require('playwright');
const url = process.argv[2] || 'http://localhost:5173/';
const out = process.argv[3] || '.';
const points = [
  [1880, 'a-frenada-horquilla', 'chase'],
  [2025, 'b-horquilla', 'chase'],
  [3790, 'c-chicane', 'chase'],
  [4180, 'd-peraltada', 'onboard'],
  [4560, 'e-curva-media-cockpit', 'cockpit'],
];
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + '?auto=1&fast=1');
  await page.waitForTimeout(3000);
  for (const [s, name, cam] of points) {
    await page.evaluate((cam) => { const r = window.__v10.rig; let g = 0; while (r.mode !== cam && g++ < 5) r.next(); }, cam);
    for (let i = 0; i < 900; i++) {
      const cur = await page.evaluate(() => { const v = window.__v10; const p = { i: 0, s: 0, d: 0, dist: 0 }; v.track.project(v.car.pos.x, v.car.pos.z, p); return p.s; });
      if (cur >= s && cur < s + 60) break;
      await page.waitForTimeout(150);
    }
    const st = await page.evaluate(() => { const c = window.__v10.car; return `${(c.telemetry.speed * 3.6).toFixed(0)} km/h, marcha ${c.gear}, gLat ${c.telemetry.gLat.toFixed(2)}`; });
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log('shot', name, st);
  }
  const t = await page.evaluate(() => { const t = window.__v10.timer; return { lap: t.lap, last: t.last }; });
  console.log('timer', JSON.stringify(t), 'errores', errors.join(' | ') || 'ninguno');
  await browser.close();
})();
