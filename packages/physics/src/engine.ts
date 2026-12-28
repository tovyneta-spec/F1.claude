import type { CarConfig } from '../../../config/car.config';

export const RPM_TO_RADS = (2 * Math.PI) / 60;
export const RADS_TO_RPM = 60 / (2 * Math.PI);

/** Interpolación lineal en una tabla [x, y] ordenada. */
export function table(t: readonly (readonly [number, number])[], x: number): number {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    if (x <= t[i][0]) {
      const [x0, y0] = t[i - 1], [x1, y1] = t[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return t[t.length - 1][1];
}

/** V10 atmosférico: par a plena carga, pérdidas (freno motor) y limitador. */
export class Engine {
  omega: number;
  limiterCut = false;
  constructor(private cfg: CarConfig['engine']) {
    this.omega = cfg.idleRpm * RPM_TO_RADS;
  }
  get rpm(): number { return this.omega * RADS_TO_RPM; }

  fullTorque(rpm: number): number { return table(this.cfg.torqueCurve, rpm); }
  friction(rpm: number): number { return -(this.cfg.frictionA + this.cfg.frictionB * Math.max(rpm, 0)); }

  /**
   * Par neto en el cigüeñal.
   * @param throttle 0..1 ya filtrado por las ayudas
   * @param cut corte de encendido (cambio de marcha)
   */
  torque(throttle: number, cut: boolean): number {
    const rpm = this.rpm;
    if (rpm > this.cfg.limiterRpm) this.limiterCut = true;
    else if (rpm < this.cfg.limiterRpm - 150) this.limiterCut = false;
    // Ralentí: el motor nunca se cala; se sostiene a idleRpm.
    let thr = throttle;
    if (rpm < this.cfg.idleRpm) thr = Math.max(thr, Math.min(1, (this.cfg.idleRpm - rpm) / 400));
    // La curva de par es par neto (de banco); sin gas, solo quedan las pérdidas.
    if (cut || this.limiterCut) return this.friction(rpm);
    // Mapa de pedal progresivo: el primer tramo del pedal ya da par útil.
    const f = 1 - (1 - thr) * (1 - thr);
    return f * this.fullTorque(rpm) + (1 - f) * this.friction(rpm);
  }
}
