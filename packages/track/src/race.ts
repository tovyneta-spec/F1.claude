import type { Quat, V3, ResultRow, Standing } from '@v10/shared';
import type { Projection, Track } from './track';
import { LapTimer } from './timing';

/** Ningún coche pasa de aquí (m/s): un avance mayor no es conducir. */
const MAX_SPEED = 108;
/** Cada cuántos metros se anota el tiempo de paso (para las diferencias). */
const CP = 50;
/** Tras el primero en meta, los demás tienen este margen para acabar su vuelta (s). */
export const FINISH_WINDOW = 180;

interface Car {
  id: number;
  /** Metros recorridos desde la línea de meta (negativo en la parrilla). */
  dist: number;
  /** Máximo alcanzado: dar marcha atrás por meta no suma vueltas. */
  best: number;
  s: number;
  t: number;
  hint: number;
  /** Hora de cada paso por meta (el 0 es el de salida). */
  cross: number[];
  cps: number[];
  timer: LapTimer;
  penalty: number;
  bestLap: number | null;
  lastLap: number | null;
  finishedAt: number | null;
  out: boolean;
}

/**
 * Carrera: progreso, vueltas, atajos, posiciones y resultado a partir de los
 * estados que envía cada coche. Pura: la ejecuta el servidor, y los tests.
 * Todos los tiempos, en segundos.
 */
export class Race {
  private readonly cars = new Map<number, Car>();
  /** Hora a la que el ganador cruza la meta. */
  flagAt: number | null = null;
  private readonly proj: Projection = { i: 0, s: 0, d: 0, dist: 0 };

  /**
   * @param grid identificadores en orden de parrilla
   * @param wheels posición de las cuatro ruedas [x, z] en ejes del coche (límites de pista)
   */
  constructor(private track: Track, grid: { id: number; s: number }[], readonly laps: number, readonly startAt: number, private wheels: [number, number][], zoneIdeal: number[] = []) {
    for (const g of grid) {
      const dist = g.s > track.length / 2 ? g.s - track.length : g.s;
      this.cars.set(g.id, { id: g.id, dist, best: dist, s: g.s, t: startAt, hint: -1, cross: dist >= 0 ? [startAt] : [], cps: [], timer: new LapTimer(track, zoneIdeal), penalty: 0, bestLap: null, lastLap: null, finishedAt: null, out: false });
    }
  }

  has(id: number) { return this.cars.has(id); }

  /** Estado recibido de un coche en el instante `t`. */
  update(id: number, pos: V3, quat: Quat, t: number): void {
    const c = this.cars.get(id);
    if (!c || c.out || c.finishedAt !== null || t <= c.t || t < this.startAt) return;
    const L = this.track.length, p = this.track.project(pos.x, pos.z, this.proj, c.hint);
    const ds = ((((p.s - c.s + L / 2) % L) + L) % L) - L / 2;
    // Avance imposible (teletransporte): se ignora hasta que el tiempo pasado lo haga posible
    if (Math.abs(ds) > MAX_SPEED * (t - c.t) + 25) return;
    c.hint = p.i;
    const d0 = c.dist, t0 = c.t, s = p.s;
    c.dist += ds; c.s = s; c.t = t;

    // Atajos: el cronómetro necesita saber si las cuatro ruedas están fuera
    let out = p.dist > this.track.width(p.i, p.d) - 1;
    if (out) {
      const x = 1 - 2 * (quat.y * quat.y + quat.z * quat.z), xz = 2 * (quat.x * quat.z - quat.w * quat.y);
      const zx = 2 * (quat.x * quat.z + quat.w * quat.y), z = 1 - 2 * (quat.x * quat.x + quat.y * quat.y);
      for (const [wx, wz] of this.wheels) {
        this.track.project(pos.x + x * wx + zx * wz, pos.z + xz * wx + z * wz, p, c.hint);
        if (p.dist <= this.track.width(p.i, p.d) + 0.1) { out = false; break; }
      }
    }
    const pen = c.timer.penalty, lap = c.timer.lap, started = !Number.isNaN(c.timer.lapStart);
    c.timer.update(s, t, out);
    const now = c.timer.lap !== lap ? c.timer.last!.penalty : c.timer.penalty;
    if (started && now > pen) c.penalty += now - pen;

    if (c.dist <= c.best) return;
    const at = (m: number) => t0 + Math.max(0, (m - d0) / (c.dist - d0)) * (t - t0);
    for (let k = c.cps.length; k * CP <= c.dist; k++) c.cps.push(at(k * CP));
    c.best = c.dist;
    while (c.dist >= c.cross.length * L) {
      const tc = at(c.cross.length * L);
      c.cross.push(tc);
      const n = c.cross.length - 1; // vueltas completadas
      if (n === 0) continue;
      c.lastLap = tc - c.cross[n - 1];
      c.bestLap = Math.min(c.bestLap ?? Infinity, c.lastLap);
      // Gana quien completa la distancia; a partir de ahí, cada uno acaba al pasar por meta
      if (n >= this.laps || (this.flagAt !== null && tc >= this.flagAt)) {
        c.finishedAt = tc;
        if (this.flagAt === null || tc < this.flagAt) this.flagAt = tc;
        break;
      }
    }
  }

