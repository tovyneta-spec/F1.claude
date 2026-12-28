import { Vehicle, type VehicleInput, ALL_AIDS, type Aids } from '@v10/physics';
import { computeSpeedProfile, computeRacingLine, AutoPilot, type Track } from '@v10/track';
import { carConfig } from '../../config/car.config';

/** Vuelta completa con el piloto automático (tests). */
export function driveLap(track: Track, aids: Aids = ALL_AIDS, maxTime = 400, useLine = false) {
  const line = useLine ? computeRacingLine(track) : null;
  const pilot = line
    ? new AutoPilot(track, computeSpeedProfile(track, carConfig, 0.92, line), 0.94, line.offset)
    : new AutoPilot(track, computeSpeedProfile(track, carConfig));
  const car = new Vehicle(carConfig);
  car.aids = { ...aids };
  const start = track.pointAt(track.meta.gridStart);
  car.reset(start.pos.x, start.pos.z, start.yaw, track);
  car.setTyreTemp(95);
  const DT = 1 / 120;
  const inp: VehicleInput = { steer: 0, throttle: 0, brake: 0 };
  const pr = pilot.proj;
  let dist = 0, lastS = track.meta.gridStart, t = 0, maxD = 0, maxSpeed = 0, offTrack = 0;
  while (t < maxTime && dist < track.length + 10) {
    pilot.update(car, inp);
    let ds = pr.s - lastS;
    if (ds < -track.length / 2) ds += track.length;
    if (ds > track.length / 2) ds -= track.length;
    dist += ds; lastS = pr.s;
    car.step(DT, inp, track);
    t += DT;
    maxD = Math.max(maxD, pr.dist);
    maxSpeed = Math.max(maxSpeed, car.telemetry.speed);
    if (pr.dist > track.width(pr.i, pr.d) + 1.2) offTrack += DT;
  }
  return { time: t, dist, maxD, maxSpeedKmh: maxSpeed * 3.6, offTrack, car };
}
