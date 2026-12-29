// Prueba E2E de la fase 8: 2 jugadores y 8 bots contra el servidor real, con 100 ms y 2 % de
// paquetes retrasados. A mitad de carrera se corta la red de la anfitriona: la otra toma los bots
// y su coche sin saltos, y al volver lo recupera. Uso: node tools/e2e/bots.cjs <salida>
const { chromium } = require('playwright'); const { spawn } = require('node:child_process'); const net = require('node:net'); const fs = require('node:fs');
const out = process.argv[2] || 'e2e-out', PORT = 8795; fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const log = [], srv = spawn('npx', ['tsx', 'apps/server/src/index.ts'], { env: { ...process.env, PORT: String(PORT), NETSIM: '50,10,2,200' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  for (const s of [srv.stdout, srv.stderr]) s.on('data', (d) => log.push(d.toString()));
  process.on('exit', () => { try { process.kill(-srv.pid, 'SIGTERM'); } catch {} });
  let cut = false; const socks = new Set();
  net.createServer((c) => { if (cut) return c.destroy(); const s = net.connect(PORT, '127.0.0.1'); for (const x of [c, s]) { socks.add(x); x.on('error', () => {}); x.on('close', () => { socks.delete(x); c.destroy(); s.destroy(); }); } c.pipe(s); s.pipe(c); }).listen(PORT + 1);
  while (!log.join('').includes('servidor en')) await sleep(100);
  let ok = true; const check = (k, v) => { ok &&= !!v; console.log(v ? 'bien ' : 'MAL  ', k); };
  const errs = [], open = async (n, port, q) => { const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const p = await b.newPage({ viewport: { width: 320, height: 180 } }); p.on('pageerror', (e) => errs.push(`${n}: ${e.message}`)); await p.goto(`http://localhost:${port}/?auto=1&fast=1&calidad=baja&nombre=${n}&${q}#/sala/BOTSS`); await p.waitForFunction(() => window.__v10?.net?.me && window.__v10.net.clock.synced, null, { timeout: 60000 }); return p; };
  const shot = async (p, f) => { await p.setViewportSize({ width: 1280, height: 720 }); await sleep(1500); await p.screenshot({ path: `${out}/${f}.jpg`, type: 'jpeg', quality: 88 }); await p.setViewportSize({ width: 320, height: 180 }); };
  const T = (p, f, ms = 60000) => p.waitForFunction(f, null, { timeout: ms, polling: 200 });
  const click = (p, sel) => p.evaluate((q) => document.querySelector(q).click(), sel);
  const ana = await open('Ana', PORT + 1, 'pace=0.88'), bea = await open('Bea', PORT, 'pace=0.9');
  await ana.evaluate(() => { for (let k = 0; k < 8; k++) document.querySelector('[data-bots="1"]').click(); }); await sleep(1500); // seguidos, con 100 ms de latencia
  for (let k = 0; k < 4; k++) await click(ana, '[data-laps="-1"]'), await sleep(300);
  await click(ana, '[data-diff]'); await click(bea, '.lobby .main'); await sleep(900);
  await shot(ana, '1-sala-con-bots');
  await T(ana, () => !document.querySelector('.lobby .main').disabled); await click(ana, '.lobby .main');
  await T(bea, () => window.__v10.net.state.phase === 'race');
  check('10 coches en la parrilla, 8 bots en el equipo de la anfitriona', await ana.evaluate(() => window.__v10.net.players.size === 10 && window.__v10.field.bots.size === 8));
  await T(bea, () => window.__v10.net.clock.now() > window.__v10.net.state.start.lightsAt + 2500);
  await shot(bea, '2-parrilla');
  await T(ana, () => window.__v10.net.clock.now() > window.__v10.net.state.start.offAt + 7000);
  await shot(bea, '3-salida-con-bots');
  await sleep(6000); await shot(ana, '4-en-el-peloton');
  // Pestaña oculta: el navegador deja de pedir fotogramas y los bots deben seguir
  const pos = (p) => p.evaluate(() => [...window.__v10.field.bots.values()].map((b) => [b.car.pos.x, b.car.pos.z]));
  await ana.evaluate(() => { window.__raf = window.requestAnimationFrame; window.requestAnimationFrame = (f) => { window.__f = f; return 0; }; Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await sleep(400); const h0 = await pos(ana); await sleep(3000); const h1 = await pos(ana);
  // Uno puede estar parado tras un trompo: se exige a 6 de 8, y se enseñan todos
  const moved = h0.map((a, i) => Math.round(Math.hypot(a[0] - h1[i][0], a[1] - h1[i][1])));
  check(`con la pestaña oculta, los bots siguen (metros en 3 s: ${moved.join(' ')})`, moved.filter((m) => m > 30).length >= 6);
  await ana.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); window.requestAnimationFrame = window.__raf; window.requestAnimationFrame(window.__f); });
  // Corte de red de la anfitriona: Bea registra el movimiento de cada bot, fotograma a fotograma
  await bea.evaluate(() => { const v = window.__v10, last = new Map(); window.__jump = []; window.__iv = setInterval(() => { for (const [id, r] of v.remotes.remotes) { if (!r.valid) continue; const t = r.renderTime, p = last.get(id); if (p && t > p.t) { const dt = (t - p.t) / 1000, ex = p.x + (p.vx + r.sample.vel.x) / 2 * dt, ez = p.z + (p.vz + r.sample.vel.z) / 2 * dt; if (dt < 0.6) window.__jump.push([Math.hypot(r.sample.pos.x - ex, r.sample.pos.z - ez), id]); } last.set(id, { t, x: r.sample.pos.x, z: r.sample.pos.z, vx: r.sample.vel.x, vz: r.sample.vel.z }); } }, 10); });
  await sleep(1000);
  const before = await ana.evaluate(() => window.__v10.net.myId);
  cut = true; for (const s of socks) s.destroy();
  await T(bea, () => window.__v10.net.isHost && window.__v10.field.bots.size === 9, 10000);
  check('Bea toma los 8 bots y el coche de Ana', true);
  await sleep(6000);
  const jumps = await bea.evaluate(() => { clearInterval(window.__iv); return window.__jump.map((j) => j[0]).sort((a, b) => b - a); });
  console.log(`relevo: ${jumps.length} movimientos, saltos mayores ${jumps.slice(0, 5).map((x) => x.toFixed(1)).join(' ')} m`);
  await shot(bea, '5-relevo');
  const dist = await bea.evaluate((id) => { const b = window.__v10.field.bots.get(id); return [b.car.pos.x, b.car.pos.z, b.car.telemetry.speed]; }, before);
  cut = false;
  await T(ana, () => window.__v10.net.status === 'online', 12000); await sleep(400);
  const back = await ana.evaluate(() => { const v = window.__v10; return { id: v.net.myId, x: v.car.pos.x, z: v.car.pos.z, v: v.car.telemetry.speed, bots: v.field.bots.size }; });
  console.log('al volver:', JSON.stringify({ dist, back }));
  check('Ana recupera su coche en marcha, donde lo llevaba el bot', back.id === before && Math.hypot(back.x - dist[0], back.z - dist[1]) < 500 && back.bots === 0);
  await T(bea, () => window.__v10.field.bots.size === 8, 5000); check('Bea suelta el coche de Ana y sigue con los bots', true);
  // Si alguien se queda parado, que el registro diga dónde
  for (const p of [ana, bea]) await p.evaluate(() => { const v = window.__v10; window.paradas = []; setInterval(() => { if (v.net.state.phase !== 'race' || v.car.telemetry.speed > 5) return; const q = v.track.project(v.car.pos.x, v.car.pos.z, { i: 0, s: 0, d: 0, dist: 0 }); window.paradas.push([Math.round(q.s), +q.d.toFixed(1)]); }, 1000); });
  await T(bea, () => window.__v10.net.state.phase === 'results', 260000); await sleep(800);
  const res = await Promise.all([ana, bea].map((p) => p.evaluate(() => window.__v10.net.state.results.map((r) => [r.name, r.time && +r.time.toFixed(1), r.penalty]))));
  console.log(JSON.stringify(res[0]));
  for (const [n, p] of [['Ana', ana], ['Bea', bea]]) console.log('segundos parada', n, JSON.stringify(await p.evaluate(() => [window.paradas.length, window.paradas[0], window.paradas.at(-1)])));
  check('mismo resultado en las dos', JSON.stringify(res[0]) === JSON.stringify(res[1]));
  check('los 10 llegan a meta', res[0].length === 10 && res[0].every((r) => r[1] !== null));
  await shot(bea, '6-resultados-con-bots');
  check('sin errores ' + errs.join(' | '), !errs.length);
  fs.writeFileSync(`${out}/informe-bots.json`, JSON.stringify({ relevo_saltos_m: jumps.slice(0, 5), resultado: res[0], errores: errs, servidor: log.join('').trim().split('\n') }, null, 2));
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
