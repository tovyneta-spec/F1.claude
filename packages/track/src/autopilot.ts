import { V3, clamp } from '@v10/shared';
import type { Vehicle, VehicleInput } from '@v10/physics';
import type { Track, Projection } from './track';

/**
 * Piloto automático mínimo (seguimiento de la trazada + perfil de velocidad).
 * Herramienta de pruebas y capturas; los bots de verdad llegan en la fase 8.
 */
export class AutoPilot {
  readonly proj: Projection = { i: 0, s: 0, d: 0, dist: 0 };
  /** `line`: desplazamiento lateral de la trazada (m, + a la izquierda del eje), fijo o por muestra (trazada ideal). */
  constructor(private track: Track, private profile: Float64Array, private pace = 0.94, private line: number | Float64Array = 0) {}

  private offsetAt(s: number): number {
    if (typeof this.line === 'number') return this.line;
    const t = this.track;
    let ss = s % t.length; if (ss < 0) ss += t.length;
    const i = t.indexAt(ss), j = (i + 1) % t.n, u = ss - t.s[i];
    return this.line[i] + (this.line[j] - this.line[i]) * Math.min(1, Math.max(0, u));
  }

  update(car: Vehicle, out: VehicleInput): VehicleInput {
    const track = this.track, pr = this.proj;
    track.project(car.pos.x, car.pos.z, pr, pr.i);
    const v = car.telemetry.speed;
    const look = 8 + v * 0.45;
    const tgt = track.pointAt(pr.s + look, this.offsetAt(pr.s + look));
    const fwd = car.quat.rotate(new V3(0, 0, 1));
    let ang = Math.atan2(tgt.pos.x - car.pos.x, tgt.pos.z - car.pos.z) - Math.atan2(fwd.x, fwd.z);
    while (ang > Math.PI) ang -= 2 * Math.PI;
    while (ang < -Math.PI) ang += 2 * Math.PI;
    const delta = Math.atan((2 * car.cfg.wheelbase * Math.sin(ang)) / look);
    out.steer = clamp(delta / car.cfg.steering.maxAngle, -1, 1);
    let vt = Infinity;
    const brakeWin = 10 + (v * v) / 60;
    for (let k = 0; k < brakeWin; k += 4) {
      const vp = this.profile[track.pointAt(pr.s + k).i];
      vt = Math.min(vt, Math.sqrt(vp * vp + 60 * k));
    }
    vt *= this.pace;
    const e = vt - v;
    out.throttle = clamp(e * 0.5, 0, 1);
    out.brake = clamp(-e * 0.25, 0, 1);
    return out;
  }
}
