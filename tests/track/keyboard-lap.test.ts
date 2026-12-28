/**
 * Conductor "de teclado": solo pulsa o suelta teclas (izquierda, derecha,
 * acelerar, frenar), con reacción de 100 ms, a través del filtro de teclado
 * real y con las ayudas por defecto. Si este conductor tosco completa la
 * vuelta sin salirse, una persona puede hacerlo.
 */
import { expect, test } from 'vitest';
import { Vehicle, KeyboardFilter, ALL_AIDS, type VehicleInput } from '@v10/physics';
import { V3 } from '@v10/shared';
import { createTestTrack, computeSpeedProfile, type Projection } from '@v10/track';
import { carConfig } from '../../config/car.config';

test('vuelta completa conduciendo solo con teclas digitales', () => {
  const track = createTestTrack();
  const prof = computeSpeedProfile(track, carConfig);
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
      const tgt = track.pointAt(pr.s + look);
      const fwd = car.quat.rotate(new V3(0, 0, 1));
      let ang = Math.atan2(tgt.pos.x - car.pos.x, tgt.pos.z - car.pos.z) - Math.atan2(fwd.x, fwd.z);
      while (ang > Math.PI) ang -= 2 * Math.PI; while (ang < -Math.PI) ang += 2 * Math.PI;
      // Pulsa a toques para acercar el giro al que ve necesario (como una persona
      // que mira cómo rota el coche), con reacción de 100 ms.
      const want = Math.atan((2 * carConfig.wheelbase * Math.sin(ang)) / look) / carConfig.steering.maxAngle;
      keys.left = want > kb.steer + 0.02; keys.right = want < kb.steer - 0.02;
      let vt = Infinity;
      for (let k = 0; k < 10 + (v * v) / 50; k += 4) { const vp = prof[track.pointAt(pr.s + k).i]; vt = Math.min(vt, Math.sqrt(vp * vp + 50 * k)); }
      vt *= 0.85; // un principiante va más despacio
      keys.throttle = v < vt * 0.97; keys.brake = v > vt * 1.03;
    }
    kb.update(DT, keys, car.telemetry.speed, inp);
    if (process.env.DBG2 && pr.s > 2580 && pr.s < 2770 && Math.round(t * 120) % 12 === 0) console.log('S', pr.s.toFixed(0), 'd', pr.d.toFixed(2), 'v', (car.telemetry.speed * 3.6).toFixed(0), 'steer', inp.steer.toFixed(3), 'L', keys.left ? 1 : 0, 'R', keys.right ? 1 : 0, 'yaw', car.angVel.y.toFixed(3), 'esc', car.telemetry.esc, 'aF', ((car.wheels[0].slipAngle + car.wheels[1].slipAngle) * 28.6).toFixed(1), 'aR', ((car.wheels[2].slipAngle + car.wheels[3].slipAngle) * 28.6).toFixed(1));
    car.step(DT, inp, track);
    t += DT;
    maxD = Math.max(maxD, pr.dist);
    if (pr.dist > track.halfWidth[pr.i] + 1.2) { offTime += DT; if (process.env.DBG && Math.round(t * 120) % 24 === 0) console.log("OFF s", pr.s.toFixed(0), "d", pr.d.toFixed(1), "v", (car.telemetry.speed * 3.6).toFixed(0), "steer", inp.steer.toFixed(2), "k", JSON.stringify(keys)); }
  }
  console.log(`Vuelta con teclas: ${t.toFixed(1)} s · desvío máx ${maxD.toFixed(1)} m · fuera de pista ${offTime.toFixed(1)} s`);
  expect(dist).toBeGreaterThan(track.length);
  expect(offTime).toBeLessThan(1);
  expect(t).toBeLessThan(300); // muy por debajo de 5 minutos
});
