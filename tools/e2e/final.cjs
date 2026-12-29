// Criterio final del documento: 4 amigos, 6 bots, 5 vueltas; nadie se desconecta y el podio es correcto.
// Uso: node tools/e2e/final.cjs <salida> [url | local] [vueltas] [bots]
const { chromium } = require('playwright'); const { spawn } = require('node:child_process'); const fs = require('node:fs');
const [out, where = 'local', laps = '5', bots = '6'] = process.argv.slice(2), PORT = '8785';
const base = where === 'local' ? `http://localhost:${PORT}` : where.replace(/\/$/, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), checks = [];
const check = (n, ok, extra = '') => { checks.push([n, !!ok]); console.log(ok ? 'bien ' : 'MAL  ', n, extra); };
const cpu = (pid) => { const f = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' '); return (Number(f[11]) + Number(f[12])) / 100; };
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const log = []; let srv = null;
  if (where === 'local') {
    srv = spawn('node', ['--import', 'tsx', 'apps/server/src/index.ts'], { env: { ...process.env, PORT }, stdio: 'pipe' });
    srv.stdout.on('data', (d) => log.push(String(d))); srv.stderr.on('data', (d) => log.push(String(d)));
    process.on('exit', () => { try { srv.kill(); } catch {} });
    while (!log.join('').includes('servidor en')) await sleep(100);
  }
  const errs = [], names = ['Ana', 'Bea', 'Caro', 'Dani'], paces = [0.93, 0.95, 0.91, 0.89], browsers = [];
  const page = async (n) => {
    const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); browsers.push(b);
    const p = await b.newPage({ viewport: n === 'Ana' ? { width: 960, height: 540 } : { width: 320, height: 180 } });
    p.on('pageerror', (e) => errs.push(`${n}: ${e.message}`)); return p;
  };
  // La anfitriona entra por la portada y crea la sala desde el menú
  const ana = await page('Ana'), t0 = Date.now();
  await ana.goto(base + '/'); await ana.waitForFunction(() => window.__v10?.menu && !document.getElementById('splash'), null, { timeout: 90000 });
  console.log(`portada lista en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await ana.fill('.menu .name', 'Ana'); await ana.click('.go.create');
  await ana.waitForFunction(() => window.__v10?.net?.me, null, { timeout: 90000 });
  const hash = new URL(ana.url()).hash;
  check('se crea la sala desde el menú, con el nombre puesto', /^#\/sala\/[A-Z]{5}$/.test(hash) && await ana.evaluate(() => window.__v10.net.me.name) === 'Ana', hash);
  await ana.evaluate(() => window.__v10.net.leave());
  // Con el enlace, los cuatro (conduce el piloto automático)
  const ps = [ana, ...(await Promise.all(names.slice(1).map(page)))];
  await Promise.all(ps.map((p, k) => p.goto('about:blank').then(() => p.goto(`${base}/?auto=1&fast=1&calidad=baja&pace=${paces[k]}&nombre=${names[k]}${hash}`))));
  for (const p of ps) await p.waitForFunction(() => window.__v10?.net?.me && window.__v10.net.clock.synced, null, { timeout: 90000 });
  const st = (p, f, a) => p.evaluate(f, a);
  let host = null; for (const p of ps) if (await st(p, () => window.__v10.net.isHost)) host = p;
  await st(host, ([l, b]) => { const n = window.__v10.net; n.command({ t: 'options', options: { ...n.state.options, laps: l, bots: b, difficulty: 'media' } }); }, [Number(laps), Number(bots)]);
  for (const p of ps) if (p !== host) await st(p, () => window.__v10.net.command({ t: 'ready', on: true }));
  await sleep(1500);
  check('4 jugadores y los bots en la sala', await st(host, () => window.__v10.net.state.players.length) === 4 + Number(bots));
  for (const p of ps) await st(p, () => { const n = window.__v10.net; window.__cortes = 0; let was = true; setInterval(() => { const all = n.state.players.every((x) => x.connected); if (!all && was) window.__cortes++; was = all; }, 100); });
  const c0 = srv ? cpu(srv.pid) : 0, t1 = Date.now();
  await host.click('.lobby .main');
  let last = 0;
  for (;;) {
    await sleep(2000);
    const s = await st(ana, () => ({ phase: window.__v10.net.state.phase, lap: Math.max(...window.__v10.net.standings.map((r) => r.lap), 0) }));
    if (s.lap !== last) { last = s.lap; console.log(`vuelta ${last}, ${((Date.now() - t1) / 1000).toFixed(0)} s`); if (last === 2) await ana.screenshot({ path: `${out}/carrera.jpg`, type: 'jpeg', quality: 88 }); }
    if (s.phase === 'results') break;
    if (Date.now() - t1 > (Number(laps) * 130 + 120) * 1000) { check('la carrera termina', false); break; }
  }
  const secs = (Date.now() - t1) / 1000;
  if (srv) console.log(`servidor: ${(((cpu(srv.pid) - c0) / secs) * 100).toFixed(1)} % de un núcleo, ${(Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${srv.pid}/status`, 'utf8'))[1]) / 1024).toFixed(0)} MB`);
  await sleep(2500);
  const res = await Promise.all(ps.map((p) => st(p, () => ({ rows: window.__v10.net.state.results?.map((r) => [r.name, r.time, r.laps, r.penalty]), cortes: window.__cortes, podio: !!window.__v10.podium, tabla: [...document.querySelectorAll('.lobby.podium td b')].map((b) => b.textContent) }))));
  const rows = res[0].rows;
  console.log(rows.map((r, i) => `${i + 1}. ${r[0]} ${r[1]?.toFixed(3)} (${r[2]} v)`).join('  '));
  check('nadie se desconecta', res.every((r) => r.cortes === 0), res.map((r) => r.cortes).join());
  check('los 10 terminan', rows.length === 4 + Number(bots) && rows.every((r) => r[1] !== null));
  check('mismo resultado en los cuatro', res.every((r) => JSON.stringify(r.rows) === JSON.stringify(rows)));
  // Los doblados acaban con menos vueltas: se ordena por vueltas y después por tiempo
  check('orden correcto', rows.every((r, i) => !i || rows[i - 1][2] > r[2] || (rows[i - 1][2] === r[2] && rows[i - 1][1] <= r[1])));
  check('podio 3D y tabla en ese orden', res.every((r) => r.podio && r.tabla.join() === rows.map((x) => x[0]).join()));
  check('fuegos artificiales y confeti en el podio', await st(ana, () => window.__v10.park.group.children.at(-1).visible));
  await ana.setViewportSize({ width: 1280, height: 720 }); await sleep(1500);
  await ana.screenshot({ path: `${out}/podio.jpg`, type: 'jpeg', quality: 90 });
  await host.click('.lobby.show .main'); await sleep(1500);
  check('vuelta a la sala, sin el podio', (await Promise.all(ps.map((p) => st(p, () => window.__v10.net.state.phase === 'lobby' && !window.__v10.podium && !window.__v10.park.group.children.at(-1).visible)))).every(Boolean));
  check('sin errores en las páginas', !errs.length, errs.join(' | '));
  fs.writeFileSync(`${out}/informe-final.json`, JSON.stringify({ servidor: where, vueltas: Number(laps), bots: Number(bots), checks, resultado: rows, log: log.join('').trim().split('\n') }, null, 2));
  for (const b of browsers) await b.close();
  const ok = checks.every((c) => c[1]); console.log('salida', ok ? 0 : 1); process.exit(ok ? 0 : 1);
})().catch((e) => { console.log('MAL  ', e.message, '\nsalida 1'); process.exit(1); });
