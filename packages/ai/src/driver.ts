import { V3, clamp, DIFFICULTIES, type BotProfile, type Difficulty } from '@v10/shared';
import type { Vehicle, VehicleInput } from '@v10/physics';
import { computeSpeedProfile, type Projection, type RacingLineData, type Track } from '@v10/track';
import type { CarConfig } from '../../../config/car.config';

/** Un coche visto por los demás, ya proyectado sobre la pista. */
export interface Seen { id: number; s: number; d: number; v: number }

/** Lo que comparten todos los bots: trazada y curva siguiente en cada punto. */
export class Road {
  /** Metros hasta la próxima curva y su lado interior (+1 izquierda). */
  readonly toCorner: Float64Array;
  readonly inside: Int8Array;
  constructor(readonly track: Track, readonly line: RacingLineData, readonly cfg: CarConfig) {
    const n = track.n;
    this.toCorner = new Float64Array(n); this.inside = new Int8Array(n);
    let dist = 1e4, side = 0;
    for (let k = 2 * n - 1; k >= 0; k--) {
      const i = k % n;
      dist += track.length / n;
      if (Math.abs(line.curvature[i]) > 0.007) { dist = 0; side = Math.sign(line.curvature[i]); }
      this.toCorner[i] = dist; this.inside[i] = side;
    }
  }
  at(a: Float64Array, s: number) {
    const L = this.track.length;
    let ss = s % L; if (ss < 0) ss += L;
    const i = this.track.indexAt(ss), j = (i + 1) % this.track.n;
    return a[i] + (a[j] - a[i]) * clamp(ss - this.track.s[i], 0, 1);
  }
  wrap(ds: number) { const L = this.track.length; return ((((ds + L / 2) % L) + L) % L) - L / 2; }
}

/**
 * Agarre que usa el piloto para cumplir el ritmo pedido (fracción de la vuelta
 * ideal). Medido con el propio bot rodando solo: tests/ai/race.test.ts.
 */
export function gripForPace(pace: number): number { return clamp(pace < 0.93 ? 0.68 + (pace - 0.93) * 1.5 : 0.845 + (pace - 1) * 2.36, 0.36, 0.87); }

/** Anchura que ocupa un coche más un margen (m). */
const SIDE = 2.6;
const LEN = 5.6;

/**
 * Piloto de un bot. Solo da volante, gas, freno y DRS a un coche con las mismas
 * físicas que el del jugador. Capas: trazada, velocidad, táctica y fallos.
 */
export class BotDriver {
  readonly proj: Projection = { i: 0, s: 0, d: 0, dist: 0 };
  /** Desplazamiento respecto a la trazada (m): el que lleva y el que quiere. */
  shift = 0;
  private want = 0;
  private hurry = 1;
  /** En medio de un grupo (la salida): ahí se adelanta con más prudencia. */
  private packed = false;
  private vLimit = Infinity;
  private profile: Float64Array;
  /** Lo mismo por el eje de la pista: fuera de la trazada, las curvas son más cerradas. */
  private middle: Float64Array;
  private readonly grip: number;
  /** Adelantamiento en curso: a quién, por qué lado y hasta cuándo. */
  private pass: { id: number; side: number; until: number } | null = null;
  private defendSide = 0;
  /** Metros que frena tarde en esta curva (0: sin fallo). */
  private late = 0;
  private cornerSeen = -1;
  private stuckFor = 0;
  cool = false;
  /** Fracción del ritmo mientras espera a los jugadores (1: no espera). */
  ease = 1;
  /** Necesita que lo recoloquen en la pista (como la tecla R del jugador). */
  stuck = false;
  readonly stats = { tries: 0, passes: 0, mistakes: 0, defends: 0 };
  private readonly fwd = new V3();

  constructor(private road: Road, readonly who: BotProfile, readonly difficulty: Difficulty, private rnd: () => number) {
    this.grip = gripForPace(DIFFICULTIES[difficulty].pace + who.pace);
    this.profile = computeSpeedProfile(road.track, road.cfg, this.grip, road.line, false);
    this.middle = computeSpeedProfile(road.track, road.cfg, this.grip, undefined, false);
  }

  /** Vuelta de enfriamiento: despacio y apartado de la trazada. */
  coolDown() {
    if (this.cool) return;
    this.cool = true;
    this.profile = computeSpeedProfile(this.road.track, this.road.cfg, 0.4, this.road.line, false);
  }

