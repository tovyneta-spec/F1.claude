// Photobooth de la fase 4: capturas del coche con la cuadrícula de referencia.
// Uso: node tools/photobooth/photobooth.cjs <carpeta> [escala] [vistas separadas por comas] [extra de la URL]
// Necesita la web compilada (npm run build).
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const out = path.resolve(process.argv[2] || 'photobooth-out');
const scale = Number(process.argv[3] || 1);
const views = (process.argv[4] || 'perfil,frente,planta,tres-cuartos,cockpit,galeria').split(',');
const extra = process.argv[5] || '';
const PORT = 8793;
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const srv = spawn('npx', ['tsx', 'apps/server/src/index.ts'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const stop = () => { try { process.kill(-srv.pid, 'SIGTERM'); } catch {} };
  process.on('exit', stop);
  let log = '';
  srv.stdout.on('data', (d) => (log += d));
  for (let i = 0; i < 100 && !log.includes('servidor en'); i++) await sleep(100);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: scale });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  for (const [i, v] of views.entries()) {
    await page.goto(`http://localhost:${PORT}/photobooth.html?vista=${v}${extra}`);
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
    await sleep(500);
    const file = `${out}/${i + 1}-${v}.png`;
    await page.screenshot({ path: file });
    console.log('captura', file);
  }
  if (errors.length) console.log('errores en la página:', errors);
  await browser.close();
  stop();
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
