/** Carreras de 10 bots sin humanos, con las físicas completas y el mismo árbitro que usa el servidor. */
import { describe, expect, test } from 'vitest';
import { computeRacingLine, computeSpeedProfile, createSierra, cutZoneIdealTimes, gridSpot, Race } from '@v10/track';
import { BotField, seeded } from '@v10/ai';
import { BOTS, type Difficulty } from '@v10/shared';
import { carConfig } from '@v10/config/car.config';

const track = createSierra(), line = computeRacingLine(track);
const profile = computeSpeedProfile(track, carConfig, 0.92, line);
const ideal = line.ds.reduce((t, d, i) => t + d / profile[i], 0);
const zones = cutZoneIdealTimes(track, profile, line.ds);
const DT = 1 / 120;

export function runRace(difficulty: Difficulty, laps: number, seed: number, n = 10) {
  const f = new BotField(track, line, carConfig, seeded(seed));
  const order = Array.from({ length: n }, (_, i) => (i * 7 + seed) % 10);
  const grid = order.map((liv, slot) => { const p = gridSpot(track, slot); f.add(201 + liv, BOTS[liv], difficulty, { x: p.pos.x, z: p.pos.z, yaw: p.yaw }); return { id: 201 + liv, s: p.s }; });
  const a = carConfig.wheelbase * (1 - carConfig.frontWeight), b = carConfig.wheelbase * carConfig.frontWeight;
  const race = new Race(track, grid, laps, 0, [[0.8, a], [-0.8, a], [0.8, -b], [-0.8, -b]], zones);
  let t = -1, overtakes = 0, off = 0, last = '', maxY = 0; const why: string[] = [], seen = new Map<number, any>();
  for (let k = 0; t < 130 * laps + 60 && !race.over(t); k++, t += DT) {
    f.step(DT, t, t * 1000, [], true);
    if (k % 4 === 0) for (const x of f.bots.values()) {
      race.update(x.id, x.car.pos, x.car.quat, t);
      if (x.driver.proj.dist > track.width(x.driver.proj.i, x.driver.proj.d) + 1) off += 4 * DT;
      maxY = Math.max(maxY, Math.abs(x.car.vel.y - x.car.telemetry.speed * track.slope[x.driver.proj.i]));
    }
    if (process.env.LOG && k % 12 === 0) for (const x of f.bots.values()) {
      const c = track.meta.corners!.find((c) => x.driver.proj.s < c.to + 40)?.name ?? 'recta', o = x.driver.proj.dist > track.width(x.driver.proj.i, x.driver.proj.d) + 1;
      const now = { m: x.driver.stats.mistakes, h: x.hits, o, p: x.driver.stats.tries, d: x.driver.stats.passes, r: x.teleports }, p = seen.get(x.id) ?? { m: 0, h: 0, o: false, p: 0, d: 0, r: 0 };
      const w = [now.m > p.m && 'FALLO', now.h > p.h && 'choque', o && !p.o && 'fuera', now.p > p.p && 'intenta', now.d > p.d && 'PASA', now.r > p.r && 'recolocado'].filter(Boolean);
      if (w.length) why.push(`${t.toFixed(1)} ${c} ${BOTS[x.id - 201].name.split(' ')[0]} ${w.join('+')} v=${(x.car.telemetry.speed * 3.6).toFixed(0)}`);
      seen.set(x.id, now);
    }
    if (k % 120 === 0 && t > 20) { const o = race.standings().map((r) => r.id).join(); if (last && o !== last) { const A = last.split(','), B = o.split(','); overtakes += B.filter((id, i) => i < A.indexOf(id)).length; } last = o; }
  }
  const res = race.results((id) => ({ name: BOTS[id - 201].name, livery: id - 201 }));
  const sum = (g: (b: any) => number) => [...f.bots.values()].reduce((s, x) => s + g(x), 0);
  return { t, res, overtakes, off, maxY, why, hits: sum((x) => x.hits), respawns: sum((x) => x.teleports), mistakes: sum((x) => x.driver.stats.mistakes), defends: sum((x) => x.driver.stats.defends), passes: sum((x) => x.driver.stats.passes) };
}
const show = (d: string, r: ReturnType<typeof runRace>) => { if (process.env.LOG) console.log(r.why.join('\n'));  console.log(`${d}: ${r.res.map((x) => `${x.name.split(' ')[0]} ${x.time?.toFixed(1) ?? '—'} (${x.best?.toFixed(1)}${x.penalty ? ` +${x.penalty}` : ''})`).join(' · ')}\n  puestos ganados ${r.overtakes} · fallos ${r.mistakes} · defensas ${r.defends} · choques ${r.hits} · fuera ${r.off.toFixed(1)} s · recolocados ${r.respawns}`); };

