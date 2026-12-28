import { afterEach, expect, test, vi } from 'vitest';
import { DelayQueue, parseNetSim } from '@v10/shared';

afterEach(() => vi.useRealTimers());

test('el simulador de red retrasa, mantiene el orden y retrasa ~2 % de los paquetes', () => {
  vi.useFakeTimers();
  let now = 0;
  const cfg = parseNetSim('100,15,2,200')!;
  const got: { i: number; at: number }[] = [];
  let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const q = new DelayQueue<number>(cfg, (i) => got.push({ i, at: now }), () => now, rnd);
  const N = 3000;
  for (let i = 0; i < N; i++) {
    q.push(i);
    now += 1000 / 30; vi.advanceTimersByTime(1000 / 30);
  }
  now += 1000; vi.advanceTimersByTime(1000);
  expect(got.length).toBe(N);
  expect(got.every((g, k) => g.i === k)).toBe(true); // en orden, sin pérdidas
  const lat = got.map((g) => g.at - (g.i * 1000) / 30);
  expect(Math.min(...lat)).toBeGreaterThanOrEqual(84);
  const late = lat.filter((l) => l > 250).length / N; // retrasados (y los que arrastran detrás)
  expect(late).toBeGreaterThan(0.02);
  expect(late).toBeLessThan(0.25);
  const sorted = [...lat].sort((a, b) => a - b);
  expect(sorted[Math.floor(N / 2)]).toBeGreaterThan(90);
  expect(sorted[Math.floor(N / 2)]).toBeLessThan(140);
});

test('sin configuración entrega al instante', () => {
  const got: number[] = [];
  new DelayQueue<number>(null, (i) => got.push(i)).push(1);
  expect(got).toEqual([1]);
});
