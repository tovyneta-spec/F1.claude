// Capturas del pelotón (un jugador y 9 bots). Uso: node tools/screens/fase8.cjs <salida> [calidad]
const { chromium } = require('playwright'); const { spawn } = require('node:child_process');
const out = process.argv[2], q = process.argv[3] || 'media', PORT = '8796';
(async () => {
  const srv = spawn('npx', ['tsx', 'apps/server/src/index.ts'], { env: { ...process.env, PORT }, stdio: 'ignore', detached: true });
  process.on('exit', () => { try { process.kill(-srv.pid, 'SIGTERM'); } catch {} });
  await new Promise((r) => setTimeout(r, 3500));
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); p.on('pageerror', (e) => console.log('ERROR', e.message));
  await p.goto(`http://localhost:${PORT}/?auto=1&fast=1&pace=0.92&calidad=${q}&nombre=Ana#/sala/PELOT`);
  await p.waitForFunction(() => window.__v10?.net?.me && window.__v10.net.clock.synced, null, { timeout: 90000 });
  await p.evaluate(async () => { for (let k = 0; k < 9; k++) { document.querySelector('[data-bots="1"]').click(); await new Promise((r) => setTimeout(r, 150)); } });
  await p.waitForTimeout(1500); await p.screenshot({ path: `${out}/1-sala-con-bots.jpg`, type: 'jpeg', quality: 88 });
  await p.evaluate(() => document.querySelector('.lobby .main').click());
  // Cámara a pie de pista en la primera frenada, siguiendo al centro del grupo
  for (const [t, s, d, h, name] of [[11.5, 640, 9, 2.2, '7-peloton-t1'], [31, 1330, -9, 3, '8-peloton-t5']]) {
    await p.waitForFunction((x) => { const n = window.__v10.net; return n.state.start && n.clock.now() > n.state.start.offAt + x * 1000; }, t, { timeout: 60000, polling: 50 });
    await p.evaluate(([dd, hh]) => { const v = window.__v10, L = [...v.field.bots.values()].map((b) => b.car.pos), pr = { i: 0, s: 0, d: 0, dist: 0 }; const ss = L.map((q) => v.track.project(q.x, q.z, pr).s).sort((a, b) => b - a); const at = v.track.pointAt(ss[1] + 28, dd), look = v.track.pointAt(ss[3], 0); v.freeCam.pos = [at.pos.x, at.pos.y + hh, at.pos.z]; v.freeCam.target = [look.pos.x, look.pos.y + 0.5, look.pos.z]; v.freeCam.fov = 48; }, [d, h]);
    await p.waitForTimeout(250); await p.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 88 });
    await p.evaluate(() => { window.__v10.freeCam.pos = undefined; });
  }
  const f = await p.evaluate(() => { const v = window.__v10; return { llamadas: v.env.renderer.info.render.calls, coches: v.net.standings.length }; }); console.log(JSON.stringify(f));
  process.exit(0);
})();