describe('carrera de 10 bots, 3 vueltas', () => {
  const best: number[] = [];
  for (const [d, pace] of [['facil', 0.93], ['media', 0.97], ['dificil', 1]] as [Difficulty, number][]) test(d, () => {
    const r = runRace(d, 3, 2);
    show(d, r);
    expect(r.res.every((x) => x.time !== null)).toBe(true); // todos acaban
    // Ritmo: la mejor vuelta del bot mediano, a ±4 % de lo pedido (va en tráfico)
    const med = r.res.map((x) => x.best!).sort((a, b) => a - b)[5];
    best.push(med);
    expect(Math.abs(med * pace / ideal - 1)).toBeLessThan(0.04);
    expect(r.overtakes).toBeGreaterThan(3);
    expect(r.mistakes).toBeGreaterThan(0);
    expect(r.respawns).toBeLessThan(4);
    expect(r.off).toBeLessThan(60); // segundos fuera, sumando los 10
    expect(r.maxY).toBeLessThan(8); // nadie sale volando
  });
  test('las dificultades se notan', () => { expect(best[0]).toBeGreaterThan(best[1] + 1); expect(best[1]).toBeGreaterThan(best[2] + 1); });
});

test('rodando solo, cada dificultad da el ritmo pedido y sin salirse', () => {
  for (const [d, pace] of [['muyfacil', 0.78], ['facil', 0.93], ['media', 0.97], ['dificil', 1]] as [Difficulty, number][]) {
    const f = new BotField(track, line, carConfig, () => 0.999), p = track.pointAt(track.length - 350), b = f.add(1, { ...BOTS[0], errors: 0 }, d, { x: p.pos.x, z: p.pos.z, yaw: p.yaw });
    const cross: number[] = [];
    let prev = b.driver.proj.s, off = 0;
    for (let t = 0; cross.length < 4 && t < 520; t += DT) { f.step(DT, t, t * 1000, [], true); const q = b.driver.proj; if (prev - q.s > 2000) cross.push(t); prev = q.s; if (q.dist > track.width(q.i, q.d) + 0.5) off++; }
    const lap = cross[3] - cross[2];
    console.log(`solo, ${d}: ${lap.toFixed(2)} s (ideal ${ideal.toFixed(2)}, ${((100 * ideal) / lap).toFixed(1)} %)`);
    expect(Math.abs(ideal / lap - pace)).toBeLessThan(0.015);
    expect(off).toBe(0);
  }
});

test('relevo: otro equipo toma el coche en plena marcha y sigue sin salto', () => {
  const f = new BotField(track, line, carConfig, seeded(3)), p = track.pointAt(200);
  const a = f.add(1, BOTS[0], 'media', { x: p.pos.x, z: p.pos.z, yaw: p.yaw });
  for (let t = 1; t < 21; t += DT) f.step(DT, t, t * 1000, [], true);
  const g = new BotField(track, line, carConfig, seeded(4));
  const b = g.add(1, BOTS[0], 'media', { pose: { pos: a.car.pos, quat: a.car.quat, vel: a.car.vel, angVel: a.car.angVel }, internals: a.car.internals() });
  expect(b.car.wheels[0].temp).toBeCloseTo(a.car.wheels[0].temp, 0);
  let worst = 0;
  for (let t = 21; t < 26; t += DT) { f.step(DT, t, t * 1000, [], true); g.step(DT, t, t * 1000, [], true); worst = Math.max(worst, a.car.pos.clone().sub(b.car.pos).len()); }
  console.log(`relevo: diferencia máxima en 5 s ${worst.toFixed(2)} m`);
  expect(worst).toBeLessThan(6);
  expect(b.driver.proj.dist).toBeLessThan(track.width(b.driver.proj.i, b.driver.proj.d));
});

test('muy fácil: los bots que se escapan esperan al jugador; en fácil no', () => {
  const lead = (d: Difficulty) => {
    const f = new BotField(track, line, carConfig, seeded(5)), p = track.pointAt(600);
    const b = f.add(1, { ...BOTS[0], errors: 0 }, d, { x: p.pos.x, z: p.pos.z, yaw: p.yaw });
    // Jugador lento: va a 25 m/s por el eje, desde 60 m por detrás
    let s = 540, gap = 0;
    for (let t = 1; t < 61; t += DT) { s += 25 * DT; const h = track.pointAt(s % track.length); f.step(DT, t, t * 1000, [{ id: 9, pos: h.pos, quat: b.car.quat, vel: b.car.vel.clone().normalize().scale(25), latencyMs: 0, human: true }], false); }
    gap = b.driver.proj.s + (b.driver.proj.s < 600 ? track.length : 0) - s;
    return gap;
  };
  const wait = lead('muyfacil'), go = lead('facil');
  console.log(`ventaja a los 60 s sobre un jugador lento: muy fácil ${wait.toFixed(0)} m, fácil ${go.toFixed(0)} m`);
  expect(wait).toBeLessThan(420);
  expect(go).toBeGreaterThan(wait * 2);
});

test('un atasco se deshace: cada coche atascado encuentra un hueco aunque los demás estén pegados', () => {
  const f = new BotField(track, line, carConfig, seeded(1));
  for (let k = 0; k < 6; k++) { const p = track.pointAt(1500 + k * 6, (k % 2) * 3 - 1.5); f.add(201 + k, BOTS[k], 'media', { x: p.pos.x, z: p.pos.z, yaw: p.yaw }); }
  for (const b of f.bots.values()) b.driver.stuck = true;
  f.step(DT, 20, 20000, [], true);
  const s = [...f.bots.values()].filter((b) => b.teleports).map((b) => b.driver.proj.s).sort((a, b) => a - b);
  expect(s.length).toBeGreaterThanOrEqual(5); // el último ya puede tener sitio donde está
  for (let k = 1; k < s.length; k++) expect(s[k] - s[k - 1]).toBeGreaterThan(13);
});
