import { V3, Quat, clamp, BOTS, DIFFICULTIES, type BotProfile, type Difficulty } from '@v10/shared';
import { carContact, computeAeroEnv, RemoteContact, Vehicle, type AeroEnv, type BodyPose, type CarPose, type VehicleInput } from '@v10/physics';
import type { Projection, RacingLineData, Track } from '@v10/track';
import type { CarConfig } from '../../../config/car.config';
import { BotDriver, Road, type Seen } from './driver';

/** Coche que no lleva el pelotón: el del anfitrión (latencia 0) o el de un amigo. */
export interface Outsider extends BodyPose {
  id: number; latencyMs: number;
  /** Lo lleva una persona que sigue en carrera: en «Muy fácil», los bots lo esperan. */
  human?: boolean;
}

export interface Bot {
  id: number;
  car: Vehicle;
  driver: BotDriver;
  input: VehicleInput;
  env: AeroEnv;
  /** Contador de recolocaciones. */
  teleports: number;
  /** Pasos por meta (la vuelta 1 empieza en el primero). */
  lap: number;
  drs: boolean;
  lastS: number;
  contacts: Map<number, RemoteContact>;
  /** Choques recibidos (paso con impulso), para las estadísticas. */
  hits: number;
}

/** Generador con semilla (mulberry32): carreras repetibles en los tests. */
export function seeded(a: number) {
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * El pelotón de bots: lo simula el equipo del anfitrión (o un test) con las
 * mismas físicas que el jugador, contactos y rebufo incluidos. Sin navegador.
 */
export class BotField {
  readonly bots = new Map<number, Bot>();
  private readonly road: Road;
  private tick = 0;
  private readonly tmp: Projection = { i: 0, s: 0, d: 0, dist: 0 };

  constructor(private track: Track, line: RacingLineData, private cfg: CarConfig, private rnd: () => number = Math.random) {
    this.road = new Road(track, line, cfg);
  }

  /** `lap`: vueltas ya empezadas, si toma un coche con la carrera en marcha. */
  add(id: number, who: BotProfile, difficulty: Difficulty, place: { x: number; z: number; yaw: number } | { pose: BodyPose & { angVel: V3 }; internals: number[] | null }, lap = 0): Bot {
    const car = new Vehicle(this.cfg), driver = new BotDriver(this.road, who, difficulty, this.rnd);
    if ('pose' in place) car.adopt(place.pose, this.track, place.internals);
    else { car.reset(place.x, place.z, place.yaw, this.track); car.setTyreTemp(85); }
    driver.place(car);
    const b: Bot = { id, car, driver, input: { steer: 0, throttle: 0, brake: 1 }, env: { dragMul: 1, downforceMul: 1 }, teleports: 0, lap, drs: false, lastS: driver.proj.s, contacts: new Map(), hits: 0 };
    this.bots.set(id, b);
    return b;
  }
  remove(id: number) { this.bots.delete(id); }
  clear() { this.bots.clear(); }

  /**
   * Un paso de física de todos los bots.
   * @param time segundos desde el apagado del semáforo (negativo: aún en la parrilla)
   * @param nowMs reloj continuo en ms (para los contactos con retardo)
   */
  step(dt: number, time: number, nowMs: number, others: readonly Outsider[], collisions: boolean) {
    const bots = [...this.bots.values()];
    if (!bots.length) return;
    if (this.tick++ % 4 === 0) this.think(bots, others, time, dt * 4);
    for (const b of bots) {
      if (time < b.driver.who.reaction) { b.input.steer = 0; b.input.throttle = 0; b.input.brake = 1; b.input.drs = false; b.car.allowReverse = false; } else {
        b.car.allowReverse = false;
        b.driver.control(b.car, dt, b.input);
        const zone = b.drs && this.track.inDrsZone(b.driver.proj.s);
        b.car.drsAllowed = zone;
        b.input.drs = zone && b.input.throttle > 0.9;
      }
      if (b.driver.stuck && time > 5) this.recover(b, bots, others);
    }
    if (collisions) {
      const m = this.cfg.mass;
      for (let i = 0; i < bots.length; i++) {
        const a = bots[i];
        for (let j = i + 1; j < bots.length; j++) {
          const r = carContact(a.car, bots[j].car, m, dt);
          if (!r) continue;
          // Acción y reacción: la misma fuerza, en sentido contrario
          a.car.addExternalForce(r.force, r.point);
          bots[j].car.addExternalForce(r.force.clone().scale(-1), r.point);
          if (r.dv.lenSq() > 0.25) { a.hits++; bots[j].hits++; }
        }
        for (const o of others) {
          if (o.latencyMs === 0) { const r = carContact(a.car, o, m, dt); if (r) a.car.addExternalForce(r.force, r.point); continue; }
          let c = a.contacts.get(o.id);
          if (!c) a.contacts.set(o.id, (c = new RemoteContact()));
          c.apply(a.car, o, m, dt, nowMs, o.latencyMs);
        }
      }
    }
    for (const b of bots) b.car.step(dt, b.input, this.track, b.env);
  }

  private think(bots: Bot[], others: readonly Outsider[], time: number, dt: number) {
    const pose = (c: BodyPose): CarPose => { const fwd = c.quat.rotate(new V3(0, 0, 1)); return { pos: c.pos, fwd, speed: c.vel.dot(fwd) }; };
    const human = new Set(others.filter((o) => o.human).map((o) => o.id));
    const L = this.track.length, seen: Seen[] = [], poses: CarPose[] = [];
    for (const c of [...bots.map((b) => ({ id: b.id, ...pick(b.car) })), ...others]) {
      const p = this.track.project(c.pos.x, c.pos.z, this.tmp);
      const ps = pose(c);
      poses.push(ps); seen.push({ id: c.id, s: p.s, d: p.d, v: ps.speed });
    }
    bots.forEach((b, k) => {
      const rest = seen.filter((_, i) => i !== k), s = seen[k].s;
      computeAeroEnv(poses[k], poses.filter((_, i) => i !== k), this.cfg.aero.slipstream, b.env);
      // Paso por meta y por la detección de DRS (misma regla que el jugador: desde la 2.ª vuelta y a menos de 1 s)
      const ds = this.road.wrap(s - b.lastS);
      if (ds > 0 && s < b.lastS) b.lap++;
      for (const d of this.track.meta.drsDetection) if (ds > 0 && ds < 50 && b.lastS < d && s >= d) b.drs = b.lap >= 2 && rest.some((o) => { const g = (o.s - s + L) % L; return g < Math.max(20, seen[k].v); });
      b.lastS = s;
      // Muy fácil: el que va por delante de todos los jugadores levanta el pie, más cuanto más lejos
      b.driver.ease = 1;
      if (human.size && DIFFICULTIES[b.driver.difficulty].waits) {
        let gap = Infinity;
        for (const o of rest) if (human.has(o.id)) { const g = this.road.wrap(s - o.s); gap = Math.min(gap, g < 0 ? 0 : g); }
        b.driver.ease = 1 - 0.55 * clamp((gap - 60) / 340, 0, 1);
      }
      if (time >= 0) b.driver.think(b.car, rest, time, dt);
    });
  }

  /** Igual que la tecla R del jugador: parado en el centro de la pista. En un atasco, en el primer hueco hacia atrás (si no, nadie saldría nunca). */
  private recover(b: Bot, bots: Bot[], others: readonly Outsider[]) {
    const p = this.track.project(b.car.pos.x, b.car.pos.z, this.tmp), rest = [...bots.filter((x) => x !== b).map((x) => x.car), ...others];
    let at = null;
    for (let back = 0; back <= 120 && !at; back += 15) {
      const q = this.track.pointAt((p.s - back + this.track.length) % this.track.length, clamp(p.d, -3, 3));
      if (rest.every((o) => Math.hypot(o.pos.x - q.pos.x, o.pos.z - q.pos.z) >= 14)) at = q;
    }
    if (!at) return;
    b.car.reset(at.pos.x, at.pos.z, at.yaw, this.track);
    b.driver.place(b.car);
    b.teleports++;
  }
}
const pick = (c: Vehicle): { pos: V3; quat: Quat; vel: V3 } => ({ pos: c.pos, quat: c.quat, vel: c.vel });

/** Carácter de un bot, o del que conduce por un amigo que ha perdido la conexión. */
export const botProfile = (livery: number): BotProfile => BOTS[livery % BOTS.length];
export const STAND_IN: BotProfile = { name: 'Sustituto', style: 'prudente', attack: 0.3, defend: 0, errors: 0, pace: -0.005, reaction: 0.3 };
