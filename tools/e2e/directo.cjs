// Prueba E2E de la fase 15: tres navegadores con conexión directa, contra el servidor real
// con 50 ms por sentido simulados en el servidor. Uso: node tools/e2e/directo.cjs <salida>
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path');
const out = path.resolve(process.argv[2] || 'e2e-out'), PORT = 8796;
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const log = [], errors = [], checks = {}, check = (k, v) => { checks[k] = !!v; console.log(v ? 'bien ' : 'MAL  ', k); };
  const srv = spawn('npx', ['tsx', 'apps/server/src/index.ts'], { env: { ...process.env, PORT: String(PORT), NETSIM: '50,10,2,200' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  process.on('exit', () => { try { process.kill(-srv.pid, 'SIGTERM'); } catch {} });
  for (const s of [srv.stdout, srv.stderr]) s.on('data', (d) => log.push(d.toString()));
  while (!log.join('').includes('servidor en')) await sleep(100);
  // Sin esconder la dirección local tras un nombre .local, que en un contenedor no se puede resolver
  const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-features=WebRtcHideLocalIpsWithMdns'];
  const browsers = [];
  const open = async (name, q) => {
    const b = await chromium.launch({ args }); browsers.push(b);
    const p = await (await b.newContext({ viewport: { width: 320, height: 180 } })).newPage();
    p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await p.goto(`http://localhost:${PORT}/?auto=1&fast=1&calidad=baja&nombre=${name}&${q}#/sala/DIREC`);
    await p.waitForFunction(() => window.__v10?.net?.me && window.__v10.net.clock.synced, null, { timeout: 60000 });
    return p;
  };
  const T = (p, f, a = null, ms = 25000) => p.waitForFunction(f, a, { timeout: ms, polling: 100 }).then(() => true, () => false);
  const links = (p) => p.evaluate(() => window.__v10.net.links?.direct.length ?? 0);
  const ages = (p) => p.evaluate(() => { const n = window.__v10.net; return Object.fromEntries([...n.players.values()].filter((x) => x.id !== n.myId).map((x) => [x.name, Math.round(n.buffers.get(x.id)?.meanAge() ?? -1)])); });
  const P = [];
  for (const [n, q] of [['Ana', 'pace=0.86'], ['Bea', 'pace=0.94'], ['Caro', 'pace=0.9&directo=0']]) P.push(await open(n, q));
  const [ana, bea, caro] = P;
  check('Ana y Bea se conectan directamente', (await T(ana, () => window.__v10.net.links.direct.length === 1)) && (await T(bea, () => window.__v10.net.links.direct.length === 1)));
  check('Caro, que lo tiene apagado, no', (await links(caro)) === 0);
  for (const p of [bea, caro]) await p.evaluate(() => window.__v10.net.command({ t: 'ready', on: true }));
  await T(ana, () => !document.querySelector('.lobby .main').disabled);
  await ana.evaluate(() => document.querySelector('.lobby .main').click());
  check('la carrera empieza', await T(ana, () => window.__v10.net.state.start && window.__v10.net.clock.now() > window.__v10.net.state.start.offAt + 5000));
  const id = await bea.evaluate(() => window.__v10.net.myId);
  const a1 = await ages(ana), c1 = await ages(caro);
  console.log('retraso (ms): Ana ve', a1, '· Caro ve', c1);
  // Por el servidor hay 2 × 50 ms simulados; el resto es lo que tardan estos navegadores sin gráfica en dibujar
  check('la vía directa se ahorra el paso por el servidor', a1.Bea > 0 && a1.Caro - a1.Bea > 80);
  await ana.setViewportSize({ width: 1280, height: 720 }); await sleep(1500);
  await ana.addStyleTag({ content: '.tr { transition: none !important; animation: none !important; }' });
  await ana.screenshot({ path: `${out}/directo.jpg`, type: 'jpeg', quality: 90 });
  await ana.setViewportSize({ width: 320, height: 180 });
  // Un jugador no puede mover el coche de otro por la vía directa
  check('estado falsificado, rechazado', await ana.evaluate((bid) => { const n = window.__v10.net, caroId = [...n.players.values()].find((p) => p.name === 'Caro').id, x = n.buffers.get(caroId), before = x.snaps.at(-1).time, s = new DataView(new ArrayBuffer(73)); s.setUint8(0, 1); s.setUint8(1, caroId); s.setFloat64(4, before + 5000, true); n.fromPeer(bid, s.buffer); return n.buffers.get(caroId).snaps.at(-1).time < before + 5000; }, id));
  // Se corta la vía directa de golpe: el coche no puede quedarse parado
  await bea.evaluate(() => { const l = window.__v10.net.links; for (const p of l.peers.values()) p.ch.send = () => {}; });
  let worst = 0;
  for (let i = 0; i < 40; i++) { worst = Math.max(worst, await ana.evaluate((b) => { const n = window.__v10.net; return n.clock.now() - n.buffers.get(b).latest().time; }, id)); await sleep(100); }
  const a2 = await ages(ana);
  console.log('al enmudecer la vía directa: último dato, como mucho de hace', Math.round(worst), 'ms · retraso', a2);
  check('sigue por el servidor sin quedarse parado', worst < 900 && (await links(ana)) === 0);
  // El interruptor de los ajustes la apaga y la vuelve a encender
  await bea.evaluate(() => window.__v10.net.setDirect(false)); await sleep(700);
  await bea.evaluate(() => window.__v10.net.setDirect(true));
  check('se vuelve a conectar', (await T(ana, () => window.__v10.net.links.direct.length === 1)) && (await T(bea, () => window.__v10.net.links.direct.length === 1)));
  // Recargar la página
  await bea.reload();
  check('tras recargar, directa otra vez', (await T(bea, () => window.__v10?.net?.links?.direct.length === 1, null, 40000)) && (await T(ana, () => window.__v10.net.links.direct.length === 1)));
  // Caída del servidor: los coches se siguen viendo mientras se reconecta
  process.kill(-srv.pid, 'SIGSTOP'); await sleep(3000);
  const down = await ana.evaluate((b) => { const n = window.__v10.net; return n.clock.now() - n.buffers.get(b).latest().time; }, id);
  process.kill(-srv.pid, 'SIGCONT');
  console.log('servidor parado 3 s: último dato de Bea, de hace', Math.round(down), 'ms');
  check('con el servidor parado, Ana y Bea se siguen viendo', down < 600);
  check('sin errores de página', !errors.length); if (errors.length) console.log(errors);
  fs.writeFileSync(`${out}/directo.json`, JSON.stringify({ checks, a1, c1, a2, worst, down }, null, 1));
  await Promise.all(browsers.map((b) => b.close()));
  process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
