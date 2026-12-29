import { expect, test } from 'vitest';
import { V3, Quat } from '@v10/shared';
import { createSierra, gridSpot, Race } from '@v10/track';

const track = createSierra(), L = track.length, WHEELS: [number, number][] = [[0.8, 1.8], [-0.8, 1.8], [0.8, -1.8], [-0.8, -1.8]];
const grid = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, s: gridSpot(track, i).s }));
/** Lleva un coche por la pista a velocidad v desde `from` metros, con desvío lateral d(s). */
function run(r: Race, id: number, s0: number, v: number, t0: number, t1: number, d: (s: number) => number = () => 0) {
  for (let t = t0; t < t1; t += 1 / 30) {
    const s = (((s0 + v * (t - t0)) % L) + L) % L, p = track.pointAt(s, d(s));
    r.update(id, p.pos, new Quat(0, Math.sin(p.yaw / 2), 0, Math.cos(p.yaw / 2)), t);
  }
}

test('vueltas, meta, doblados y orden final', () => {
  const g = grid(3), r = new Race(track, g, 3, 100, WHEELS);
  // Mezclados en el tiempo: el rápido dobla al lento
  for (let t = 100; t < 500; t += 5) [90, 80, 45].forEach((v, i) => run(r, i + 1, g[i].s + v * (t - 100), v, t, t + 5));
  const st = r.standings();
  expect(st.map((x) => x.id)).toEqual([1, 2, 3]);
  expect(st[2].lapsDown).toBeGreaterThanOrEqual(1);
  expect(r.over(500)).toBe(true);
  const res = r.results((id) => ({ name: `P${id}`, livery: 0 }));
  expect(res[0].time!).toBeCloseTo((3 * L + L - g[0].s) / 90, 1);
  expect(res[0].best!).toBeCloseTo(L / 90, 1);
  expect(res[2].laps).toBeLessThan(3); // acaba al pasar por meta tras el ganador
  expect(res[2].time).not.toBeNull();
});

test('ni teletransportes ni vueltas fantasma', () => {
  const g = grid(1), r = new Race(track, g, 5, 0, WHEELS);
  run(r, 1, g[0].s, 50, 0.01, 4);
  // Adelante y atrás sobre la meta diez veces: sigue en la vuelta 1
  for (let k = 0; k < 10; k++) { run(r, 1, L - 5, 20, 5 + k * 2, 5.5 + k * 2); run(r, 1, 5, -20, 6 + k * 2, 6.5 + k * 2); }
  expect(r.standings()[0].lap).toBe(1);
  // Aparece a media vuelta: no cuenta
  const p = track.pointAt(L / 2);
  r.update(1, p.pos, new Quat(), 30);
  run(r, 1, L - 5, 20, 30.1, 31);
  expect(r.standings()[0].lap).toBe(1);
});

test('atajar en la Terraza suma 3 s y puede costar el puesto', () => {
  const z = track.meta.cutZones![1], g = grid(2), r = new Race(track, g, 1, 0, WHEELS, [20, 20]);
  const cut = (s: number) => (s > z.from + 30 && s < z.from + 60 ? track.width(track.indexAt(s), 1) + 4 : 0);
  // El 1 llega medio segundo antes, pero ha atajado
  run(r, 1, g[0].s, 80, 0.01, 90, cut);
  run(r, 2, g[1].s, 79.6, 0.01, 90);
  const res = r.results((id) => ({ name: `P${id}`, livery: 0 }));
  expect(res.map((x) => [x.id, x.penalty])).toEqual([[2, 0], [1, 3]]);
  void V3;
});
