// Prueba E2E de la fase 3: dos navegadores en la misma sala contra el servidor
// real (web compilada + WebSocket) con el simulador de red activo.
// Uso: node tools/e2e/net2.cjs <carpeta de salida> [segundos]
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const out = path.resolve(process.argv[2] || 'e2e-out');
const seconds = Number(process.argv[3] || 45);
const PORT = 8790;
const NETSIM = '50,10,2,200'; // 50 ms por sentido en el servidor → 100 ms entre clientes
fs.mkdirSync(out, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const srv = spawn('npx', ['tsx', 'apps/server/src/index.ts'], { env: { ...process.env, PORT: String(PORT), NETSIM }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const stopServer = () => { try { process.kill(-srv.pid, 'SIGTERM'); } catch {} };
  process.on('exit', stopServer);
  const srvLog = [];
  srv.stdout.on('data', (d) => srvLog.push(d.toString()));
  srv.stderr.on('data', (d) => srvLog.push(d.toString()));
  for (let i = 0; i < 100 && !srvLog.join('').includes('servidor en'); i++) await sleep(100);
  console.log(srvLog.join('').trim());

  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errors = [];
  const open = async (q) => {
    const ctx = await browser.newContext({ viewport: { width: 480, height: 270 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://localhost:${PORT}/?auto=1&fast=1&rec=1&calidad=baja&directo=0&${q}#/sala/PRUEB`);
    return page;
  };
  // Captura a 1280×720 (más lento en render por software) y vuelta a la ventana pequeña
  // Mientras se captura, el navegador se congela varios segundos (render por software): se anota para separar esos datos
  const shotWindows = [];
  const shot = async (p, file) => { const t = Date.now(); await p.setViewportSize({ width: 1280, height: 720 }); await sleep(900); await p.screenshot({ path: file }); await p.setViewportSize({ width: 480, height: 270 }); shotWindows.push([t - 300, Date.now() + 2500]); };
  const A = await open('nombre=Ana&pace=0.9&line=-2.5');
  await sleep(1500);
  const B = await open('nombre=Bea&pace=0.95&line=2.5');
  const ready = (p) => p.evaluate(() => { const n = window.__v10.net; return n.status === 'online' && n.clock.synced && n.players.size === 2 && window.__v10.remotes.remotes.size === 1; });
  for (let i = 0; i < 200 && !((await ready(A)) && (await ready(B))); i++) await sleep(150);
  if (!((await ready(A)) && (await ready(B)))) throw new Error('los dos clientes no llegan a verse');
  console.log('ambos clientes en la sala PRUEB y sincronizados');
  await sleep(1500); // que lleguen estados del rival antes de la captura de parrilla
  await shot(A, `${out}/1-parrilla-ana.png`);
  await shot(B, `${out}/1-parrilla-bea.png`);
  await B.evaluate(() => window.__v10.net.command({ t: 'ready', on: true }));
  await A.waitForFunction(() => !document.querySelector('.lobby .main').disabled);
  await A.click('.lobby .main');
  await A.waitForFunction(() => window.__v10.net.state.start && window.__v10.net.clock.now() > window.__v10.net.state.start.offAt, null, { timeout: 30000 });

  // Capturas cuando van juntos (Bea alcanza a Ana en la recta)
  const t0 = Date.now();
  let side = false, corner = false;
  const info = (p) => p.evaluate(() => { const v = window.__v10; const q = { i: 0, s: 0, d: 0, dist: 0 }; v.track.project(v.car.pos.x, v.car.pos.z, q); const r = [...v.remotes.remotes.values()][0]; return { s: q.s, kmh: v.car.telemetry.speed * 3.6, gap: r ? Math.hypot(r.sample.pos.x - v.car.pos.x, r.sample.pos.z - v.car.pos.z) : -1 }; });
  while (Date.now() - t0 < seconds * 1000) {
    const [ia, ib] = [await info(A), await info(B)];
    if (!side && ia.s > 300 && ia.gap > 0 && ia.gap < 14) {
      await Promise.all([shot(B, `${out}/2-juntos-bea.png`), shot(A, `${out}/2-juntos-ana.png`)]);
      console.log(`juntos en s=${ia.s.toFixed(0)} m, ${ia.kmh.toFixed(0)} km/h, separación vista por Ana ${ia.gap.toFixed(1)} m`);
      side = true;
    }
    if (side && !corner && ib.s > 1900 && ib.s < 2150) {
      await Promise.all([shot(B, `${out}/3-horquilla-bea.png`), shot(A, `${out}/3-horquilla-ana.png`)]);
      console.log(`horquilla: Bea en s=${ib.s.toFixed(0)}, Ana en s=${ia.s.toFixed(0)}`);
      corner = true;
    }
    await sleep(250);
  }

  // Comparar lo que cada uno dibuja del otro con la posición real del otro
  const ra = await A.evaluate(() => ({ rec: window.__v10.rec, offset: window.__v10.net.clock.offset, rtt: window.__v10.net.clock.rtt, lag: window.__v10.net.handleLagMs, id: window.__v10.net.myId, bin: window.__v10.net.bytesIn, bout: window.__v10.net.bytesOut }));
  const rb = await B.evaluate(() => ({ rec: window.__v10.rec, offset: window.__v10.net.clock.offset, rtt: window.__v10.net.clock.rtt, lag: window.__v10.net.handleLagMs, id: window.__v10.net.myId, bin: window.__v10.net.bytesIn, bout: window.__v10.net.bytesOut }));
  const compare = (viewer, owner) => {
    const own = owner.rec.own; if (own.length < 10) return null;
    const at = (t) => {
      let lo = 0, hi = own.length - 1;
      if (t <= own[0][0] || t >= own[hi][0]) return null;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (own[m][0] <= t) lo = m; else hi = m; }
      const a = own[lo], b = own[hi], u = (t - a[0]) / (b[0] - a[0]);
      return [a[1] + (b[1] - a[1]) * u, a[3] + (b[3] - a[3]) * u];
    };
    const e = [], eAll = [], worst = [];
    const t0 = viewer.rec.seen[0]?.[0] ?? 0;
    const inShot = (t) => shotWindows.some(([a, b]) => t >= a && t <= b);
    for (const s of viewer.rec.seen) {
      const p = at(s[0]); if (!p) continue;
      const d = Math.hypot(s[2] - p[0], s[4] - p[1]);
      eAll.push(d);
      if (inShot(s[0])) continue;
      e.push(d); worst.push({ t: +((s[0] - t0) / 1000).toFixed(2), err: +d.toFixed(1), extrap: s[5] });
    }
    const st = (a) => { a.sort((x, y) => x - y); return { n: a.length, p50: a[a.length >> 1], p95: a[Math.floor(a.length * 0.95)], max: a[a.length - 1] }; };
    worst.sort((x, y) => y.err - x.err);
    return { ...st(e), peores: worst.slice(0, 5), incluyendoCapturas: st(eAll) };
  };
  const ab = compare(ra, rb), ba = compare(rb, ra);
  const fps = async (p) => p.evaluate(() => new Promise((res) => { let n = 0; const t = performance.now(); const f = () => { n++; if (performance.now() - t < 2000) requestAnimationFrame(f); else res(n / 2); }; requestAnimationFrame(f); }));
  const report = {
    netsim: NETSIM, seconds,
    fps: { ana: await fps(A), bea: await fps(B) },
    // Mismo ordenador: el desfase real entre reloj local y servidor es ~0 ms
    reloj: { ana: { offsetMs: ra.offset, rttMs: ra.rtt, retrasoProcesoMs: ra.lag }, bea: { offsetMs: rb.offset, rttMs: rb.rtt, retrasoProcesoMs: rb.lag } },
    estadosPropios: { ana: ra.rec.own.length, bea: rb.rec.own.length },
    anaVeABea: ab, beaVeAAna: ba,
    bytes: { ana: { in: ra.bin, out: ra.bout }, bea: { in: rb.bin, out: rb.bout } },
  };

  // Salida de un jugador: el otro debe quitar el coche
  await B.context().close();
  let left = false;
  for (let i = 0; i < 40 && !left; i++) { await sleep(150); left = await A.evaluate(() => [...window.__v10.remotes.remotes.values()].every((r) => !r.valid) && [...window.__v10.net.players.values()].filter((p) => p.connected).length === 1); }
  report.salida = left ? 'Ana deja de ver a Bea al cerrar su navegador' : 'FALLO: el coche de Bea sigue en la pantalla de Ana';
  await shot(A, `${out}/4-tras-salir-bea.png`);
  report.erroresPagina = errors;
  report.servidor = srvLog.join('').trim().split('\n');
  fs.writeFileSync(`${out}/informe.json`, JSON.stringify(report, null, 2));
  fs.writeFileSync(`${out}/registro.json`, JSON.stringify({ ana: ra.rec, bea: rb.rec }));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  stopServer();
  process.exit(left && errors.length === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });

