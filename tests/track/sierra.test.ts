/** Circuito Sierra 125: geometría del plano, trazada, barreras y atajos. */
import { describe, expect, test } from 'vitest';
import { Vehicle, type VehicleInput } from '@v10/physics';
import { V3 } from '@v10/shared';
import { createSierra, computeRacingLine, computeSpeedProfile, cutZoneIdealTimes, CUT_PENALTY, LapTimer, type Projection } from '@v10/track';
import { carConfig } from '../../config/car.config';
import { driveLap } from './autodrive';

const track = createSierra();
const n = track.n;
const line = computeRacingLine(track);
const vLine = computeSpeedProfile(track, carConfig, 0.92, line);
const vAxis = computeSpeedProfile(track, carConfig, 0.92);

describe('geometría', () => {
  test('5,1 km, cerrado y sin quiebros', () => {
    expect(track.length).toBeGreaterThan(5050);
    expect(track.length).toBeLessThan(5150);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      expect(Math.hypot(track.px[j] - track.px[i], track.pz[j] - track.pz[i])).toBeLessThan(1.6);
      expect(track.tx[i] * track.tx[j] + track.tz[i] * track.tz[j]).toBeGreaterThan(0.99);
      expect(Math.abs(track.py[j] - track.py[i])).toBeLessThan(0.1);
    }
  });

  test('sentido horario: el giro total es de −360°', () => {
    let a = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      a += Math.atan2(track.tx[i] * track.tz[j] - track.tz[i] * track.tx[j], track.tx[i] * track.tx[j] + track.tz[i] * track.tz[j]);
    }
    expect(Math.abs(Math.abs(a) - 2 * Math.PI)).toBeLessThan(0.01);
    // Visto desde arriba (+X izquierda, +Z arriba en el plano) girar a la derecha es horario
    let right = 0;
    for (let i = 0; i < n; i++) right += track.curvature[i] < 0 ? 1 : -1;
    expect(right).toBeGreaterThan(0);
  });

  test('18 curvas T1–T18 en orden y sin solaparse; radio mínimo 20 m', () => {
    const c = track.meta.corners!;
    expect(c.map((x) => x.name)).toEqual(Array.from({ length: 18 }, (_, k) => `T${k + 1}`));
    for (let k = 0; k < 18; k++) {
      expect(c[k].apex).toBeGreaterThanOrEqual(c[k].from);
      expect(c[k].apex).toBeLessThanOrEqual(c[k].to);
      if (k) expect(c[k].from).toBeGreaterThanOrEqual(c[k - 1].to);
    }
    for (const k of track.curvature) expect(Math.abs(k)).toBeLessThan(1 / 19);
  });

  test('ningún tramo se cruza con otro ni sus barreras lo invaden', () => {
    const pr: Projection = { i: 0, s: 0, d: 0, dist: 0 };
    let min = Infinity;
    for (let i = 0; i < n; i += 5) {
      for (const [side, b] of [[1, track.barrierL[i]], [-1, track.barrierR[i]]]) {
        const x = track.px[i] + track.tz[i] * side * b, z = track.pz[i] - track.tx[i] * side * b;
        track.project(x, z, pr);
        let ds = Math.abs(pr.s - track.s[i]); ds = Math.min(ds, track.length - ds);
        if (ds > 150) min = Math.min(min, pr.dist - track.maxEdge(pr.i));
      }
    }
    expect(min).toBeGreaterThan(0);
  });
});

describe('trazada ideal', () => {
  test('no sale de la pista y es más rápida que el eje', () => {
    let tL = 0, tA = 0;
    for (let i = 0; i < n; i++) {
      expect(Math.abs(line.offset[i])).toBeLessThan(track.width(i, line.offset[i]));
      tL += line.ds[i] / vLine[i];
      tA += (((track.s[(i + 1) % n] - track.s[i] + track.length) % track.length) || 1) / vAxis[i];
    }
    console.log(`Vuelta ideal: trazada ${tL.toFixed(1)} s · eje ${tA.toFixed(1)} s`);
    expect(tL).toBeLessThan(tA * 0.95);
  });

  test('cada curva se pasa en menos tiempo por la trazada que por el eje', () => {
    // Tiempo, no velocidad mínima: en T7 y T9 la trazada baja un 3-4 % más, pero gana tiempo en el conjunto
    for (const c of track.meta.corners!) {
      let a = 0, b = 0;
      for (let i = track.indexAt(c.from - 60); i <= track.indexAt(c.to + 60); i++) { a += line.ds[i] / vLine[i]; b += 1 / vAxis[i]; }
      expect(a, c.name).toBeLessThan(b);
    }
  });

  test('una vuelta con el piloto automático, sin salirse', () => {
    const r = driveLap(track, undefined, 400, true);
    console.log(`Sierra 125: ${r.time.toFixed(2)} s · punta ${r.maxSpeedKmh.toFixed(0)} km/h · fuera ${r.offTrack.toFixed(1)} s`);
    expect(r.dist).toBeGreaterThan(track.length);
    expect(r.offTrack).toBe(0);
    expect(r.time).toBeLessThan(125);
  });
});

