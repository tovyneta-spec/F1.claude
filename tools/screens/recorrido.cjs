// Capturas con cámara libre. Uso: node tools/screens/recorrido.cjs URL OUTDIR 'nombre|s|d|altura|mirarAdelante|mirarD|fov' ...
// La cámara se pone en (s, d, altura sobre el suelo) y mira al punto s+mirarAdelante, lado mirarD.
const { chromium } = require('playwright');
const [url, out, ...shots] = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'commit', timeout: 120000 });
  await page.waitForFunction(() => window.__v10, null, { timeout: 400000 });
  console.log('carga', ((Date.now() - t0) / 1000).toFixed(1), 's');
  await page.waitForTimeout(1500);
  for (const spec of shots) {
    const [name, s, d, h, ahead, ld, fov] = spec.split('|');
    await page.evaluate(([s, d, h, ahead, ld, fov]) => {
      const v = window.__v10, t = v.track;
      const p = t.pointAt(+s, +d), q = t.pointAt(+s + +ahead, +ld);
      v.freeCam.pos = [p.pos.x, p.pos.y + +h, p.pos.z];
      v.freeCam.target = [q.pos.x, q.pos.y + 1, q.pos.z];
      v.freeCam.fov = +(fov || 60);
    }, [s, d, h, ahead, ld, fov]);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${out}/${name}.jpg`, quality: 85, type: 'jpeg' });
    const inf = await page.evaluate(() => { const v = window.__v10, r = v.env.renderer; r.info.autoReset = false; r.info.reset(); v.env.render(v.rig.camera); const o = [r.info.render.calls, r.info.render.triangles]; r.info.autoReset = true; return o; });
    console.log('captura', name, 'draw calls', inf[0], 'triángulos', inf[1]);
  }
  console.log('errores:', errors.join(' | ') || 'ninguno');
  await browser.close();
})();
