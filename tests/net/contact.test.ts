import { describe, expect, test } from 'vitest';
import { Vehicle, FlatSurface, carContact, RemoteContact, DEFAULT_CONTACT, ALL_AIDS, type VehicleInput } from '@v10/physics';
import { V3, Quat } from '@v10/shared';
import { carConfig } from '../../config/car.config';

const DT = 1 / 120;
const surf = new FlatSurface();
function mk(x: number, z: number, yaw: number, speed: number) {
  const c = new Vehicle(carConfig); c.aids = { ...ALL_AIDS }; c.reset(x, z, yaw, surf, speed); c.setTyreTemp(95);
  for (let i = 0; i < 24; i++) c.step(DT, { steer: 0, throttle: speed > 0 ? 0.3 : 0, brake: 0 }, surf); // asentar
  return c;
}

describe('contacto entre coches', () => {
  test('sin solape no hay fuerza; de lado a 2,5 m tampoco', () => {
    const a = { pos: new V3(0, 0.3, 0), quat: new Quat(), vel: new V3() };
    expect(carContact(a, { pos: new V3(2.5, 0.3, 0), quat: new Quat(), vel: new V3() }, 720, DT)).toBeNull();
    expect(carContact(a, { pos: new V3(0, 0.3, 6), quat: new Quat(), vel: new V3() }, 720, DT)).toBeNull();
    expect(carContact(a, { pos: new V3(0, 3, 0), quat: new Quat(), vel: new V3() }, 720, DT)).toBeNull(); // uno encima de otro: se ignora
  });

  test('al chocar, cada coche asume la mitad del cambio de velocidad (más un 20 % de rebote), en horizontal', () => {
    const a = { pos: new V3(0, 0.3, 0), quat: new Quat(), vel: new V3(0, 0, 30) };
    const b = { pos: new V3(0, 0.3, 5.0), quat: new Quat(), vel: new V3(0, 0, 0) }; // alcance por detrás a 108 km/h
    const ca = carContact(a, b, 720, DT)!, cb = carContact(b, a, 720, DT)!;
    expect(ca.dv.z).toBeCloseTo(-18, 5); // 30 · 1,2 / 2
    expect(cb.dv.z).toBeCloseTo(18, 5); // simétrico
    expect(ca.force.y).toBe(0);
    const side = carContact(a, { pos: new V3(1.6, 0.3, 0.5), quat: new Quat(), vel: new V3(0, 0, 30) }, 720, DT)!;
    expect(side.force.x).toBeLessThan(0); // b está a la izquierda (+X): a sale hacia la derecha
    expect(side.dv.len()).toBe(0); // sin velocidad relativa: solo el muelle, con tope
    expect(side.force.len()).toBeLessThanOrEqual(DEFAULT_CONTACT.maxForce + 1e-6);
  });

  test('alcance a 100 km/h contra un coche parado: empujón sin vuelo ni atravesar', () => {
    // Cada coche aplica la fuerza solo a sí mismo, viendo al otro con 100 ms de retraso (lo peor)
    const A = mk(0, 0, 0, 100 / 3.6), B = mk(0, 12, 0, 0);
    const hist: { a: V3; av: V3; aq: Quat; b: V3; bv: V3; bq: Quat }[] = [];
    const rcA = new RemoteContact(), rcB = new RemoteContact();
    let minGap = Infinity, maxVy = 0, maxRoll = 0, bPeak = 0, aAtPeak = 0;
    const inA: VehicleInput = { steer: 0, throttle: 0, brake: 0 }, inB: VehicleInput = { steer: 0, throttle: 0, brake: 0.3 };
    for (let i = 0; i < 360; i++) {
      hist.push({ a: A.pos.clone(), av: A.vel.clone(), aq: A.quat.clone(), b: B.pos.clone(), bv: B.vel.clone(), bq: B.quat.clone() });
      const old = hist[Math.max(0, hist.length - 1 - 12)];
      const t = i * DT * 1000;
      rcA.apply(A, { pos: old.b, quat: old.bq, vel: old.bv }, 720, DT, t, 100);
      rcB.apply(B, { pos: old.a, quat: old.aq, vel: old.av }, 720, DT, t, 100);
      A.step(DT, inA, surf); B.step(DT, inB, surf);
      minGap = Math.min(minGap, B.pos.z - A.pos.z);
      if (B.vel.len() > bPeak) { bPeak = B.vel.len(); aAtPeak = A.vel.len(); }
      maxVy = Math.max(maxVy, Math.abs(A.vel.y), Math.abs(B.vel.y));
      const upA = A.quat.rotate(new V3(0, 1, 0)), upB = B.quat.rotate(new V3(0, 1, 0));
      maxRoll = Math.max(maxRoll, Math.acos(Math.min(1, upA.y)), Math.acos(Math.min(1, upB.y)));
    }
    console.log(`Alcance a 100 km/h: distancia mínima entre centros ${minGap.toFixed(2)} m (huella 5,5 m) · |vy| máx ${maxVy.toFixed(2)} m/s · inclinación máx ${(maxRoll * 57.3).toFixed(1)}° · tras el golpe B sale a ${(bPeak * 3.6).toFixed(0)} km/h y A sigue a ${(aAtPeak * 3.6).toFixed(0)} km/h`);
    expect(minGap).toBeGreaterThan(2.0); // se meten algo (retardo + tope), no se atraviesan
    expect(B.pos.z).toBeGreaterThan(A.pos.z); // el de delante sigue delante
    expect(maxVy).toBeLessThan(1.0); // sin vuelos
    expect(maxRoll).toBeLessThan(0.2);
    // Inelástico con masas iguales: los dos acaban a ~mitad de velocidad (no uno parado y otro lanzado)
    expect(bPeak * 3.6).toBeGreaterThan(45);
    expect(bPeak * 3.6).toBeLessThan(75);
    expect(aAtPeak * 3.6).toBeGreaterThan(25);
    expect(aAtPeak * 3.6).toBeLessThan(60);
  });
});