/** Lanza el coche contra la barrera y mide el golpe. */
function crash(s: number, angDeg: number, speed: number) {
  const car = new Vehicle(carConfig);
  const p = track.pointAt(s);
  const yaw = p.yaw + (angDeg * Math.PI) / 180;
  car.reset(p.pos.x, p.pos.z, yaw, track);
  car.vel.set(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed);
  for (const w of car.wheels) w.omega = speed / carConfig.wheel.radius;
  const inp: VehicleInput = { steer: 0, throttle: 0, brake: 0 };
  const pr: Projection = { i: 0, s: 0, d: 0, dist: 0 };
  let impact = 0, pen = -Infinity, tilt = 0, peak = 0;
  for (let k = 0; k < 480; k++) {
    car.step(1 / 120, inp, track);
    impact = Math.max(impact, car.barrierImpact);
    peak = Math.max(peak, car.vel.len());
    track.project(car.pos.x, car.pos.z, pr);
    pen = Math.max(pen, pr.dist - (pr.d > 0 ? track.barrierL[pr.i] : track.barrierR[pr.i]));
    tilt = Math.max(tilt, 1 - car.quat.rotate(new V3(0, 1, 0)).y);
  }
  return { impact, pen, tilt, peak, v: car.vel.len() };
}

describe('barreras', () => {
  test('hormigón: rebota, conserva parte de la velocidad y no atraviesa', () => {
    const r = crash(300, 20, 75);
    expect(r.impact).toBeGreaterThan(15);
    expect(r.pen).toBeLessThan(0); // el centro del coche nunca llega al muro
    expect(r.v).toBeGreaterThan(20);
    expect(r.v).toBeLessThan(75);
    expect(r.peak).toBeLessThan(76); // el choque no da energía
    expect(r.tilt).toBeLessThan(0.05);
  });
  test('neumáticos: un golpe de frente a 250 km/h casi detiene el coche', () => {
    const r = crash(track.meta.corners![0].from - 30, 0, 70);
    expect(r.impact).toBeGreaterThan(10);
    expect(r.pen).toBeLessThan(0);
    expect(r.v).toBeLessThan(12);
    expect(r.tilt).toBeLessThan(0.05);
  });
});

describe('límites de pista y atajos', () => {
  const ideal = cutZoneIdealTimes(track, vLine, line.ds);
  const z = track.meta.cutZones![1];
  /** Recorre la vuelta a velocidad constante; en la zona, `zoneTime` segundos. */
  function lap(timer: LapTimer, t0: number, zoneTime: number, off: boolean) {
    let t = t0;
    for (let s = 1; s < track.length; s += 1) {
      const inZone = s >= z.from && s < z.to;
      t += inZone ? zoneTime / (z.to - z.from) : 1 / 50;
      timer.update(s, t, off && inZone);
    }
    return t;
  }
  function run(zoneTime: number, off: boolean, clean?: number) {
    const timer = new LapTimer(track, ideal);
    timer.update(track.length - 1, 0, false);
    let t = 0;
    if (clean) t = lap(timer, t, clean, false);
    t = lap(timer, t, zoneTime, off);
    timer.update(0.5, t + 0.02, false);
    return timer;
  }
  test('atajar más rápido que la referencia: +3 s y vuelta anulada', () => {
    const t = run(ideal[1] * 0.8, true);
    expect(t.last!.penalty).toBe(CUT_PENALTY);
    expect(t.last!.valid).toBe(false);
    expect(t.events.length).toBe(2);
  });
  test('salirse perdiendo tiempo: vuelta anulada, sin segundos', () => {
    const t = run(ideal[1] * 2, true);
    expect(t.last!.penalty).toBe(0);
    expect(t.last!.valid).toBe(false);
  });
  test('la referencia es tu mejor paso limpio', () => {
    expect(run(ideal[1] * 1.3, true, ideal[1] * 1.5).last!.penalty).toBe(CUT_PENALTY);
    expect(run(ideal[1] * 1.3, true, ideal[1] * 1.2).last!.penalty).toBe(0);
  });
  test('paso limpio: vuelta válida', () => {
    const t = run(ideal[1] * 0.8, false);
    expect(t.last!.valid).toBe(true);
    expect(t.last!.penalty).toBe(0);
  });
});
