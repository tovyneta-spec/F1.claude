/**
 * Un novato de verdad: no suelta el acelerador, no frena nunca, reacciona en
 * 0,25 s y gira a toques mirando poco por delante. En modo principiante tiene
 * que poder dar la vuelta; con las mismas manos, en experto se estrella.
 */
import { expect, test } from 'vitest';
import { ALL_AIDS, KeyboardFilter, Vehicle, type VehicleInput } from '@v10/physics';
import { V3 } from '@v10/shared';
import { Coach, computeRacingLine, createSierra, type Projection } from '@v10/track';
import { beginnerConfig, carConfig } from '../../config/car.config';

const track = createSierra(), line = computeRacingLine(track), DT = 1 / 120;

function novice(beginner: boolean, seed: number, maxT = 260) {
  const cfg = beginner ? beginnerConfig : carConfig, car = new Vehicle(cfg), coach = new Coach(track, cfg, line), kb = new KeyboardFilter(cfg.keyboard);
  car.aids = { ...ALL_AIDS };
  const g = track.pointAt(track.meta.gridStart); car.reset(g.pos.x, g.pos.z, g.yaw, track); car.setTyreTemp(85);
  let r = seed; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const p: Projection = { i: 0, s: 0, d: 0, dist: 0 }, io: VehicleInput = { steer: 0, throttle: 0, brake: 0 }, keys = { left: false, right: false, throttle: true, brake: false };
  let t = 0, dist = 0, last = track.meta.gridStart, decide = 0, off = 0, rescues = 0, hits = 0, aim = 0; const queue: [number, boolean, boolean][] = [];
  while (t < maxT && dist < track.length) {
    track.project(car.pos.x, car.pos.z, p, p.i);
    let ds = p.s - last; if (ds < -track.length / 2) ds += track.length; if (Math.abs(ds) < 100) dist += ds; last = p.s;
    if ((decide -= DT) <= 0) {
      decide = 0.1;
      if (rnd() < 0.06) aim = (rnd() - 0.5) * 5; // no clava la trazada
      const v = car.telemetry.speed, look = 10 + v * 0.55, s = (p.s + look) % track.length;
      const q = track.pointAt(s, Math.max(-track.wR[track.indexAt(s)] + 1.5, Math.min(track.wL[track.indexAt(s)] - 1.5, line.offset[track.indexAt(s)] + aim))), f = car.quat.rotate(new V3(0, 0, 1));
      let a = Math.atan2(q.pos.x - car.pos.x, q.pos.z - car.pos.z) - Math.atan2(f.x, f.z); while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI;
      const want = Math.atan((2 * cfg.wheelbase * Math.sin(a)) / look) / cfg.steering.maxAngle;
      queue.push([t + 0.15, want > kb.steer + 0.025, want < kb.steer - 0.025]);
    }
    while (queue.length && queue[0][0] <= t) { const [, l, r2] = queue.shift()!; keys.left = l; keys.right = r2; }
    kb.update(DT, keys, car.telemetry.speed, io);
    if (beginner) {
      coach.assist(car, p, io);
      if (coach.needsRescue(car, p, true, DT)) { rescues++; const c = track.pointAt(p.s); car.reset(c.pos.x, c.pos.z, c.yaw, track); kb.reset(); }
    }
    car.step(DT, io, track);
    if (car.barrierImpact > 3) hits++;
    if (p.dist > track.width(p.i, p.d) + 1) off += DT;
    t += DT;
  }
  return { t, dist, off, rescues, hits };
}

test('con el gas a fondo toda la vuelta, el principiante la completa', () => {
  for (const seed of [11, 222, 3333]) {
    const e = novice(true, seed);
    console.log(`principiante: ${e.t.toFixed(1)} s · fuera ${e.off.toFixed(1)} s · choques ${e.hits} · rescates ${e.rescues}`);
    expect(e.dist).toBeGreaterThan(track.length - 1);
    expect(e.off).toBeLessThan(4);
    expect(e.rescues).toBe(0);
  }
  const x = novice(false, 11, 90);
  console.log(`experto, mismas manos: ${x.dist.toFixed(0)} m en ${x.t.toFixed(0)} s · fuera ${x.off.toFixed(1)} s · choques ${x.hits}`);
  expect(x.off).toBeGreaterThan(4);
});
