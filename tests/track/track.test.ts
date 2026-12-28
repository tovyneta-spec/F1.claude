import { describe, expect, test } from 'vitest';
import { createTestTrack } from '@v10/track';
import { newSample } from '@v10/physics';
import { driveLap } from './autodrive';

const track = createTestTrack();

describe('pista de pruebas', () => {
  test('cierra y tiene la longitud esperada', () => {
    expect(track.length).toBeGreaterThan(4500);
    expect(track.length).toBeLessThan(4800);
    const a = track.pointAt(0).pos, b = track.pointAt(track.length - 0.5).pos;
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(1.5);
  });
  test('materiales por distancia lateral', () => {
    const smp = newSample();
    const p = track.pointAt(500);
    track.sample(p.pos.x, p.pos.z, smp);
    expect(smp.material).toBe('asphalt');
    const g = track.pointAt(500, 12);
    track.sample(g.pos.x, g.pos.z, smp);
    expect(smp.material).toBe('grass');
  });
  test('la grava está fuera de la horquilla y el peralte inclina la normal', () => {
    const smp = newSample();
    // Horquilla: s ≈ 2000-2056, exterior a la derecha (giro a la izquierda)
    const p = track.pointAt(2028, -12);
    track.sample(p.pos.x, p.pos.z, smp);
    expect(smp.material).toBe('gravel');
    // Peraltada: buscar la muestra con más peralte
    let iMax = 0;
    for (let i = 0; i < track.n; i++) if (Math.abs(track.bank[i]) > Math.abs(track.bank[iMax])) iMax = i;
    expect(Math.abs(track.bank[iMax]) * 57.3).toBeGreaterThan(6);
    const c = track.pointAt(track.s[iMax]);
    track.sample(c.pos.x, c.pos.z, smp);
    expect(smp.normal.y).toBeLessThan(0.995);
  });
  test('una vuelta completa con piloto automático y todas las ayudas', () => {
    const t0 = performance.now();
    const r = driveLap(track);
    const ms = performance.now() - t0;
    const steps = r.time * 120;
    console.log(`Vuelta: ${r.time.toFixed(2)} s · punta ${r.maxSpeedKmh.toFixed(0)} km/h · desvío máx ${r.maxD.toFixed(1)} m · fuera ${r.offTrack.toFixed(1)} s · ${((ms / steps) * 1000).toFixed(1)} µs/paso`);
    expect(r.dist).toBeGreaterThan(track.length);
    expect(r.maxD).toBeLessThan(8);
    expect(r.time).toBeLessThan(140);
  });
});
