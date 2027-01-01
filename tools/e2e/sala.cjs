// Prueba E2E de la fase 7: 4 navegadores hacen una carrera completa contra el
// servidor real, con 100 ms entre clientes y un 2 % de paquetes retrasados.
// Todo por la interfaz: chat, listo, opciones, salida, recarga a mitad de carrera,
// resultados y relevo del anfitrión. Uso: node tools/e2e/sala.cjs <salida> [vueltas]
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path');
const out = path.resolve(process.argv[2] || 'e2e-out'), LAPS = Number(process.argv[3] || 1), PORT = 8792;
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const log = [];
  const srv = spawn('npx', ['tsx', 'apps/server/src/index.ts'], { env: { ...process.env, PORT: String(PORT), NETSIM: '50,10,2,200' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  process.on('exit', () => { try { process.kill(-srv.pid, 'SIGTERM'); } catch {} });
  for (const s of [srv.stdout, srv.stderr]) s.on('data', (d) => log.push(d.toString()));
  while (!log.join('').includes('servidor en')) await sleep(100);
  const errors = [], checks = {}, check = (k, v) => { checks[k] = v; console.log(v ? 'bien ' : 'MAL  ', k); };
  const browsers = [];
  const open = async (name, q) => {
    const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    browsers.push(b);
    const p = await (await b.newContext({ viewport: { width: 320, height: 180 } })).newPage();
    p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await p.goto(`http://localhost:${PORT}/?pista=sierra&auto=1&fast=1&calidad=baja&nombre=${name}&${q}#/sala/AMIGO`);
    await p.waitForFunction(() => window.__v10?.net?.me && window.__v10.net.clock.synced, null, { timeout: 90000 });
    return p;
  };
  const shot = async (p, f, w = 1280, h = 720) => { await p.setViewportSize({ width: w, height: h }); await sleep(1200); await p.screenshot({ path: `${out}/${f}.jpg`, type: 'jpeg', quality: 88 }); await p.setViewportSize({ width: 320, height: 180 }); };
  const T = (p, f, ms = 60000) => p.waitForFunction(f, null, { timeout: ms, polling: 200 });
  const click = (p, sel) => p.evaluate((q) => document.querySelector(q).click(), sel);

  const names = ['Ana', 'Bea', 'Caro', 'Dani'], P = [];
  for (const [i, n] of names.entries()) P.push(await open(n, `pace=${[0.86, 0.94, 0.9, 0.82][i]}`));
  const [ana, bea, caro, dani] = P;
  await T(ana, () => window.__v10.net.players.size === 4);
  check('decoraciones distintas', await ana.evaluate(() => new Set([...window.__v10.net.players.values()].map((p) => p.livery)).size === 4));
  for (let k = 5; k > LAPS; k--) await click(ana, '[data-laps="-1"]'), await sleep(350);
  for (const [p, t] of [[bea, '¡Ya estoy!'], [dani, 'Voy el último, dadme rebufo'], [ana, 'Vamos allá']]) { await p.evaluate((x) => { const i = document.querySelector('.say'); i.value = x; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); }, t); await sleep(250); }
  check('nadie empieza sin estar listos', await ana.evaluate(() => document.querySelector('.lobby .main').disabled));
  for (const p of [bea, caro]) await click(p, '.lobby .main');
  await sleep(800); await shot(ana, '1-sala');
  await click(dani, '.lobby .main');
  await T(ana, () => !document.querySelector('.lobby .main').disabled);
  check('chat y vueltas llegan a todos', await caro.evaluate((l) => window.__v10.net.chat.length === 3 && window.__v10.net.state.options.laps === l, LAPS));
  await click(ana, '.lobby .main');
  await T(dani, () => window.__v10.net.state.phase === 'race');
  await T(dani, () => window.__v10.net.clock.now() > window.__v10.net.state.start.lightsAt + 1500);
  await shot(dani, '2-semaforo');
  check('coches quietos hasta el apagado', (await Promise.all(P.map((p) => p.evaluate(() => { const n = window.__v10.net; return n.clock.now() > n.state.start.offAt || Math.abs(window.__v10.car.telemetry.speed) < 0.3; })))).every(Boolean));
  await T(ana, () => window.__v10.net.clock.now() > window.__v10.net.state.start.offAt + 6000);
  await shot(dani, '3-salida');
  await sleep(14000);
  await shot(ana, '4-carrera');
  // Dani recarga la página: debe recuperar su coche donde estaba
  const before = await dani.evaluate(() => ({ s: window.__v10.track.project(window.__v10.car.pos.x, window.__v10.car.pos.z, { i: 0, s: 0, d: 0, dist: 0 }).s, id: window.__v10.net.myId, x: window.__v10.car.pos.x, z: window.__v10.car.pos.z }));
  const left = Date.now();
  await dani.reload();
  await dani.waitForFunction(() => window.__v10?.net?.me, null, { timeout: 60000 });
  const after = await dani.evaluate(() => ({ s: window.__v10.track.project(window.__v10.car.pos.x, window.__v10.car.pos.z, { i: 0, s: 0, d: 0, dist: 0 }).s, id: window.__v10.net.myId, racing: window.__v10.net.me.racing, x: window.__v10.car.pos.x, z: window.__v10.car.pos.z }));
  console.log('reconexión:', JSON.stringify({ before, after, segundos: (Date.now() - left) / 1000 }));
  check('Dani vuelve con su coche tras recargar', after.id === before.id && after.racing && Math.hypot(after.x - before.x, after.z - before.z) < 90 * ((Date.now() - left) / 1000 + 1)); // lo que puede haber avanzado el sustituto
  await T(bea, () => window.__v10.coolDown, 400000 * LAPS);
  await sleep(1500);
  await shot(bea, '5-meta-espectador');
  check('Bea, en meta, mira a otro coche', await bea.evaluate(() => window.__v10.watchId > 0 || window.__v10.net.state.phase === 'results'));
  await T(ana, () => window.__v10.net.state.phase === 'results', 240000);
  await sleep(1000);
  const res = await Promise.all(P.map((p) => p.evaluate(() => window.__v10.net.state.results.map((r) => [r.name, r.laps, r.time && +r.time.toFixed(3), r.best && +r.best.toFixed(3), r.penalty]))));
  console.log('resultado:', JSON.stringify(res[0]));
  check('mismo resultado en los cuatro', res.every((r) => JSON.stringify(r) === JSON.stringify(res[0])));
  // Quién gana no se comprueba: estos pilotos no esquivan y un toque cambia el orden
  const total = res[0].map((r) => r[2] + r[4]);
  check('todos en meta y en el orden de sus tiempos', res[0].every((r) => r[2] !== null) && total.every((t, k) => !k || t >= total[k - 1]));
  await shot(bea, '6-resultados');
  // Se va la anfitriona: releva otro y puede seguir
  await click(ana, '.lobby .leave');
  await T(bea, () => window.__v10.net.isHost && window.__v10.net.players.size === 3);
  await T(bea, () => document.querySelector('.lobby.show .main'));
  await click(bea, '.lobby.show .main');
  await T(caro, () => window.__v10.net.state.phase === 'lobby');
  check('relevo de anfitriona y vuelta a la sala', true);
  check('sin errores en las páginas', errors.length === 0);
  console.log(errors.join('\n'), '\n' + log.join('').trim());
  fs.writeFileSync(`${out}/informe.json`, JSON.stringify({ checks, resultado: res[0], errores: errors, servidor: log.join('').trim().split('\n') }, null, 2));
  for (const b of browsers) await b.close();
  process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
