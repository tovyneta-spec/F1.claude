import { expect, test } from 'vitest';
import { ResolutionGovernor, guessQuality } from '../../apps/client/src/render/performance';
import { doppler } from '../../apps/client/src/audio/gameAudio';

test('resolución dinámica: baja si va lento, sube si sobra y no oscila', () => {
  const g = new ResolutionGovernor(1, 0.7, 1);
  for (let i = 0; i < 400; i++) g.frame(25);
  expect(g.scale).toBe(0.7);
  // Equipo que aguanta 60 FPS hasta el 85 % y no más
  let changes = 0;
  for (let i = 0; i < 60 * 180; i++) if (g.frame(g.scale > 0.85 ? 22 : 16.7)) changes++;
  expect(g.scale).toBeGreaterThanOrEqual(0.85);
  expect(changes).toBeLessThan(16);
  expect(g.frame(4000)).toBe(false); // pestaña oculta
});
test.each([
  ['ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', 'alta'], ['Apple GPU', 'alta'],
  ['ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)', 'baja'], ['ANGLE (Intel, Intel(R) Iris(R) Xe Graphics)', 'media'],
  ['ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)', 'alta'], ['ANGLE (AMD, AMD Radeon(TM) Graphics)', 'media'], ['Google SwiftShader', 'baja'],
])('calidad de partida: %s → %s', (gpu, q) => expect(guessQuality(gpu)).toBe(q));

test('Doppler: agudo al acercarse, grave al alejarse, neutro a la par', () => {
  const src = (vz: number) => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz, rpm: 1, load: 1 });
  expect(doppler(src(80), 0, 0, 100, 0, 0, 0)).toBeCloseTo(343 / 263, 3);
  expect(doppler(src(-80), 0, 0, 100, 0, 0, 0)).toBeCloseTo(343 / 423, 3);
  expect(doppler(src(80), 0, 0, 10, 0, 0, 80)).toBeCloseTo(1, 5);
});
