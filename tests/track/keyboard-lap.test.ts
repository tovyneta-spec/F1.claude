/**
 * Conductor "de teclado": solo pulsa o suelta teclas (izquierda, derecha,
 * acelerar, frenar), con reacción de 100 ms, a través del filtro de teclado
 * real y con las ayudas por defecto. Si este conductor tosco completa la
 * vuelta sin salirse, una persona puede hacerlo.
 */
import { expect, test } from 'vitest';
import { Vehicle, KeyboardFilter, ALL_AIDS, type VehicleInput } from '@v10/physics';
import { V3 } from '@v10/shared';
import { createSierra, createTestTrack, computeRacingLine, computeSpeedProfile, type Projection, type Track } from '@v10/track';
import { carConfig } from '../../config/car.config';

function keyboardLap(track: Track, useLine: boolean) {
  const line = useLine ? computeRacingLine(track) : null;
  const prof = line ? computeSpeedProfile(track, carConfig, 0.92, line) : computeSpeedProfile(track, carConfig);
  const car = new Vehicle(carConfig);
  car.aids = { ...ALL_AIDS };
  const g = track.pointAt(track.meta.gridStart);
  car.reset(g.pos.x, g.pos.z, g.yaw, track);
  car.setTyreTemp(85);
  const kb = new KeyboardFilter(carConfig.keyboard);
  const keys = { left: false, right: false, throttle: false, brake: false };
  const inp: VehicleInput = { steer: 0, throttle: 0, brake: 0 };
  const pr: Projection = { i: 0, s: 0, d: 0, dist: 0 };
  const DT = 1 / 120;
  let t = 0, dist = 0, lastS = track.meta.gridStart, maxD = 0, offTime = 0, decide = 0;
  while (t < 300 && dist < track.length + 20) {
    track.project(car.pos.x, car.pos.z, pr, pr.i);
    let ds = pr.s - lastS; if (ds < -track.length / 2) ds += track.length; dist += ds; lastS = pr.s;
    // Decisiones cada 100 ms (tiempo de reacción humano aproximado)
    if ((decide -= DT) <= 0) {
      decide = 0.1;
      const v = car.telemetry.speed;
      const look = 8 + v * 0.35;
      const tgt = track.pointAt(pr.s + look, line ? line.offset[track.indexAt((pr.s + look) % track.length)] : 0);
      const fwd = car.quat.rotate(new V3(0, 0, 1));
      let ang = Math.atan2(tgt.pos.x - car.pos.x, tgt.pos.z - car.pos.z) - Math.atan2(fwd.x, fwd.z);
      while (ang > Math.PI) ang -= 2 * Math.PI; while (ang < -Math.PI) ang += 2 * Math.PI;
      // Pulsa a toques para acercar el giro al que ve necesario (como una persona
      // que mira cómo rota el coche), con reacción de 100 ms.
      const want = Math.atan((2 * carConfig.wheelbase * Math.sin(ang)) / look) / carConfig.steering.maxAngle;
      keys.left = want > kb.steer + 0.02; keys.right = want < kb.steer - 0.02;
      let vt = Infinity;
      // Frena a 1,8 g: más tarde (2,5 g) no llega a T10 de Sierra 125, que se frena saliendo de T9
      for (let k = 0; k < 10 + (v * v) / 36; k += 4) { const vp = prof[track.pointAt(pr.s + k).i]; vt = Math.min(vt, Math.sqrt(vp * vp + 36 * k)); }
      vt *= 0.85; // un principiante va más despacio
      keys.throttle = v < vt * 0.97; keys.brake = v > vt * 1.03;
    }
    kb.update(DT, keys, car.telemetry.speed, inp);
    car.step(DT, inp, track);
    t += DT;
    maxD = Math.max(maxD, pr.dist);
    if (pr.dist > track.width(pr.i, pr.d) + 1.2) offTime += DT;
  }
  return { t, dist, maxD, offTime };
}

test.each([
  ['pista de pruebas', createTestTrack, false],
  ['Sierra 125', createSierra, true],
] as const)('vuelta completa conduciendo solo con teclas digitales: %s', (name, create, useLine) => {
  const track = create();
  const r = keyboardLap(track, useLine);
  console.log(`Vuelta con teclas (${name}): ${r.t.toFixed(1)} s · desvío máx ${r.maxD.toFixed(1)} m · fuera de pista ${r.offTime.toFixed(1)} s`);
  expect(r.dist).toBeGreaterThan(track.length);
  expect(r.offTime).toBeLessThan(1);
  expect(r.t).toBeLessThan(300);
});
