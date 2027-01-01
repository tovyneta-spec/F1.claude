/** Fase 16: los 52 circuitos con la silueta de las provincias. */
import { describe, expect, test } from 'vitest';
import { PROVINCES, computeRacingLine, computeSpeedProfile, createProvince, cutZoneIdealTimes, trackOutline, zoneTimes, type Projection } from '@v10/track';
import { carConfig } from '../../config/car.config';
import { driveLap } from './autodrive';

test('50 provincias, Ceuta y Melilla, sin repetir', () => {
  expect(new Set(PROVINCES.map((p) => p.id)).size).toBe(52);
  expect(PROVINCES.map((p) => Number(p.ine)).sort((a, b) => a - b)).toEqual(Array.from({ length: 52 }, (_, i) => i + 1));
  expect(() => createProvince('sierra')).toThrow();
});

test('los tiempos de atajo guardados son los que salen de la trazada ideal', () => {
  for (const id of ['madrid', 'toledo', 'ceuta']) {
    const t = createProvince(id), l = computeRacingLine(t), z = cutZoneIdealTimes(t, computeSpeedProfile(t, carConfig, 0.92, l), l.ds);
    expect(zoneTimes(id)!.length, id).toBe(z.length);
    z.forEach((v, k) => expect(zoneTimes(id)![k], `${id}: repite tools/provincias/zonas.ts`).toBeCloseTo(v, 2));
  }
});
test('siluetas del selector', () => { for (const id of ['sierra', 'madrid']) { const o = trackOutline(id); expect(o.d).toMatch(/^M/); expect(o.box[2]).toBeGreaterThan(100); } });

describe.each(PROVINCES.map((p) => [p.name, p.id]))('%s', (name, id) => {
  const track = createProvince(id), n = track.n, L = track.length, m = track.meta;
  test('geometría, recta de meta y barreras', () => {
    expect(Math.abs(L - 5100)).toBeLessThan(25);
    let turn = 0, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      turn += Math.atan2(track.tx[i] * track.tz[j] - track.tz[i] * track.tx[j], track.tx[i] * track.tx[j] + track.tz[i] * track.tz[j]);
      expect(Math.abs(track.curvature[i])).toBeLessThan(1 / 18);
      expect(Math.abs(track.slope[i])).toBeLessThan(0.07);
      x0 = Math.min(x0, track.px[i]); x1 = Math.max(x1, track.px[i]); z0 = Math.min(z0, track.pz[i]); z1 = Math.max(z1, track.pz[i]);
    }
    expect(Math.abs(Math.abs(turn) - 2 * Math.PI)).toBeLessThan(0.02); // una vuelta cerrada, sin cruces
    for (let s = L - 290; s < L + 190; s += 5) expect(Math.abs(track.curvature[track.indexAt(s % L)]), `recta en ${s - L}`).toBeLessThan(1 / 500);
    const c = m.corners!;
    expect(c.length).toBeGreaterThanOrEqual(4);
    c.forEach((q, k) => { expect(q.apex).toBeGreaterThanOrEqual(q.from); expect(q.to).toBeGreaterThanOrEqual(q.apex); if (k) expect(q.from).toBeGreaterThanOrEqual(c[k - 1].to); });
    for (const [a, b] of m.drsZones) expect(((b - a) % L + L) % L).toBeGreaterThan(100);
    // Las barreras de un tramo no invaden otro
    const pr: Projection = { i: 0, s: 0, d: 0, dist: 0 };
    let min = Infinity;
    for (let i = 0; i < n; i += 5) for (const [side, b] of [[1, track.barrierL[i]], [-1, track.barrierR[i]]]) {
      track.project(track.px[i] + track.tz[i] * side * b, track.pz[i] - track.tx[i] * side * b, pr);
      let ds = Math.abs(pr.s - track.s[i]); ds = Math.min(ds, L - ds);
      if (ds > 150) min = Math.min(min, pr.dist - track.maxEdge(pr.i));
    }
    expect(min).toBeGreaterThan(0);
  });
  test('una vuelta completa sin salirse', () => {
    const r = driveLap(track, undefined, 200, true);
    console.log(`${name.padEnd(14)} ${r.time.toFixed(1)} s · ${r.maxSpeedKmh.toFixed(0)} km/h · ${m.corners!.length} curvas · fuera ${r.offTrack.toFixed(2)} s · DRS ${m.drsZones.length} · atajos ${m.cutZones!.length}`);
    expect(r.dist).toBeGreaterThan(L);
    expect(r.offTrack).toBeLessThan(0.2); // el piloto simple se abre unos centímetros en alguna curva rápida
  });
});
