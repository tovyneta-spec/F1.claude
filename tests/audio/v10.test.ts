import { expect, test } from 'vitest';
import { V10Synth, firingHz } from '../../apps/client/src/audio/v10Synth';
import { energyAt, spectrumPeak } from '../../tools/audio/spectrum';

const SR = 48000;
function render(rpm: number, load: number, cut = false) {
  const s = new V10Synth(SR);
  Object.assign(s.input, { rpm, load, cut });
  const x = new Float32Array(SR * 1.5);
  for (let n = 0; n < x.length; n += 128) s.process(x.subarray(n, n + 128));
  return x.subarray(SR / 2);
}
const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);

test('a 19.000 rpm la frecuencia de encendido es 1.583 Hz', () => {
  expect(firingHz(19000)).toBeCloseTo(1583.3, 0);
});
test.each([6000, 12000, 18900])('el pico del espectro coincide con el encendido a %i rpm', (rpm) => {
  const f = firingHz(rpm);
  expect(Math.abs(spectrumPeak(render(rpm, 1), SR, f * 0.8, f * 1.2) - f)).toBeLessThanOrEqual(2);
});
test('no satura, no da NaN, y suena más y más brillante con carga', () => {
  const on = render(16000, 1), off = render(16000, 0);
  for (const v of on) { expect(Number.isFinite(v)).toBe(true); if (Math.abs(v) > 1) throw new Error(`satura: ${v}`); }
  expect(rms(on)).toBeGreaterThan(rms(off) * 1.4);
  const f = firingHz(16000), bright = (x: Float32Array) => energyAt(x, SR, f * 3) / rms(x);
  expect(bright(on)).toBeGreaterThan(bright(off));
}, 20000);
test('el corte del cambio baja el volumen', () => {
  expect(rms(render(17000, 1, true))).toBeLessThan(rms(render(17000, 1)) * 0.75);
});
