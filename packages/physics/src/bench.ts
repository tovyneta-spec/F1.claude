/**
 * Banco de pruebas: maniobras normalizadas con "piloto ideal" para medir los
 * valores de referencia. Lo usan los tests (Node) y el panel de telemetría.
 */
import { Vehicle, ALL_AIDS, type VehicleInput, type Aids } from './vehicle';
import { FlatSurface } from './surface';
import { KMH, V3, clamp } from '@v10/shared';
import { carConfig } from '../../../config/car.config';

export const DT = 1 / 120;
export const flat = new FlatSurface();

export function newCar(aids: Aids = ALL_AIDS, speed = 0): Vehicle {
  const car = new Vehicle(carConfig);
  car.aids = { ...aids };
  car.reset(0, 0, 0, flat, speed);
  car.setTyreTemp(carConfig.compounds.medium.optimalTemp);
  // Asentar la suspensión
  const idle: VehicleInput = { steer: 0, throttle: 0, brake: 0 };
  if (speed === 0) for (let i = 0; i < 240; i++) car.step(DT, idle, flat);
  return car;
}

/** Salida desde parado a fondo con TC (piloto ideal). Devuelve los tiempos a 100 y 200 km/h. */
export function launch(): { t100: number; t200: number; maxSlip: number } {
  const car = newCar();
  let t = 0, t100 = NaN, t200 = NaN, maxSlip = 0;
  const inp: VehicleInput = { steer: 0, throttle: 1, brake: 0 };
  while (t < 15 && Number.isNaN(t200)) {
    car.step(DT, inp, flat);
    t += DT;
    maxSlip = Math.max(maxSlip, car.wheels[2].slipRatio);
    const v = car.telemetry.speed;
    if (Number.isNaN(t100) && v >= 100 * KMH) t100 = t;
    if (Number.isNaN(t200) && v >= 200 * KMH) t200 = t;
  }
  return { t100, t200, maxSlip };
}

/** Velocidad punta a fondo en recta muy larga, DRS cerrado. */
export function topSpeed(drs = false): number {
  const car = newCar(ALL_AIDS, 250 * KMH);
  const inp: VehicleInput = { steer: 0, throttle: 1, brake: 0, drs };
  let vmax = 0;
  for (let t = 0; t < 60; t += DT) {
    car.step(DT, inp, flat);
    vmax = Math.max(vmax, car.telemetry.speed);
  }
  return vmax / KMH;
}

/** Frenada a fondo con ABS desde 200 km/h hasta parar. */
export function braking(from = 200): { distance: number; time: number } {
  const car = newCar(ALL_AIDS, from * KMH);
  // Estabilizar unos instantes a velocidad constante (gas parcial)
  const cruise: VehicleInput = { steer: 0, throttle: 0.35, brake: 0 };
  for (let i = 0; i < 30; i++) car.step(DT, cruise, flat);
  // Recolocar velocidad exacta
  const fwd = car.quat.rotate(new V3(0, 0, 1));
  car.vel.copy(fwd).scale(from * KMH);
  for (const w of car.wheels) w.omega = (from * KMH) / carConfig.wheel.radius;
  const start = car.pos.clone();
  const inp: VehicleInput = { steer: 0, throttle: 0, brake: 1 };
  let t = 0;
  while (car.telemetry.speed > 0.05 && t < 10) {
    car.step(DT, inp, flat);
    t += DT;
  }
  return { distance: car.pos.clone().sub(start).len(), time: t };
}

/**
 * Skidpad de radio constante con velocidad creciente (ensayo clásico).
 * El coche arranca girando en régimen estacionario a ~0,8 g; la velocidad
 * objetivo sube un 2 % por segundo. Se registra la aceleración lateral
 * (media móvil de 0,5 s) mientras el coche se mantiene a menos de 2 m del radio.
 */
export function skidpad(radius: number, aids: Aids = { ...ALL_AIDS, esc: false }): { latG: number; speedKmh: number } {
  let v = Math.sqrt(0.8 * 9.81 * radius);
  const car = newCar(aids, v);
  car.angVel.set(0, v / radius, 0);
  const cx = radius, cz = 0;
  const inp: VehicleInput = { steer: 0, throttle: 0, brake: 0 };
  let integ = 0, steerPrev = Math.atan(carConfig.wheelbase / radius) / carConfig.steering.maxAngle;
  let ema = 0, best = 0, bestV = 0;
  for (let t = 0; t < 90; t += DT) {
    v *= 1 + 0.02 * DT;
    const p = car.pos;
    const dx = p.x - cx, dz = p.z - cz;
    const r = Math.hypot(dx, dz);
    const err = r - radius;
    const fwd = car.quat.rotate(new V3(0, 0, 1));
    const tx = dz / r, tz = -dx / r;
    let hErr = Math.atan2(tx, tz) - Math.atan2(fwd.x, fwd.z);
    while (hErr > Math.PI) hErr -= 2 * Math.PI;
    while (hErr < -Math.PI) hErr += 2 * Math.PI;
    const ff = Math.atan(carConfig.wheelbase / radius) / carConfig.steering.maxAngle;
    let cmd = clamp(ff + ((hErr * 2.0 + err * 0.06) / carConfig.steering.maxAngle) * 0.5, -1, 1);
    const aFront = Math.max(Math.abs(car.wheels[0].slipAngle), Math.abs(car.wheels[1].slipAngle));
    const aLim = carConfig.tyre.peakSlipAngle * 1.1;
    if (aFront > aLim && cmd > steerPrev) cmd = Math.max(steerPrev - (aFront - aLim) * 0.5, ff * 0.5);
    inp.steer = steerPrev = cmd;
    const e = v - car.telemetry.speed;
    integ = clamp(integ + e * DT, -5, 5);
    const u = e * 0.8 + integ * 0.5;
    inp.throttle = clamp(u, 0, 1);
    inp.brake = clamp(-u * 0.3, 0, 1);
    car.step(DT, inp, flat);
    ema += (Math.abs(car.telemetry.gLat) - ema) * (DT / 0.5);
    if (t > 2 && Math.abs(err) < 2 && Math.abs(e) < 0.03 * v && ema > best) { best = ema; bestV = car.telemetry.speed; }
    if (Math.abs(err) > 3) break;
  }
  return { latG: best, speedKmh: bestV / KMH };
}
