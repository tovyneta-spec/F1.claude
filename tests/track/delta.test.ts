import { expect, test } from 'vitest';
import { createTestTrack, LapTimer } from '@v10/track';

test('delta en vivo frente a la mejor vuelta (pantalla del volante)', () => {
  const track = createTestTrack();
  const L = track.length;
  const timer = new LapTimer(track);
  let t = 0, s = L - 20;
  const dt = 1 / 120;
  const run = (v: number, until: number) => { while (t < until) { t += dt; s = (s + v * dt) % L; timer.update(s, t, false); } };
  // Primera línea, vuelta a 50 m/s (la de referencia), y media vuelta a 55 m/s
  const lap1 = L / 50;
  run(50, 20 / 50 + lap1 + 0.001);
  expect(timer.best).not.toBeNull();
  expect(timer.best!.time).toBeCloseTo(lap1, 1);
  expect(timer.delta(s, t)).toBeCloseTo(0, 1);
  const t0 = t, s0 = s;
  run(55, t0 + L / 2 / 55);
  const expected = (s - s0) / 55 - (s - s0) / 50;
  expect(timer.delta(s, t)!).toBeCloseTo(expected, 1);
  expect(timer.delta(s, t)!).toBeLessThan(-2);
});