  retire(id: number) { const c = this.cars.get(id); if (c && c.finishedAt === null) c.out = true; }

  private lapsOf(c: Car) { return Math.max(0, c.cross.length - 1); }

  /** Orden actual: los que han acabado, los que corren y los retirados. */
  private order(): Car[] {
    const rank = (c: Car) => (c.finishedAt !== null ? 0 : c.out ? 2 : 1);
    return [...this.cars.values()].sort((a, b) => rank(a) - rank(b)
      || (rank(a) === 0 ? this.lapsOf(b) - this.lapsOf(a) || a.finishedAt! + a.penalty - (b.finishedAt! + b.penalty) : b.dist - a.dist));
  }

  standings(): Standing[] {
    const list = this.order(), L = this.track.length;
    /** Segundos que `b` va por detrás de `a`, medidos en el último punto por el que han pasado los dos. */
    const behind = (a: Car, b: Car): number | null => {
      if (a.finishedAt !== null && b.finishedAt !== null) return b.finishedAt + b.penalty - a.finishedAt - a.penalty;
      const k = Math.min(a.cps.length, b.cps.length) - 1;
      return k < 0 ? null : Math.max(0, b.cps[k] - a.cps[k]);
    };
    return list.map((c, i) => ({
      id: c.id,
      lap: Math.min(this.laps, Math.max(1, c.finishedAt !== null ? this.lapsOf(c) : c.cross.length)),
      gap: i === 0 || c.out ? null : behind(list[0], c),
      interval: i === 0 || c.out ? null : behind(list[i - 1], c),
      lapsDown: c.finishedAt !== null ? this.lapsOf(list[0]) - this.lapsOf(c) : Math.max(0, Math.floor((list[0].dist - c.dist) / L)),
      last: c.lastLap, best: c.bestLap, penalty: c.penalty,
      status: c.finishedAt !== null ? 'finished' : c.out ? 'out' : 'run',
    }));
  }

  /** ¿Han acabado todos (o se ha agotado el margen tras el ganador)? */
  over(now: number): boolean {
    if (this.flagAt !== null && now > this.flagAt + FINISH_WINDOW) return true;
    return [...this.cars.values()].every((c) => c.out || c.finishedAt !== null);
  }

  results(who: (id: number) => { name: string; livery: number }): ResultRow[] {
    return this.order().map((c) => ({
      id: c.id, ...who(c.id), laps: this.lapsOf(c), penalty: c.penalty, best: c.bestLap,
      time: c.finishedAt === null ? null : c.finishedAt - this.startAt + c.penalty,
    }));
  }
}

/** Puesto de parrilla: 8 m entre puestos, al tresbolillo. */
export function gridSpot(track: Track, slot: number) {
  const s = (track.meta.gridStart - slot * 8 + track.length) % track.length;
  return { s, ...track.pointAt(s, slot % 2 === 0 ? -2.2 : 2.2) };
}
