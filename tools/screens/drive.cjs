// Captura automática de la pista de pruebas: conduce con teclado simulado.
// Uso: node tools/screens/drive.cjs <url> <carpeta>
const { chromium } = require('playwright');
const url = process.argv[2] || 'http://localhost:5173/';
const out = process.argv[3] || '.';
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const logs = [];
  page.on('console', (m) => logs.push(m.type() + ': ' + m.text()));
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  await page.goto(url);
  await page.waitForTimeout(4000);
  const shot = async (name) => { await page.screenshot({ path: `${out}/${name}.png` }); console.log('shot', name); };
  await shot('01-parrilla');
  // Acelerar por la recta (el render por software va lento: el bucle limita a 12 pasos por frame)
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(9000);
  const st = await page.evaluate(() => { const c = window.__v10.car; return { v: c.telemetry.speed * 3.6, gear: c.gear, t: c.time }; });
  console.log('estado', JSON.stringify(st));
  await shot('02-recta');
  await page.keyboard.press('KeyT');
  await page.waitForTimeout(1500);
  await shot('03-telemetria');
  await page.keyboard.press('KeyT');
  await page.keyboard.press('KeyC');
  await page.waitForTimeout(800);
  await shot('04-onboard');
  await page.keyboard.press('KeyC');
  await page.waitForTimeout(800);
  await shot('05-cockpit');
  await page.keyboard.press('KeyC');
  await page.keyboard.up('ArrowUp');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  await shot('06-pausa');
  await page.keyboard.press('Escape');
  console.log(logs.slice(0, 15).join('\n'));
  await browser.close();
})();
