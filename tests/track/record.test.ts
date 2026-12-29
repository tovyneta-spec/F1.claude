import { expect, test } from 'vitest';
import { createTestTrack, LapTimer } from '@v10/track';

const track = createTestTrack(), L = track.length, dt = 1 / 120;
function drive(timer: LapTimer, v: number, from: number, t0: number, seconds: number) {
  let t = t0, s = from;
  while (t < t0 + seconds) { t += dt; s = (s + v * dt) % L; timer.update(s, t, false); }
  return { s, t };
}

test('el récord guardado sobrevive a otra sesión, con su delta', () => {
  const a = new LapTimer(track);
  drive(a, 50, L - 20, 0, 0.4 + L / 50 + 0.1);
  const saved = JSON.parse(JSON.stringify(a.exportBest()));
  const b = new LapTimer(track);
  expect(b.importBest(saved)).toBe(true);
  expect(b.best!.time).toBe(a.best!.time);
  const { s, t } = drive(b, 55, L - 20, 0, 10);
  expect(b.delta(s, t)!).toBeCloseTo(s / 55 - s / 50, 1);
  // Uno dañado o de otra pista no se acepta
  expect(new LapTimer(track).importBest({ ...saved, trace: [1, 2] })).toBe(false);
});

test('reiniciar abandona la vuelta: no cuenta y el crono arranca en la siguiente línea', () => {
  const timer = new LapTimer(track);
  drive(timer, 50, L - 20, 0, 10);
  timer.abort();
  expect(timer.current(10)).toBe(0);
  drive(timer, 50, L - 350, 10, 7 + L / 50 + 0.1);
  expect(timer.laps.length).toBe(1);
  expect(timer.laps[0].time).toBeCloseTo(L / 50, 1);
});
