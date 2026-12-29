import { V3, clamp } from '@v10/shared';
import type { Vehicle, VehicleInput } from '@v10/physics';
import type { CarConfig } from '../../../config/car.config';
import type { RacingLineData } from './racingLine';
import { computeSpeedProfile } from './speedProfile';
import type { Projection, Track } from './track';

/**
 * Ayudas del modo principiante: frena antes de las curvas aunque no se suelte
 * el acelerador, y empuja un poco el volante cuando el coche va a salirse.
 * Solo toca los mandos; las físicas son las de siempre.
 */
export class Coach {
  /** Velocidad segura en cada punto (también colorea la trazada). */
  readonly profile: Float64Array;
  /** Está frenando por el jugador. */
  braking = false;
  /** Segundos seguidos atascado o del revés. */
  private stuck = 0;
  private readonly fwd = new V3();

  constructor(private track: Track, private cfg: CarConfig, private line: RacingLineData) {
    this.profile = computeSpeedProfile(track, cfg, cfg.beginner.coachGrip, line, false);
  }

  private at(a: Float64Array, s: number) {
    const t = this.track, ss = ((s % t.length) + t.length) % t.length, i = t.indexAt(ss), j = (i + 1) % t.n;
    return a[i] + (a[j] - a[i]) * clamp(ss - t.s[i], 0, 1);
  }

  /** Corrige `io` (lo que pide el jugador) antes de dárselo al coche. `p`: el coche proyectado sobre la pista. */
  assist(car: Vehicle, p: Projection, io: VehicleInput): void {
    const { track, cfg } = this, v = car.telemetry.speed;
    this.braking = false;
    if (v < 3) return;
    const f = car.quat.rotate(this.fwd.set(0, 0, 1)), i = p.i;
    const along = f.x * track.tx[i] + f.z * track.tz[i];
    if (along < 0.2) return; // cruzado o del revés: no se interviene
    // ── Velocidad: la del perfil un instante por delante; lejos de la trazada las curvas son más cerradas
    let vt = this.at(this.profile, p.s + v * 0.15);
    const away = Math.abs(p.d - this.at(this.line.offset, p.s));
    if (vt < 85) vt *= 1 - Math.min(0.2, Math.max(0, away - 1) * 0.03);
    const e = vt - v;
    io.throttle = Math.min(io.throttle, clamp(0.35 + e * 0.5, 0, 1));
    const b = clamp(-e * 0.25 - 0.1, 0, 1);
    if (b > io.brake) { io.brake = b; this.braking = b > 0.08; }
    // ── Dirección: si en unas décimas estará fuera, empuja hacia la trazada
    const T = 0.9, look = v * T, s2 = p.s + look, j = track.indexAt(((s2 % track.length) + track.length) % track.length);
    const x = car.pos.x + car.vel.x * T, z = car.pos.z + car.vel.z * T;
    // Desvío lateral previsto si no se girase, menos lo que ya pide el volante
    const yaw = (v * io.steer * cfg.steering.maxAngle) / cfg.wheelbase;
    const q = track.pointAt(s2, 0), nx = track.tz[j], nz = -track.tx[j];
    const d = (x - q.pos.x) * nx + (z - q.pos.z) * nz + 0.5 * v * yaw * T * T;
    const lo = -(track.wR[j] - 1.6), hi = track.wL[j] - 1.6, out = d > hi ? d - hi : d < lo ? d - lo : 0;
    if (out) {
      const need = (-out / (0.5 * v * T * T)) * cfg.wheelbase / v / cfg.steering.maxAngle;
      io.steer = clamp(io.steer + need * cfg.beginner.laneHelp, -1, 1);
    }
  }

  /** ¿Hay que devolver el coche a la pista? Atascado con el gas pisado o en la escapatoria, o del revés. */
  needsRescue(car: Vehicle, p: Projection, throttle: boolean, dt: number): boolean {
    const t = this.track, v = Math.abs(car.telemetry.speed), f = car.quat.rotate(this.fwd.set(0, 0, 1));
    const wrong = f.x * t.tx[p.i] + f.z * t.tz[p.i] < -0.3, off = p.dist > t.width(p.i, p.d) + 1.5;
    this.stuck = (v < 2.5 && (throttle || off)) || wrong ? this.stuck + dt : 0;
    if (this.stuck < this.cfg.beginner.rescueAfter) return false;
    this.stuck = 0;
    return true;
  }
}
