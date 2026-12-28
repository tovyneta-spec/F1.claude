import { describe, expect, test } from 'vitest';
import { Vehicle, NO_AIDS, ALL_AIDS, KeyboardFilter, type Surface, type SurfaceSample, type VehicleInput } from '@v10/physics';
import { V3 } from '@v10/shared';
import { carConfig } from '../../config/car.config';
import { DT, flat, newCar } from './harness';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

class Slope implements Surface {
  constructor(private grade: number) {}
  sample(_x: number, z: number, o: SurfaceSample) {
    o.height = z * this.grade;
    o.normal.set(0, 1, -this.grade).normalize();
    o.material = 'asphalt';
  }
}

describe('estabilidad numérica', () => {
  test('parado 10 s: sin deriva ni vibración', () => {
    const car = newCar();
    const p0 = car.pos.clone();
    const inp: VehicleInput = { steer: 0, throttle: 0, brake: 0 };
    for (let i = 0; i < 1200; i++) car.step(DT, inp, flat);
    expect(car.pos.clone().sub(p0).len()).toBeLessThan(0.01);
    expect(car.vel.len()).toBeLessThan(0.005);
    expect(car.angVel.len()).toBeLessThan(0.005);
  });

  test('freno pisado en rampa del 15 %: no se desliza', () => {
    const s = new Slope(0.15);
    const car = new Vehicle(carConfig);
    car.aids = { ...ALL_AIDS };
    car.allowReverse = false;
    car.reset(0, 0, 0, s);
    const inp: VehicleInput = { steer: 0, throttle: 0, brake: 1 };
    for (let i = 0; i < 240; i++) car.step(DT, inp, s);
    const p0 = car.pos.clone();
    for (let i = 0; i < 600; i++) car.step(DT, inp, s);
    expect(car.pos.clone().sub(p0).len()).toBeLessThan(0.05);
  });

  test('arrancada suave con poco gas: progresiva y sin valores no finitos', () => {
    const car = newCar();
    const inp: VehicleInput = { steer: 0, throttle: 0.15, brake: 0 };
    let maxK = 0;
    for (let i = 0; i < 600; i++) {
      car.step(DT, inp, flat);
      for (const w of car.wheels) maxK = Math.max(maxK, Math.abs(w.slipRatio));
      expect(Number.isFinite(car.pos.x + car.pos.y + car.pos.z)).toBe(true);
    }
    expect(car.telemetry.speed).toBeGreaterThan(5);
    expect(maxK).toBeLessThan(0.3);
  });

  test('sin ayudas el coche es exigente: a fondo en 1.ª patina', () => {
    const car = newCar(NO_AIDS);
    const inp: VehicleInput = { steer: 0, throttle: 1, brake: 0 };
    let maxK = 0;
    for (let i = 0; i < 240; i++) { car.step(DT, inp, flat); maxK = Math.max(maxK, car.wheels[2].slipRatio); }
    expect(maxK).toBeGreaterThan(0.4);
  });

  test('sin ABS, frenar a fondo a 200 km/h bloquea ruedas', () => {
    const car = newCar(NO_AIDS, 200 / 3.6);
    const inp: VehicleInput = { steer: 0, throttle: 0, brake: 1 };
    let minK = 0;
    for (let i = 0; i < 120; i++) { car.step(DT, inp, flat); for (const w of car.wheels) minK = Math.min(minK, w.slipRatio); }
    expect(minK).toBeLessThan(-0.5);
  });

  test('eslalon brusco a 150 km/h con todas las ayudas: no se descontrola', () => {
    const car = newCar(ALL_AIDS, 150 / 3.6);
    const inp: VehicleInput = { steer: 0, throttle: 0.6, brake: 0 };
    for (let i = 0; i < 1200; i++) {
      inp.steer = Math.sin(i * DT * 2.5) > 0 ? 0.35 : -0.35;
      car.step(DT, inp, flat);
      expect(Number.isFinite(car.pos.x)).toBe(true);
    }
    const up = car.quat.rotate(new V3(0, 1, 0));
    expect(up.y).toBeGreaterThan(0.95); // sigue sobre sus ruedas
  });
});

describe('teclado', () => {
  test('dirección progresiva: menos ángulo a más velocidad y retorno al centro', () => {
    const k = new KeyboardFilter(carConfig.keyboard);
    const out: VehicleInput = { steer: 0, throttle: 0, brake: 0 };
    const keys = { left: true, right: false, throttle: false, brake: false };
    for (let i = 0; i < 240; i++) k.update(DT, keys, 0, out);
    expect(out.steer).toBeCloseTo(1, 2);
    k.reset();
    for (let i = 0; i < 240; i++) k.update(DT, keys, 300 / 3.6, out);
    expect(out.steer).toBeLessThanOrEqual(0.14);
    keys.left = false;
    for (let i = 0; i < 120; i++) k.update(DT, keys, 300 / 3.6, out);
    expect(out.steer).toBe(0);
  });
  test('acelerador con rampa (no todo o nada)', () => {
    const k = new KeyboardFilter(carConfig.keyboard);
    const out: VehicleInput = { steer: 0, throttle: 0, brake: 0 };
    k.update(DT, { left: false, right: false, throttle: true, brake: false }, 0, out);
    expect(out.throttle).toBeGreaterThan(0);
    expect(out.throttle).toBeLessThan(0.1);
  });
});

describe('arquitectura', () => {
  test('física y pista no dependen de Three.js ni del navegador', () => {
    const roots = ['packages/physics/src', 'packages/track/src', 'packages/shared/src'];
    const bad = /from ['"]three|\bwindow\.|\bdocument\.|requestAnimationFrame|performance\.now|apps\/client/;
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);
    let n = 0;
    for (const r of roots) {
      for (const f of walk(r)) {
        expect(bad.test(readFileSync(f, 'utf8')), f).toBe(false);
        n++;
      }
    }
    expect(n).toBeGreaterThan(15);
    // El servidor no usa nada del cliente ni de Three.js
    for (const f of walk('apps/server/src')) expect(/from ['"](three|[^'"]*client)/.test(readFileSync(f, 'utf8')), f).toBe(false);
  });
});

describe('matemáticas', () => {
  test('fromBasis reproduce la base', async () => {
    const { Quat } = await import('@v10/shared');
    const n = new V3(0.1, 1, -0.2).normalize();
    const f = new V3(0.3, 0, 1).projectOnPlane(n).normalize();
    const l = new V3().crossVectors(n, f);
    const q = Quat.fromBasis(l, n, f);
    const z = q.rotate(new V3(0, 0, 1)), y = q.rotate(new V3(0, 1, 0));
    expect(z.clone().sub(f).len()).toBeLessThan(1e-9);
    expect(y.clone().sub(n).len()).toBeLessThan(1e-9);
  });
});
