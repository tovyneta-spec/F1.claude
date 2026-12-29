// Sonido con un rival, sobre la web compilada: Ana, parada en la parrilla, oye salir a Bea. Uso: node tools/e2e/sonido.cjs
const { chromium } = require('playwright'); const { spawn } = require('node:child_process');
(async () => {
  const PORT = '8791', srv = spawn('npx', ['tsx', 'apps/server/src/index.ts'], { env: { ...process.env, PORT }, detached: true, stdio: 'ignore' });
  process.on('exit', () => { try { process.kill(-srv.pid); } catch {} });
  await new Promise((r) => setTimeout(r, 3000));
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errs = [];
  const open = async (n, q) => { const p = await (await b.newContext({ viewport: { width: 480, height: 270 } })).newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); await p.goto(`http://localhost:${PORT}/?calidad=baja&nombre=${n}${q}#/sala/SONID`); await p.waitForFunction(() => window.__v10?.net?.me, null, { timeout: 60000 }); return p; };
  const ana = await open('Ana', ''); await ana.mouse.click(200, 100); await ana.waitForFunction(() => window.__v10.audio.ctx);
  const bea = await open('Bea', '&auto=1');
  await bea.click('.lobby .main');
  await ana.waitForFunction(() => !document.querySelector('.lobby .main').disabled);
  await ana.click('.lobby .main');
  await ana.waitForFunction(() => window.__v10.net.state.start && window.__v10.net.clock.now() > window.__v10.net.state.start.offAt, null, { timeout: 40000 });
  for (let i = 0; i < 8; i++) { await ana.waitForTimeout(1500); console.log(JSON.stringify(await ana.evaluate(() => ({ ...window.__v10.audio.levels(), puntos: [...window.__v10.remotes.remotes.values()].map((r) => ({ valido: r.valid, rpm: Math.round(r.sample.rpm) })) })))); }
  console.log('errores:', errs.join(' | ') || 'ninguno');
  await b.close(); process.exit(0);
})();
