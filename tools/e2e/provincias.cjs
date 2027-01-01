// Prueba E2E de la fase 16: las provincias se abren por enlace, cargan sin errores y se conducen.
// Uso: node tools/e2e/provincias.cjs <salida> [id,id…|todas] [calidad] [segundos de conducción]
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path');
const out = path.resolve(process.argv[2] || 'e2e-out'), Q = process.argv[4] || 'baja', SECS = Number(process.argv[5] || 4), PORT = 8801;
const all = [...fs.readFileSync(path.join(__dirname, '../../packages/track/src/provincias.data.ts'), 'utf8').matchAll(/\{ id: '([^']+)'/g)].map((m) => m[1]);
const ids = !process.argv[3] || process.argv[3] === 'todas' ? all : process.argv[3].split(',');
fs.mkdirSync(out, { recursive: true });
(async () => {
  const srv = spawn('npx', ['tsx', 'apps/server/src/index.ts'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'], detached: true });
  process.on('exit', () => { try { process.kill(-srv.pid, 'SIGTERM'); } catch {} });
  await new Promise((r) => srv.stdout.on('data', (d) => String(d).includes('servidor en') && r()));
  let bad = 0;
  const queue = ids.slice();
  await Promise.all(Array.from({ length: 3 }, async () => {
    const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    for (let id; (id = queue.shift());) {
      const p = await b.newPage({ viewport: { width: 1280, height: 720 } }), errors = [];
      p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await p.goto(`http://localhost:${PORT}/?pista=${id}&auto=1&calidad=${Q}`);
      const ok = await p.waitForFunction((s) => window.__v10 && window.__v10.simTime !== 0 && window.__v10.timer && window.__v10.car.telemetry.speed > 12 + s, SECS, { timeout: 90000 }).then(() => true, () => false);
      await p.screenshot({ path: `${out}/${id}.jpg`, type: 'jpeg', quality: 85 });
      const r = ok && await p.evaluate(() => ({ name: window.__v10.track.meta.name, v: Math.round(window.__v10.car.telemetry.speed * 3.6), paisaje: window.__v10.look.land,
        // Vértices de casas, molinos y rocas dentro de las barreras (tiene que ser 0)
        invaden: (() => { const t = window.__v10.track, q = { i: 0, s: 0, d: 0, dist: 0 }; let n = 0; window.__v10.env.scene.getObjectByName('pueblos').geometry.attributes.position.array.forEach((_, k, a) => { if (k % 9) return; t.project(a[k], a[k + 2], q); if (q.dist < (q.d > 0 ? t.barrierL : t.barrierR)[q.i]) n++; }); return n; })() }));
      if (r && r.invaden) errors.push('adornos dentro de la pista');
      if (!ok || errors.length) bad++;
      console.log(ok && !errors.length ? 'bien ' : 'MAL  ', id, JSON.stringify(r), errors.slice(0, 2).join(' | '));
      await p.close();
    }
    await b.close();
  }));
  console.log(bad ? `${bad} con fallos` : `las ${ids.length} bien`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
