// Fase 6: HUD, las cinco cámaras, sonido (niveles medidos a la salida) y contrarreloj.
// Uso: node tools/screens/fase6.cjs URL_BASE CARPETA [calidad] [cámaras separadas por comas]
const { chromium } = require('playwright');
(async () => {
  const [base, out, q = 'media', cams = 'chase,onboard,nose,cockpit,tv'] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(`${base}/?auto=1&calidad=${q}`, { waitUntil: 'commit' });
  await p.waitForFunction(() => window.__v10, null, { timeout: 200000 });
  await p.mouse.click(800, 300);
  await p.waitForFunction(() => window.__v10.audio.ctx, null, { timeout: 30000 });
  await p.evaluate(() => { window.__tap = window.__v10.audio.tap(); });
  const sound = () => p.evaluate(() => {
    const a = window.__tap, x = new Float32Array(a.fftSize), f = new Float32Array(a.frequencyBinCount); a.getFloatTimeDomainData(x); a.getFloatFrequencyData(f);
    let k = 0; for (let i = 40; i < f.length; i++) if (f[i] > f[k] || !k) k = i;
    const t = window.__v10.car.telemetry;
    return { rms: +Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length).toFixed(3), pico: Math.round((k * a.context.sampleRate) / a.fftSize), encendido: Math.round((t.rpm / 60) * 5), kmh: Math.round(t.speed * 3.6), ...window.__v10.audio.levels() };
  });
  await p.waitForTimeout(6000);
  for (const m of cams.split(',')) {
    await p.evaluate((mode) => window.__v10.rig.set(mode), m);
    await p.waitForTimeout(3500);
    await p.screenshot({ path: `${out}/cam-${m}.jpg`, type: 'jpeg', quality: 88 });
    console.log(m, JSON.stringify(await sound()));
  }
  console.log('errores:', errs.join(' | ') || 'ninguno');
  await b.close();
})();