  /** El coche está en otro sitio (parrilla, relevo o recolocado): parte de donde está. */
  place(car: Vehicle) {
    const { track, line } = this.road;
    track.project(car.pos.x, car.pos.z, this.proj);
    this.shift = this.want = this.proj.d - this.road.at(line.offset, this.proj.s);
    this.pass = null; this.late = 0; this.stuckFor = 0; this.stuck = false; this.vLimit = Infinity;
  }

  /** Decisiones, 30 veces por segundo. `others`: todos los demás coches. */
  think(car: Vehicle, others: readonly Seen[], time: number, dt: number) {
    const { road, proj: p } = this, { track } = road, v = Math.max(0, car.telemetry.speed);
    track.project(car.pos.x, car.pos.z, p, p.i);
    const look = 8 + v * 0.45;
    const lineAt = road.at(road.line.offset, p.s + look);
    const i = track.indexAt((p.s + look) % track.length);
    let lo = -(track.wR[i] - 1.25), hi = track.wL[i] - 1.25;
    const toCorner = road.toCorner[p.i], inside = road.inside[p.i];
    this.vLimit = Infinity;
    this.hurry = 1;
    let target = this.cool ? (lineAt > 0 ? lo : hi) : lineAt;

    // ── El coche de delante: seguirlo o pasarlo ──
    let ahead: Seen | null = null, gap = 1e9, behind: Seen | null = null, back = 1e9;
    for (const o of others) {
      const ds = road.wrap(o.s - p.s);
      if (ds > LEN * 0.6 && ds < gap) { ahead = o; gap = ds; }
      if (ds < -LEN * 0.8 && -ds < back) { behind = o; back = -ds; }
    }
    gap -= LEN; back -= LEN;
    const free = this.speedAt(p.s + v * 0.1);
    if (this.pass && (time > this.pass.until || !others.some((o) => o.id === this.pass!.id && road.wrap(o.s - p.s) > -LEN))) {
      const o = others.find((x) => x.id === this.pass!.id);
      if (o && road.wrap(o.s - p.s) <= -LEN) this.stats.passes++;
      this.pass = null;
    }
    if (ahead && !this.cool && !this.pass) {
      const closing = v - ahead.v, slow = ahead.v < free - 1.5;
      const reach = 5 + v * (0.16 + 0.2 * this.who.attack);
      // En recta, a rebufo; en curva solo si el de delante va claramente más lento
      if (gap < reach && slow && (closing > 1.2 - this.who.attack || gap < 6) && (toCorner > 35 || ahead.v < free * 0.75)) {
        let best = -1, side = 0;
        for (const k of [1, -1]) {
          const d = ahead.d + k * (SIDE + 0.35);
          if (d < lo - 0.2 || d > hi + 0.2) continue;
          if (others.some((o) => o !== ahead && Math.abs(o.d - d) < SIDE - 0.3 && Math.abs(road.wrap(o.s - ahead!.s)) < 14)) continue;
          const score = 6 - Math.abs(d - p.d) + (k === inside && toCorner < 350 ? 2.5 : 0);
          if (score > best) { best = score; side = k; }
        }
        if (side) this.stats.tries++, this.pass = { id: ahead.id, side, until: time + 7 };
      }
    }
    if (this.pass) {
      const o = others.find((x) => x.id === this.pass!.id)!;
      target = clamp(o.d + this.pass.side * (SIDE + 0.35), lo, hi);
      this.hurry = 1.5;
      this.defendSide = 0;
    } else if (behind && !this.cool && back < 14 && behind.v > v - 1 && toCorner > 60 && toCorner < 380 && this.speedDrop(p.s, toCorner, v)) {
      // ── Defensa: una sola maniobra, al interior de la próxima frenada ──
      if (!this.defendSide) { this.defendSide = this.rnd() < this.who.defend ? inside : 9; if (this.defendSide !== 9) this.stats.defends++; }
      if (this.defendSide === inside) target = clamp(lineAt + inside * 2.6, lo, hi);
    } else if (toCorner < 5) this.defendSide = 0;

    this.packed = others.filter((o) => Math.abs(road.wrap(o.s - p.s)) < 35).length >= 3;

    // ── No tocarse ──
    for (const o of others) {
      const ds = road.wrap(o.s - p.s), side = Math.abs(o.d - p.d);
      if (Math.abs(ds) < LEN + 1 + Math.max(0, (ds > 0 ? v - o.v : o.v - v)) * 0.4 && side > 1.3) {
        // En paralelo: cada uno deja sitio al otro
        if (o.d > p.d) hi = Math.min(hi, Math.max(o.d - SIDE, lo)); else lo = Math.max(lo, Math.min(o.d + SIDE, hi));
        this.hurry = 1.6;
        // El de dentro ya ha metido el coche: la curva es suya y el de fuera levanta
        if (toCorner < 40 && Math.sign(o.d - p.d) === inside && ds > -LEN * 0.6 && ds < LEN) this.vLimit = Math.min(this.vLimit, Math.max(o.v - 3, 8));
      }
      const g = ds - LEN;
      if (ds > LEN * 0.5 && g < 70 && side < SIDE - 0.35) {
        // Detrás: se frena lo justo para no alcanzarlo
        const want = 1.5 + v * 0.045 * (1.3 - 0.5 * this.who.attack);
        this.vLimit = Math.min(this.vLimit, g > want ? Math.sqrt(o.v * o.v + 2 * 22 * (g - want)) : o.v - (want - g) * 1.2);
      }
    }
    target = lo > hi ? (lo + hi) / 2 : clamp(target, lo, hi);
    this.want = target - lineAt;

    // ── Fallos: frenar tarde en una curva ──
    const c = track.meta.corners?.findIndex((k) => road.wrap(k.apex - p.s) > 0 && road.wrap(k.apex - p.s) < 170) ?? -1;
    if (c !== this.cornerSeen) {
      this.cornerSeen = c;
      this.late = 0;
      const n = track.meta.corners?.length ?? 1, pressure = back < 12 ? 1.6 : 1;
      if (c >= 0 && !this.cool && time > 5 && this.rnd() < (DIFFICULTIES[this.difficulty].errorsPerLap * this.who.errors * pressure) / n) { this.late = 9 + this.rnd() * 12 + (0.87 - this.grip) * 110; this.stats.mistakes++; }
    }

    // ── Atascado o del revés ──
    const f = car.quat.rotate(this.fwd.set(0, 0, 1)), wrong = f.x * track.tx[p.i] + f.z * track.tz[p.i] < -0.2;
    this.stuckFor = v < 2.5 || wrong ? this.stuckFor + dt : 0;
    if (this.stuckFor > 3) this.stuck = true;
  }

