// Fase 7, situaciones sueltas en un navegador real: corte de red de 5 s sin recargar,
// colisiones quitadas (translúcidos), ayuda prohibida y bandera amarilla.
// Uso: node tools/e2e/estados.cjs <salida>
const { chromium } = require('playwright'); const { spawn } = require('node:child_process'); const net = require('node:net'); const fs = require('node:fs');
const out = process.argv[2] || 'e2e-out', PORT = 8793; fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const srv = spawn('npx', ['tsx', 'apps/server/src/index.ts'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore', detached: true });
  process.on('exit', () => { try { process.kill(-srv.pid, 'SIGTERM'); } catch {} });
  // Intermediario delante del servidor: permite cortar la red de Ana
  let cut = false; const socks = new Set();
  net.createServer((c) => { if (cut) return c.destroy(); const s = net.connect(PORT, '127.0.0.1'); for (const x of [c, s]) { socks.add(x); x.on('error', () => {}); x.on('close', () => { socks.delete(x); c.destroy(); s.destroy(); }); } c.pipe(s); s.pipe(c); }).listen(PORT + 1);
  await sleep(3500);
  let ok = true; const check = (k, v) => { ok &&= !!v; console.log(v ? 'bien ' : 'MAL  ', k); };
  const errs = [], open = async (n, port, q) => { const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const p = await b.newPage({ viewport: { width: 960, height: 540 } }); p.on('pageerror', (e) => errs.push(e.message)); await p.goto(`http://localhost:${port}/?calidad=baja&nombre=${n}${q}#/sala/ESTAD`); await p.waitForFunction(() => window.__v10?.net?.me && window.__v10.net.clock.synced, null, { timeout: 60000 }); return p; };
  const ana = await open('Ana', PORT + 1, ''), bea = await open('Bea', PORT, '');
  await ana.click('[data-opt]'); await ana.click('.row [data-aid="tc"]');
  await bea.click('.lobby .main'); await ana.waitForFunction(() => !document.querySelector('.lobby .main').disabled); await ana.click('.lobby .main');
  await ana.waitForFunction(() => window.__v10.net.state.start && window.__v10.net.clock.now() > window.__v10.net.state.start.offAt + 1200, null, { timeout: 30000 });
  check('control de tracción prohibido por la sala', await ana.evaluate(() => !window.__v10.car.aids.tc && window.__v10.settings.aids.tc));
  // Ana se coloca encima de Bea
  await ana.evaluate(() => { const v = window.__v10, r = [...v.remotes.remotes.values()][0].sample; const p = v.track.project(r.pos.x, r.pos.z, { i: 0, s: 0, d: 0, dist: 0 }); const g = v.track.pointAt(p.s - 3.5, p.d); v.car.reset(g.pos.x, g.pos.z, g.yaw, v.track); v.rig.set('chase'); });
  await sleep(2500); await ana.screenshot({ path: `${out}/7-sin-colisiones.jpg`, type: 'jpeg', quality: 88 });
  check('sin colisiones no hay empujón', Math.abs(await ana.evaluate(() => window.__v10.car.telemetry.speed)) < 0.5);
  // Bea parada tras una curva y Ana acercándose, pasados 12 s
  await ana.waitForFunction(() => window.__v10.net.clock.now() > window.__v10.net.state.start.offAt + 13000, null, { timeout: 30000 });
  await bea.evaluate(() => { const v = window.__v10, g = v.track.pointAt(420, -3); v.car.reset(g.pos.x, g.pos.z, g.yaw, v.track); v.net.markTeleport(); });
  await ana.evaluate(() => { const v = window.__v10, g = v.track.pointAt(250, 0); v.car.reset(g.pos.x, g.pos.z, g.yaw, v.track, 20); });
  await ana.waitForFunction(() => document.querySelector('.flag').classList.contains('show'), null, { timeout: 8000 }).catch(() => {});
  check('bandera amarilla con un coche parado delante', await ana.evaluate(() => document.querySelector('.flag').classList.contains('show')));
  await sleep(2300); await ana.screenshot({ path: `${out}/8-bandera-amarilla.jpg`, type: 'jpeg', quality: 88 });
  // Corte de red
  const id = await ana.evaluate(() => window.__v10.net.myId);
  await ana.keyboard.down('ArrowUp'); cut = true; for (const s of socks) s.destroy();
  await ana.waitForFunction(() => document.querySelector('.offline').textContent.includes('Reconectando'), null, { timeout: 8000 });
  const x0 = await ana.evaluate(() => [window.__v10.car.pos.x, window.__v10.car.pos.z]); await sleep(5000);
  const x1 = await ana.evaluate(() => [window.__v10.car.pos.x, window.__v10.car.pos.z]);
  check('durante el corte, el coche sigue respondiendo', Math.hypot(x1[0] - x0[0], x1[1] - x0[1]) > 20);
  check('los demás ven que falta', await bea.evaluate(() => [...window.__v10.net.players.values()].some((p) => !p.connected)));
  cut = false;
  await ana.waitForFunction(() => window.__v10.net.status === 'online', null, { timeout: 10000 });
  await sleep(1200);
  check('vuelve sola, con el mismo coche y en carrera', await ana.evaluate((i) => window.__v10.net.myId === i && window.__v10.net.me.racing, id));
  check('Bea la vuelve a ver', await bea.evaluate(() => [...window.__v10.remotes.remotes.values()][0].valid));
  // Cortar la carrera desde los ajustes
  await ana.keyboard.up('ArrowUp'); check('Bea ha tomado el relevo como anfitriona', await bea.evaluate(() => window.__v10.net.isHost));
  await bea.keyboard.press('Escape'); await bea.click('.settings .finish');
  await ana.waitForFunction(() => window.__v10.net.state.phase === 'results', null, { timeout: 5000 });
  check('el anfitrión puede terminar la carrera', true);
  check('sin errores: ' + errs.join(' | '), !errs.length);
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
