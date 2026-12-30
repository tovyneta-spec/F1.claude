import { V3, Quat } from '../math';
import { type CarState, newCarState, STATE_RATE_HZ, FLAG_TELEPORT_MASK } from './protocol';

/** Pose y estado visual de un coche remoto en un instante. */
export interface RemoteSample {
  pos: V3;
  quat: Quat;
  vel: V3;
  angVel: V3;
  steer: number;
  rpm: number;
  gear: number;
  throttle: number;
  brake: number;
  drs: number;
  /** Bits de estado del último mensaje (recolocaciones, compuesto). */
  flags: number;
  comp: number[];
  disc: number[];
  /** El instante pedido es posterior al último estado recibido. */
  extrapolating: boolean;
}

export function newRemoteSample(): RemoteSample {
  return {
    pos: new V3(), quat: new Quat(), vel: new V3(), angVel: new V3(), steer: 0, rpm: 0, gear: 0,
    throttle: 0, brake: 0, drs: 0, flags: 0, comp: [0, 0, 0, 0], disc: [0, 0, 0, 0], extrapolating: false,
  };
}

const MAX_SNAPS = 48;

export interface BufferOptions {
  /** Percentil de la edad de llegada que cubre el retardo (el resto se extrapola). */
  percentile: number;
  maxExtrapMs: number;
  smoothMs: number;
  maxDelayMs: number;
}
/**
 * Por defecto los rivales se dibujan EN EL PRESENTE (retardo 0, extrapolando
 * desde el último estado con su velocidad, aceleración y giro). Medido con 100 ms
 * entre clientes y un 2 % de paquetes retrasados (tests/net/interpolation.test.ts):
 * error típico de 1 cm y p95 de 16 cm respecto a donde está el coche AHORA.
 * Con un búfer de interpolación el dibujo es más suave pero el rival aparece
 * siempre ~150 ms en el pasado (≈ 9-13 m detrás a 200-300 km/h): en una lucha
 * rueda con rueda, cada piloto vería al otro por detrás. El modo con retardo
 * sigue disponible (maxDelayMs > 0).
 */
export const DEFAULT_BUFFER: BufferOptions = { percentile: 0.75, maxExtrapMs: 1000, smoothMs: 120, maxDelayMs: 0 };

/**
 * Búfer de estados de un coche remoto.
 * - Se dibuja en la hora del servidor menos un retardo (0 por defecto: presente).
 *   Dentro de los datos recibidos se interpola con curvas de Hermite (posición y
 *   velocidad) y slerp (giro); más allá se extrapola con velocidad y giro, como
 *   mucho `maxExtrapMs`.
 * - Con retardo > 0, este se adapta a lo que tardan en llegar los paquetes y
 *   cambia despacio para que el tiempo no dé saltos.
 * - Cuando llega un dato que corrige lo dibujado, la diferencia se reparte en
 *   `smoothMs` (sin teletransportes).
 */
export class SnapshotBuffer {
  constructor(readonly opt: BufferOptions = DEFAULT_BUFFER) {}
  readonly snaps: CarState[] = [];
  private ages: number[] = [];
  delay = 100;
  private delayInit = false;
  private lastT: number | null = null;
  private readonly lastRaw = newRemoteSample();
  private readonly tmp = newRemoteSample();
  readonly offPos = new V3();
  readonly offQuat = new Quat();
  private readonly _q = new Quat();
  /** Estadística: muestras pedidas y cuántas fueron extrapoladas. */
  samples = 0;
  extrapolated = 0;
  teleports = 0;