  private speedAt(s: number) { return this.road.at(this.profile, s); }
  /** ¿Es una curva de frenada (no una curva a fondo)? */
  private speedDrop(s: number, dist: number, v: number) { return this.speedAt(s + dist + 15) < v * 0.8; }

  /** Volante y pedales, en cada paso de física. */
  control(car: Vehicle, dt: number, out: VehicleInput) {
    const { road, proj: p } = this, { track } = road;
    track.project(car.pos.x, car.pos.z, p, p.i);
    const v = Math.max(0, car.telemetry.speed);
    const rate = (1.2 + v * 0.045) * this.hurry * dt;
    this.shift += clamp(this.want - this.shift, -rate, rate);
    const look = 7 + v * 0.4;
    const s2 = p.s + look, i2 = track.indexAt(((s2 % track.length) + track.length) % track.length);
    const off = clamp(road.at(road.line.offset, s2) + this.shift, -(track.wR[i2] - 1.1), track.wL[i2] - 1.1);
    const tgt = track.pointAt(s2, off);
    const f = car.quat.rotate(this.fwd.set(0, 0, 1));
    let ang = Math.atan2(tgt.pos.x - car.pos.x, tgt.pos.z - car.pos.z) - Math.atan2(f.x, f.z);
    while (ang > Math.PI) ang -= 2 * Math.PI;
    while (ang < -Math.PI) ang += 2 * Math.PI;
    out.steer = clamp(Math.atan((2 * car.cfg.wheelbase * Math.sin(ang)) / look) / car.cfg.steering.maxAngle, -1, 1);

    // Velocidad: la del perfil un instante por delante; fuera de la trazada las curvas son más cerradas
    let vt = this.speedAt(p.s + v * 0.09 - this.late);
    const away = Math.abs(p.d - road.at(road.line.offset, p.s));
    if (vt < 90) vt *= 1 - Math.min(0.22, Math.max(0, away - 0.6) * 0.036);
    const mid = road.at(this.middle, p.s + v * 0.09);
    if (mid < vt) vt += (mid - vt) * (this.pass ? (this.packed ? 0.75 : 0.3) : this.hurry > 1 ? 1 : clamp((away - 1) / 3, 0, 1));
    if (p.dist > track.width(p.i, p.d) + 0.8) vt = Math.min(vt * 0.8, 45); // por la hierba, con calma
    vt = Math.min(vt * this.ease, Math.max(0, this.vLimit));
    const e = vt - v;
    out.throttle = clamp(0.25 + e * 0.55, 0, 1);
    out.brake = clamp(-e * 0.28 - 0.08, 0, 1);
    if (out.brake > 0) out.throttle = 0;
  }
}
