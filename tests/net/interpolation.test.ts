/**
 * Coche remoto con red mala: un coche real da una vuelta con el piloto
 * automático; su estado se envía a 30 Hz por una red de dos tramos (cliente →
 * servidor → cliente) con 50 ms por tramo (100 ms de extremo a extremo),
 * ±10 ms y un 2 % de paquetes retrasados 200 ms en cada tramo (en orden, como
 * TCP). El receptor dibuja a 60 FPS. Se compara lo que dibuja con dónde está
 * de verdad el coche en ese mismo instante.
 */
import { expect, test } from 'vitest';
import { Vehicle, ALL_AIDS, type VehicleInput } from '@v10/physics';
import { SnapshotBuffer, newCarState, newRemoteSample, type CarState } from '@v10/shared';
import { createTestTrack, computeSpeedProfile, AutoPilot } from '@v10/track';
import { carConfig } from '../../config/car.config';

test('rival dibujado en el presente: error pequeño y sin saltos', () => {
  const track = createTestTrack();
  const car = new Vehicle(carConfig); car.aids = { ...ALL_AIDS };
  const g = track.pointAt(track.meta.gridStart); car.reset(g.pos.x, g.pos.z, g.yaw, track); car.setTyreTemp(95);
  const pilot = new AutoPilot(track, computeSpeedProfile(track, carConfig));
  const inp: VehicleInput = { steer: 0, throttle: 0, brake: 0 };
  const T0 = 1_000_000;
  const truth: number[][] = []; // [t, x, y, z]
  const sent: CarState[] = [];
  const DT = 1000 / 120;
  for (let k = 0; k < 120 * 85; k++) {
    pilot.update(car, inp); car.step(1 / 120, inp, track);
    const t = T0 + (k + 1) * DT;
    truth.push([t, car.pos.x, car.pos.y, car.pos.z]);
    if (k % 4 === 3) {
      const s = newCarState();
      Object.assign(s, { time: t, px: car.pos.x, py: car.pos.y, pz: car.pos.z, qx: car.quat.x, qy: car.quat.y, qz: car.quat.z, qw: car.quat.w, vx: car.vel.x, vy: car.vel.y, vz: car.vel.z, wx: car.angVel.x, wy: car.angVel.y, wz: car.angVel.z });
      sent.push(s);
    }
  }
  // Red: dos tramos (cliente→servidor, servidor→cliente), en orden (TCP)
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const hop = (times: number[]) => { let last = 0; return times.map((t) => (last = Math.max(last, t + 50 + (rnd() * 2 - 1) * 10 + (rnd() < 0.02 ? 200 : 0)))); };
  const arrive = hop(hop(sent.map((s) => s.time)));

  const buf = new SnapshotBuffer();
  const out = newRemoteSample();
  const errs: number[] = []; let maxJump = 0; let prev: { x: number; z: number; t: number } | null = null; let extra = 0, n = 0;
  let next = 0;
  const truthAt = (t: number) => {
    const i = Math.min(truth.length - 2, Math.max(0, Math.floor((t - T0) / DT) - 1));
    const a = truth[i], b = truth[i + 1]; const u = (t - a[0]) / (b[0] - a[0]);
    return [a[1] + (b[1] - a[1]) * u, a[3] + (b[3] - a[3]) * u];
  };
  for (let now = T0 + 500; now < T0 + 84_000; now += 1000 / 60) {
    while (next < sent.length && arrive[next] <= now) buf.push(sent[next], arrive[next]), next++;
    if (!buf.latest()) continue;
    const rt = buf.renderTime(now, 1000 / 60);
    buf.sample(rt, 1000 / 60, out);
    if (now < T0 + 3000) continue; // arranque: el retardo se está adaptando
    const [tx, tz] = truthAt(rt);
    errs.push(Math.hypot(out.pos.x - tx, out.pos.z - tz));
    n++; if (out.extrapolating) extra++;
    if (prev) {
      // Salto = desplazamiento por fotograma comparado con el real
      const [px, pz] = truthAt(prev.t);
      const real = Math.hypot(tx - px, tz - pz), shown = Math.hypot(out.pos.x - prev.x, out.pos.z - prev.z);
      maxJump = Math.max(maxJump, Math.abs(shown - real));
    }
    prev = { x: out.pos.x, z: out.pos.z, t: rt };
  }
  errs.sort((a, b) => a - b);
  const p50 = errs[Math.floor(errs.length * 0.5)], p95 = errs[Math.floor(errs.length * 0.95)], max = errs[errs.length - 1];
  console.log(`Rival con 100 ms + 2 % (dibujado en el presente): error mediano ${(p50 * 100).toFixed(1)} cm · p95 ${(p95 * 100).toFixed(1)} cm · máx ${max.toFixed(2)} m · extrapolado ${(100 * extra / n).toFixed(1)} % · retardo ${buf.delay.toFixed(0)} ms · salto máx/fotograma ${(maxJump * 100).toFixed(1)} cm`);
  expect(p50).toBeLessThan(0.25);
  expect(p95).toBeLessThan(1.5);
  expect(max).toBeLessThan(4);
  expect(maxJump).toBeLessThan(0.6);
});

test('recolocación (volver a pista): el rival salta al sitio nuevo, sin deslizarse', () => {
  const buf = new SnapshotBuffer();
  const out = newRemoteSample();
  const mk = (t: number, z: number, flags: number) => { const s = newCarState(); Object.assign(s, { time: t, pz: z, vz: 50, flags }); return s; };
  for (let k = 0; k < 10; k++) { buf.push(mk(1000 + k * 33, k * 1.65, 0), 1100 + k * 33); buf.sample(1100 + k * 33, 33, out); }
  buf.push(mk(1000 + 10 * 33, 500, 1), 1100 + 10 * 33); // recolocado 500 m más allá
  buf.sample(1100 + 10 * 33, 16, out);
  expect(buf.teleports).toBe(1);
  expect(Math.abs(out.pos.z - 500)).toBeLessThan(6); // en el sitio nuevo (más la extrapolación de 100 ms)
});
