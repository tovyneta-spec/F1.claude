// Prueba E2E de la fase 17: elegir provincia en el menú y en la sala, todo por la interfaz. Uso: node tools/e2e/circuito.cjs <salida>
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path');
const out = path.resolve(process.argv[2] || 'e2e-out'), PORT = 8806, URL0 = `http://localhost:${PORT}/`;
fs.mkdirSync(out, { recursive: true });
(async () => {
  const errors = [], checks = {}, check = (k, v) => { checks[k] = !!v; console.log(v ? 'bien ' : 'MAL  ', k); };
  const srv = spawn('npx', ['tsx', 'apps/server/src/index.ts'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'], detached: true });
  process.on('exit', () => { try { process.kill(-srv.pid, 'SIGTERM'); } catch {} });
  const log = []; await new Promise((r) => srv.stdout.on('data', (d) => { log.push(String(d)); if (String(d).includes('servidor en')) r(); }));
  const launch = async (name) => {
    const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); p.loads = 0; p.on('load', () => p.loads++);
    return p;
  };
  const T = (p, f, a = null, ms = 60000) => p.waitForFunction(f, a, { timeout: ms, polling: 150 }).then(() => true, () => false);
  const on = (p, n) => T(p, (x) => window.__v10?.track.meta.name === x && !document.querySelector('#splash'), n);
  const click = (p, s) => p.evaluate((q) => document.querySelector(q).dispatchEvent(new MouseEvent('click', { bubbles: true })), s);

  // Menú: mapa → Toledo
  const ana = await launch('Ana');
  await ana.goto(`${URL0}?calidad=baja&nombre=Ana`);
  check('sin elegir nada, empieza en Madrid', await on(ana, 'Madrid'));
  // Quien tenía Sierra 125 guardado pasa a Madrid
  await ana.evaluate(() => localStorage.setItem('v10club.ajustes.v1', JSON.stringify({ track: 'sierra' }))); await ana.reload();
  check('Sierra 125 guardado pasa a Madrid', await on(ana, 'Madrid'));
  check('Sierra 125 no está en el selector', await ana.evaluate(() => { document.querySelector('.go.circuit').click(); const n = document.querySelectorAll('.picker .tracks [data-id]').length, s = !!document.querySelector('.picker [data-id="sierra"]'); document.querySelector('.picker .close').click(); return n === 52 && !s; }));
  await ana.screenshot({ path: `${out}/1-menu.jpg`, type: 'jpeg', quality: 90 });
  // Un récord guardado en Toledo tiene que verse en el selector, y solo ahí
  await ana.evaluate(() => localStorage.setItem('v10club.record.Toledo.5100.v1', JSON.stringify({ best: { time: 92.5 }, ghost: null })));
  await ana.click('.go.circuit'); await ana.waitForTimeout(500);
  await ana.click('.picker .spain [data-id="toledo"]');
  check('ficha de Toledo con su récord', await ana.evaluate(() => /Toledo/.test(document.querySelector('.picker .sheet').textContent) && /1:32\.500/.test(document.querySelector('.picker .sheet').textContent)));
  await ana.screenshot({ path: `${out}/2-selector.jpg`, type: 'jpeg', quality: 92 });
  await ana.keyboard.press('Escape');
  check('Escape cierra el selector', await ana.evaluate(() => !document.querySelector('.picker').classList.contains('show')));
  await ana.click('.go.circuit'); await ana.click('.picker .tracks [data-id="toledo"]'); await ana.click('.picker .main');
  check('carga Toledo', await on(ana, 'Toledo'));
  check('el menú sigue abierto y lo recuerda', await ana.evaluate(() => /Toledo/.test(document.querySelector('.menu.show .go.circuit').textContent)));
  await ana.waitForTimeout(600); await ana.screenshot({ path: `${out}/3-menu-toledo.jpg`, type: 'jpeg', quality: 90 });

  // Sala nueva: con Toledo. Bea entra por el enlace y carga Toledo a la primera
  await ana.click('.go.create');
  check('la sala nueva es en Toledo', await T(ana, () => window.__v10?.net?.state?.options.track === 'toledo') && await on(ana, 'Toledo'));
  const bea = await launch('Bea');
  await bea.goto(ana.url().replace('nombre=Ana', 'nombre=Bea'));
  check('Bea carga Toledo', await T(bea, () => window.__v10?.net?.me) && await on(bea, 'Toledo'));
  check('sin recargar dos veces', bea.loads === 1);
  check('Bea no puede cambiarlo', await bea.evaluate(() => document.querySelector('.lobby .circuit').disabled));
  await click(bea, '.lobby .main');
  await T(ana, () => window.__v10.net.state.players.find((p) => p.name === 'Bea')?.ready);

  // El anfitrión elige Asturias: recargan los dos, con su sitio y su puesto
  const ids = [await ana.evaluate(() => window.__v10.net.myId), await bea.evaluate(() => window.__v10.net.myId)];
  await ana.click('.lobby .circuit'); await ana.click('.picker .tracks [data-id="asturias"]'); await ana.click('.picker .main');
  const both = await Promise.all([ana, bea].map(async (p) => (await on(p, 'Asturias')) && T(p, () => window.__v10.net?.state?.players.every((x) => !x.loading && x.connected))));
  check('los dos cargan Asturias', both.every(Boolean));
  console.log(JSON.stringify({ ids, ahora: [await ana.evaluate(() => [window.__v10.net.myId, window.__v10.net.state.hostId]), await bea.evaluate(() => window.__v10.net.myId)] }));
  check('mismos números y mismo anfitrión', (await ana.evaluate(() => window.__v10.net.myId)) === ids[0] && (await bea.evaluate(() => window.__v10.net.myId)) === ids[1] && await ana.evaluate(() => window.__v10.net.isHost));
  check('Bea tiene que volver a decir que está lista', await ana.evaluate(() => document.querySelector('.lobby .main').disabled));
  for (let k = 0; k < 3; k++) { await click(ana, '[data-bots="1"]'); await ana.waitForTimeout(150); }
  await ana.waitForTimeout(500); await ana.screenshot({ path: `${out}/4-sala.jpg`, type: 'jpeg', quality: 90 });
  await click(bea, '.lobby .main');
  await T(ana, () => !document.querySelector('.lobby .main').disabled);
  await click(ana, '.lobby .main');
  await Promise.all([T(ana, () => window.__v10.net.state.start), T(bea, () => window.__v10.net.state.start)]);
  await T(bea, () => window.__v10.net.clock.now() > window.__v10.net.state.start.offAt + 9000);
  const seen = await bea.evaluate(() => { const v = window.__v10, q = { i: 0, s: 0, d: 0, dist: 0 }; return [...v.remotes.remotes].filter(([id]) => v.net.players.get(id).bot).map(([, r]) => { v.track.project(r.sample.pos.x, r.sample.pos.z, q); return { s: Math.round(q.s), d: +q.d.toFixed(1), kmh: Math.round(r.sample.vel.len() * 3.6) }; }); });
  console.log('bots vistos por Bea:', JSON.stringify(seen));
  check('los bots corren por Asturias', seen.length === 3 && seen.every((x) => Math.abs(x.d) < 9) && seen.some((x) => x.kmh > 60));
  check('la clasificación del servidor cuenta en ese circuito', await bea.evaluate(() => window.__v10.net.standings.length === 5));
  await bea.screenshot({ path: `${out}/5-carrera.jpg`, type: 'jpeg', quality: 88 });
  check('sin errores', !errors.length); if (errors.length) console.log(errors);
  if (Object.values(checks).includes(false)) console.log(log.join('').trim());
  process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