  push(s: CarState, arrivalServerTime: number): void {
    // Recolocación (volver a pista, parrilla): se descarta lo anterior y se salta
    const prev = this.snaps[this.snaps.length - 1];
    if (prev && (prev.flags & FLAG_TELEPORT_MASK) !== (s.flags & FLAG_TELEPORT_MASK) && s.time > prev.time) {
      this.snaps.length = 0;
      this.lastT = null;
      this.offPos.set(0, 0, 0);
      this.offQuat.set(0, 0, 0, 1);
      this.teleports++;
    }
    const last = this.snaps[this.snaps.length - 1];
    if (last && s.time <= last.time) {
      // El mismo estado llega dos veces (directo y por el servidor), y por la vía directa pueden llegar
      // desordenados: se ignora lo repetido, lo muy viejo y lo anterior a una recolocación
      if (s.time < this.snaps[0].time || (last.flags & FLAG_TELEPORT_MASK) !== (s.flags & FLAG_TELEPORT_MASK) || this.snaps.some((x) => x.time === s.time)) return;
      let i = this.snaps.length - 1;
      while (i > 0 && this.snaps[i - 1].time > s.time) i--;
      this.snaps.splice(i, 0, copyState(s));
    } else this.snaps.push(copyState(s));
    if (this.snaps.length > MAX_SNAPS) this.snaps.shift();

    this.ages.push(arrivalServerTime - s.time);
    if (this.ages.length > 90) this.ages.shift();
    if (!this.delayInit && this.ages.length >= 3) { this.delay = this.targetDelay(); this.delayInit = true; }

    // Continuidad: si lo que se mostraba ya no coincide con los datos nuevos,
    // se guarda la diferencia como desfase visual que se desvanece.
    if (this.lastT !== null) {
      this.raw(this.lastT, this.tmp);
      this.offPos.add(this.lastRaw.pos).sub(this.tmp.pos);
      this._q.copy(this.tmp.quat).conjugate();
      this.offQuat.multiply(this.offQuat, this._q.multiply(this.lastRaw.quat, this._q)).normalize();
      copySample(this.tmp, this.lastRaw);
    }
  }

  /** Retardo objetivo: percentil 95 de la edad de llegada + medio intervalo de envío. */
  targetDelay(): number {
    if (this.ages.length === 0) return 100;
    const a = [...this.ages].sort((x, y) => x - y);
    const p = a[Math.min(a.length - 1, Math.floor(a.length * this.opt.percentile))];
    return Math.max(Math.min(40, this.opt.maxDelayMs), Math.min(this.opt.maxDelayMs, p + 500 / STATE_RATE_HZ + 5));
  }

  /** Hora (servidor) a la que se dibuja este coche, con el retardo adaptativo. */
  renderTime(serverNow: number, dtMs: number): number {
    const target = this.targetDelay();
    // El reloj de reproducción va entre un 92 % y un 108 % de la velocidad real
    const maxStep = dtMs * 0.08;
    this.delay += Math.max(-maxStep, Math.min(maxStep, target - this.delay));
    return serverNow - this.delay;
  }

  /** Muestra suavizada para dibujar (y para los contactos: chocas con lo que ves). */
  sample(t: number, dtMs: number, out: RemoteSample): boolean {
    if (this.snaps.length === 0) return false;
    this.raw(t, out);
    copySample(out, this.lastRaw);
    this.lastT = t;
    this.samples++;
    if (out.extrapolating) this.extrapolated++;
    const k = Math.exp(-Math.max(0, dtMs) / this.opt.smoothMs);
    this.offPos.scale(k);
    this._q.set(0, 0, 0, 1);
    this.offQuat.slerp(this._q, 1 - k);
    out.pos.add(this.offPos);
    out.quat.multiply(this.offQuat, out.quat).normalize();
    return true;
  }

