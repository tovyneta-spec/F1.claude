// Carrera de un principiante (sin soltar el gas, girando a toques) contra 5 bots «Muy fácil». Uso: node tools/e2e/principiante.cjs [salida]
const { chromium } = require('playwright'); const { spawn } = require('node:child_process'); const fs = require('node:fs');
const out = process.argv[2] || 'e2e-out', PORT = '8843'; fs.mkdirSync(out, { recursive: true });
(async () => {
  const srv = spawn('npx', ['tsx', 'apps/server/src/index.ts'], { env: { ...process.env, PORT }, stdio: 'ignore', detached: true });
  process.on('exit', () => { try { process.kill(-srv.pid, 'SIGTERM'); } catch {} }); await new Promise((r) => setTimeout(r, 3000));
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  let ok = true; const check = (n, v, x = '') => { ok &&= !!v; console.log(v ? 'bien ' : 'MAL  ', n, x); };
  await p.goto(`http://localhost:${PORT}/?fast=1&calidad=baja&nivel=principiante&nombre=Nora#/sala/NOVEL`);
  await p.waitForFunction(() => window.__v10?.net?.me && window.__v10.net.clock.synced, null, { timeout: 60000 });
  await p.waitForFunction(() => window.__v10.net.state.options.difficulty === 'muyfacil', null, { timeout: 5000 });
  await p.evaluate(() => { const n = window.__v10.net; n.command({ t: 'options', options: { ...n.state.options, laps: 1, bots: 5 } }); setTimeout(() => n.command({ t: 'start' }), 500); });
  await p.waitForFunction(() => window.__v10.net.state.phase === 'race');
  await p.evaluate(() => {
    const v = window.__v10, t = v.track, key = (c, on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code: c }));
    window.nora = { n: 0, off: 0, gap: 0 }; key('ArrowUp', true);
    setInterval(() => {
      if (v.net.state.phase !== 'race' || v.coolDown) return;
      const c = v.car, P = t.project(c.pos.x, c.pos.z, { i: 0, s: 0, d: 0, dist: 0 }), sp = c.telemetry.speed, look = 10 + sp * 0.55, s = (P.s + look) % t.length, q = t.pointAt(s, v.idealLine.offset[t.indexAt(s)]).pos, Q = c.quat;
      let a = Math.atan2(q.x - c.pos.x, q.z - c.pos.z) - Math.atan2(2 * (Q.x * Q.z + Q.w * Q.y), 1 - 2 * (Q.x * Q.x + Q.y * Q.y)); while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI;
      const w = Math.atan((2 * c.cfg.wheelbase * Math.sin(a)) / look) / c.cfg.steering.maxAngle, st = c.telemetry.steer;
      key('ArrowLeft', w > st + 0.025); key('ArrowRight', w < st - 0.025);
      window.nora.n++; if (P.dist > t.width(P.i, P.d) + 1) window.nora.off++;
    }, 60);
  });
  await new Promise((r) => setTimeout(r, 30000)); await p.screenshot({ path: `${out}/principiante-carrera.jpg`, type: 'jpeg', quality: 85 });
  await p.waitForFunction(() => window.__v10.net.state.phase === 'results', null, { timeout: 280000 });
  const r = await p.evaluate(() => ({ res: window.__v10.net.state.results.map((x) => [x.name, x.time && +x.time.toFixed(1), x.penalty]), nora: window.nora }));
  console.log(JSON.stringify(r));
  check('termina la carrera', r.res.find((x) => x[0] === 'Nora')[1] !== null);
  // En carrera hay toques con otros coches, y aquí el volante solo se mueve unas 4 veces por segundo
  check('fuera de la pista menos del 12 % del tiempo', r.nora.off / r.nora.n < 0.12, `${r.nora.off}/${r.nora.n}`);
  check('todos los bots llegan', r.res.every((x) => x[1] !== null));
  check('sin errores', !errs.length, errs.join(' | '));
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.log('FALLO', e.message); process.exit(1); });
