import { Vehicle, type VehicleInput, ALL_AIDS, type Aids } from '@v10/physics';
import { V3, clamp } from '@v10/shared';
import { computeSpeedProfile, type Track, type Projection } from '@v10/track';
import { carConfig } from '../../config/car.config';

/** Piloto automático mínimo (seguimiento del eje + perfil de velocidad) para tests. */
export function driveLap(track: Track, aids: Aids = ALL_AIDS, maxTime = 400) {
  const prof = computeSpeedProfile(track, carConfig);
  const car = new Vehicle(carConfig);
  car.aids = { ...aids };
  const start = track.pointAt(track.meta.gridStart);
  car.reset(start.pos.x, start.pos.z, start.yaw, track);
  car.setTyreTemp(95);
  const DT = 1 / 120;
  const inp: VehicleInput = { steer: 0, throttle: 0, brake: 0 };
  const pr: Projection = { i: 0, s: 0, d: 0, dist: 0 };
  let dist = 0, lastS = track.meta.gridStart, t = 0, maxD = 0, maxSpeed = 0, offTrack = 0;
  while (t < maxTime && dist < track.length + 10) {
    track.project(car.pos.x, car.pos.z, pr, pr.i);
    let ds = pr.s - lastS;
    if (ds < -track.length / 2) ds += track.length;
    if (ds > track.length / 2) ds -= track.length;
    dist += ds; lastS = pr.s;
    const v = car.telemetry.speed;
    const look = 8 + v * 0.45;
    const tgt = track.pointAt(pr.s + look);
    const fwd = car.quat.rotate(new V3(0, 0, 1));
    const dx = tgt.pos.x - car.pos.x, dz = tgt.pos.z - car.pos.z;
    let ang = Math.atan2(dx, dz) - Math.atan2(fwd.x, fwd.z);
    while (ang > Math.PI) ang -= 2 * Math.PI;
    while (ang < -Math.PI) ang += 2 * Math.PI;
    const delta = Math.atan((2 * carConfig.wheelbase * Math.sin(ang)) / look);
    inp.steer = clamp(delta / carConfig.steering.maxAngle, -1, 1);
    // Velocidad objetivo: mínimo del perfil en la ventana de frenada
    let vt = Infinity;
    const brakeWin = 10 + (v * v) / (2 * 30);
    for (let k = 0; k < brakeWin; k += 4) { const idx = track.pointAt(pr.s + k).i; const vp = prof[idx]; const need = Math.sqrt(vp * vp + 2 * 30 * k); vt = Math.min(vt, need); }
    vt *= 0.94;
    const e = vt - v;
    inp.throttle = clamp(e * 0.5, 0, 1);
    inp.brake = clamp(-e * 0.25, 0, 1);
    car.step(DT, inp, track);
    t += DT;
    if (process.env.DBG && Math.round(t * 120) % 1200 === 0) console.log('T', t.toFixed(0), 's', pr.s.toFixed(0), 'dist', dist.toFixed(0), 'v', (v * 3.6).toFixed(0), 'vt', (vt * 3.6).toFixed(0), 'gear', car.gear, 'thr', inp.throttle.toFixed(2), 'brk', inp.brake.toFixed(2), 'rpm', car.engine.rpm.toFixed(0));
    maxD = Math.max(maxD, pr.dist);
    maxSpeed = Math.max(maxSpeed, v);
    if (pr.dist > track.halfWidth[pr.i] + 1.2) { offTrack += DT; if (process.env.DBG && Math.round(t * 120) % 30 === 0) console.log("OFF s", pr.s.toFixed(0), "d", pr.d.toFixed(1), "v", (v * 3.6).toFixed(0), "vt", (vt * 3.6).toFixed(0), "prof", (prof[pr.i] * 3.6).toFixed(0), "steer", inp.steer.toFixed(2), "gear", car.gear); }
  }
  return { time: t, dist, maxD, maxSpeedKmh: maxSpeed * 3.6, offTrack, car };
}