  /** Estado sin suavizar en el instante t. */
  raw(t: number, out: RemoteSample): void {
    const S = this.snaps;
    const first = S[0], last = S[S.length - 1];
    out.extrapolating = false;
    if (t <= first.time || S.length === 1) {
      fromState(t <= first.time ? first : last, out);
      if (t > last.time) this.extrapolate(last, t, out);
      return;
    }
    if (t >= last.time) { fromState(last, out); this.extrapolate(last, t, out); return; }
    let i = S.length - 2;
    while (i > 0 && S[i].time > t) i--;
    const a = S[i], b = S[i + 1];
    const span = b.time - a.time;
    const u = (t - a.time) / span;
    const h = span / 1000;
    const u2 = u * u, u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
    out.pos.set(
      h00 * a.px + h10 * h * a.vx + h01 * b.px + h11 * h * b.vx,
      h00 * a.py + h10 * h * a.vy + h01 * b.py + h11 * h * b.vy,
      h00 * a.pz + h10 * h * a.vz + h01 * b.pz + h11 * h * b.vz,
    );
    out.quat.set(a.qx, a.qy, a.qz, a.qw).slerp(this._q.set(b.qx, b.qy, b.qz, b.qw), u);
    const l = (x: number, y: number) => x + (y - x) * u;
    out.vel.set(l(a.vx, b.vx), l(a.vy, b.vy), l(a.vz, b.vz));
    out.angVel.set(l(a.wx, b.wx), l(a.wy, b.wy), l(a.wz, b.wz));
    out.steer = l(a.steer, b.steer); out.rpm = l(a.rpm, b.rpm);
    out.throttle = l(a.throttle, b.throttle); out.brake = l(a.brake, b.brake); out.drs = l(a.drs, b.drs);
    out.gear = u < 0.5 ? a.gear : b.gear;
    out.flags = b.flags;
    for (let k = 0; k < 4; k++) { out.comp[k] = l(a.comp[k], b.comp[k]); out.disc[k] = l(a.disc[k], b.disc[k]); }
  }

  private extrapolate(s: CarState, t: number, out: RemoteSample): void {
    const dt = Math.min(t - s.time, this.opt.maxExtrapMs) / 1000;
    out.pos.addScaled(out.vel, dt);
    // Aceleración de los últimos ~100 ms: en curva (4 g) la recta se desviaría medio metro en 150 ms
    const S = this.snaps;
    let k = S.length - 1;
    while (k > 0 && s.time - S[k].time < 60) k--;
    const h = (s.time - S[k].time) / 1000;
    if (h > 0.02 && h < 0.3) {
      const ax = (s.vx - S[k].vx) / h, ay = (s.vy - S[k].vy) / h, az = (s.vz - S[k].vz) / h;
      if (Math.hypot(ax, ay, az) < 65) { // más es un golpe, no conducción
        const da = Math.min(dt, 0.3), dp = 0.5 * da * da + da * (dt - da);
        out.pos.x += ax * dp; out.pos.y += ay * dp * 0.5; out.pos.z += az * dp;
        out.vel.x += ax * da; out.vel.y += ay * da * 0.5; out.vel.z += az * da;
      }
    }
    out.quat.integrate(out.angVel, dt);
    out.extrapolating = true;
  }

  /** Último estado recibido (o null). */
  latest(): CarState | null { return this.snaps[this.snaps.length - 1] ?? null; }

  /** Edad media de los datos al llegar (latencia de extremo a extremo, ms). */
  meanAge(): number { return this.ages.length ? this.ages.reduce((a, b) => a + b, 0) / this.ages.length : 0; }
}

function fromState(s: CarState, out: RemoteSample): void {
  out.pos.set(s.px, s.py, s.pz);
  out.quat.set(s.qx, s.qy, s.qz, s.qw);
  out.vel.set(s.vx, s.vy, s.vz);
  out.angVel.set(s.wx, s.wy, s.wz);
  out.steer = s.steer; out.rpm = s.rpm; out.gear = s.gear;
  out.throttle = s.throttle; out.brake = s.brake; out.drs = s.drs; out.flags = s.flags;
  for (let k = 0; k < 4; k++) { out.comp[k] = s.comp[k]; out.disc[k] = s.disc[k]; }
}

function copyState(s: CarState): CarState {
  const c = newCarState();
  Object.assign(c, s);
  c.comp = [...s.comp] as CarState['comp'];
  c.disc = [...s.disc] as CarState['disc'];
  return c;
}

function copySample(a: RemoteSample, b: RemoteSample): void {
  b.pos.copy(a.pos); b.quat.copy(a.quat); b.vel.copy(a.vel); b.angVel.copy(a.angVel);
  b.steer = a.steer; b.rpm = a.rpm; b.gear = a.gear; b.throttle = a.throttle; b.brake = a.brake; b.drs = a.drs;
  for (let k = 0; k < 4; k++) { b.comp[k] = a.comp[k]; b.disc[k] = a.disc[k]; }
  b.extrapolating = a.extrapolating;
}
