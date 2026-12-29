// Llamadas de dibujo por calidad, con 10 coches: dónde se van. Uso: node tools/screens/llamadas.cjs [calidades] [puerto]
const { chromium } = require('playwright'); const { spawn } = require('node:child_process');
const quals = (process.argv[2] || 'alta,media,baja').split(','), PORT = process.argv[3] || '8797';
(async () => {
  const srv = spawn('npx', ['tsx', 'apps/server/src/index.ts'], { env: { ...process.env, PORT }, stdio: 'ignore', detached: true });
  process.on('exit', () => { try { process.kill(-srv.pid, 'SIGTERM'); } catch {} });
  await new Promise((r) => setTimeout(r, 3500));
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  await Promise.all(quals.map(async (q, k) => {
    const p = await (await b.newContext({ viewport: { width: 640, height: 360 } })).newPage(); p.on('pageerror', (e) => console.log('ERROR', e.message));
    await p.goto(`http://localhost:${PORT}/?auto=1&fast=1&pace=0.92&calidad=${q}&nombre=Ana#/sala/CALL${'ABCDE'[k]}`);
    await p.waitForFunction(() => window.__v10?.net?.me && window.__v10.net.clock.synced, null, { timeout: 90000 });
    await p.evaluate(async () => { for (let k = 0; k < 9; k++) { document.querySelector('[data-bots="1"]').click(); await new Promise((r) => setTimeout(r, 150)); } document.querySelector('.lobby .main').click(); });
    const out = await p.evaluate(async () => {
      const v = window.__v10, R = v.env.renderer, gl = R.getContext();
      while (v.net.state.phase !== 'race') await new Promise((r) => setTimeout(r, 100));
      const wait = (t) => new Promise((r) => { const k = setInterval(() => { if (v.net.clock.now() > v.net.state.start.offAt + t * 1000) { clearInterval(k); r(); } }, 60); });
      const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      const res = [];
      const sample = async (name) => { // máximo de 6 fotogramas; y qué parte son coches
        const n = [0, 0]; let tris = 0;
        for (let i = 0; i < 6; i++) { await frame(); n[0] = Math.max(n[0], R.info.render.calls); tris = Math.max(tris, R.info.render.triangles); }
        const cars = [v.carView, ...[...v.remotes.remotes.values()].map((r) => r.view ?? r.model)].filter(Boolean);
        const old = cars.map((c) => c.root.visible); cars.forEach((c) => (c.root.visible = false));
        const roots = cars.map((c) => c.root.parent); cars.forEach((c) => c.root.removeFromParent());
        for (let i = 0; i < 3; i++) { await frame(); n[1] = Math.max(n[1], R.info.render.calls); }
        cars.forEach((c, i) => { roots[i].add(c.root); c.root.visible = old[i]; });
        res.push(`${name}: ${n[0]} (sin coches ${n[1]}), ${(tris / 1e6).toFixed(2)} M tri`);
      };
      await sample('parrilla'); await wait(12); await sample('t1'); await wait(30); await sample('t5');
      return res;
    });
    console.log(q, '·', out.join(' · '));
  }));
  process.exit(0);
})();
