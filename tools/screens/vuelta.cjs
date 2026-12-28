// Vuelta completa en el navegador con piloto automático y captura en cada curva marcada.
// Uso: node tools/screens/vuelta.cjs "http://localhost:5173/?auto=1&calidad=media" CARPETA
const { chromium } = require('playwright');
(async () => {
  const [url, out] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(url, { waitUntil: 'commit' });
  await p.waitForFunction(() => window.__v10, null, { timeout: 200000 });
  const pts = [[560,'T1'],[985,'T3'],[1400,'T5'],[1860,'T7'],[2400,'T9'],[2780,'T11'],[3260,'T13'],[3560,'T14'],[4200,'T17'],[4500,'T18']];
  let k = 0, t0 = Date.now(), maxOff = 0;
  while (Date.now() - t0 < 1500000) {
    const s = await p.evaluate(() => { const v = window.__v10, q = {i:0,s:0,d:0,dist:0}; v.track.project(v.car.pos.x, v.car.pos.z, q); return { s: q.s, off: q.dist - v.track.width(q.i, q.d), laps: v.timer.laps.slice(), lap0: !isNaN(v.timer.lapStart), v: v.car.telemetry.speed * 3.6 }; });
    maxOff = Math.max(maxOff, s.off);
    if (s.lap0 && k < pts.length && s.s >= pts[k][0] && s.s < pts[k][0] + 300) { await p.screenshot({ path: `${out}/v-${pts[k][1]}.jpg`, type: 'jpeg', quality: 88 }); console.log(pts[k][1], s.s.toFixed(0), s.v.toFixed(0) + ' km/h'); k++; }
    if (s.laps.length) { console.log('VUELTA', JSON.stringify(s.laps[0]), 'máx fuera del borde', maxOff.toFixed(2), 'm'); break; }
    await p.waitForTimeout(150);
  }
  console.log('errores:', errs.join('|') || 'ninguno');
  await b.close();
})();
