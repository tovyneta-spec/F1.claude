/** Carrera de 10 bots en cada provincia (dificultad media). Uso: npx tsx tools/provincias/carreras.ts [parte] [partes] [vueltas] [semilla] */
import { computeRacingLine, computeSpeedProfile, createProvince, cutZoneIdealTimes, gridSpot, PROVINCES, Race } from '@v10/track';
import { BotField, seeded } from '@v10/ai';
import { BOTS } from '@v10/shared';
import { carConfig } from '../../config/car.config';

const [part = 0, parts = 1, laps = 1, seed = 3] = process.argv.slice(2).map(Number), DT = 1 / 120;
for (const p of PROVINCES.filter((_, i) => i % parts === part)) {
  const t0 = performance.now(), track = createProvince(p.id), line = computeRacingLine(track), profile = computeSpeedProfile(track, carConfig, 0.92, line), built = performance.now() - t0;
  const f = new BotField(track, line, carConfig, seeded(seed)), a = carConfig.wheelbase * (1 - carConfig.frontWeight), b = carConfig.wheelbase * carConfig.frontWeight;
  const grid = BOTS.slice(0, 10).map((bot, slot) => { const g = gridSpot(track, slot); f.add(201 + slot, bot, 'media', { x: g.pos.x, z: g.pos.z, yaw: g.yaw }); return { id: 201 + slot, s: g.s }; });
  const race = new Race(track, grid, laps, 0, [[0.8, a], [-0.8, a], [0.8, -b], [-0.8, -b]], cutZoneIdealTimes(track, profile, line.ds));
  let t = -1, off = 0; const where = new Map<string, number>();
  for (let k = 0; t < 140 * laps + 60 && !race.over(t); k++, t += DT) {
    f.step(DT, t, t * 1000, [], true);
    if (k % 4 === 0) for (const x of f.bots.values()) {
      race.update(x.id, x.car.pos, x.car.quat, t);
      const q = x.driver.proj;
      if (q.dist > track.width(q.i, q.d) + 1) { off += 4 * DT; const c = track.meta.corners!.find((e) => q.s < e.to + 40)?.name ?? 'recta'; where.set(c, (where.get(c) ?? 0) + 4 * DT); }
    }
  }
  const r = race.results((id) => ({ name: BOTS[id - 201].name, livery: id - 201 })), sum = (g: (x: any) => number) => [...f.bots.values()].reduce((s, x) => s + g(x), 0), done = r.filter((x) => x.time !== null).length;
  console.log(`${done === 10 ? 'bien' : 'MAL '} ${p.name.padEnd(14)} llegan ${done}/10 · mejor ${Math.min(...r.map((x) => x.best ?? Infinity)).toFixed(1)} s · fuera ${off.toFixed(1)} s · choques ${sum((x) => x.hits)} · adelanta ${sum((x) => x.driver.stats.passes)} · recolocados ${sum((x) => x.teleports)} · penaliz. ${r.reduce((s, x) => s + x.penalty, 0)} · cargar ${built.toFixed(0)} ms${off > 8 ? ' · ' + [...where].sort((u, v) => v[1] - u[1]).slice(0, 3).map(([c, s]) => `${c} ${s.toFixed(1)}`).join(', ') : ''}`);
}
