import { G } from '@v10/shared';
import type { CarConfig } from '../../../config/car.config';
import type { Track } from './track';
import type { RacingLineData } from './racingLine';

/**
 * Perfil de velocidad sobre una trazada (la ideal si se pasa `line`, si no el eje) a partir de la
 * capacidad del coche: diagrama g-g con carga aerodinámica y potencia. Pasada
 * hacia delante (aceleración) y hacia atrás (frenada). Lo usan la línea de
 * frenada con color y los bots (sin la pasada de aceleración, `accelLimit = false`:
 * así van a fondo en las rectas y el perfil solo les dice cuándo frenar).
 */
export function computeSpeedProfile(track: Track, cfg: CarConfig, gripFactor = 0.92, line?: RacingLineData, accelLimit = true): Float64Array {
  const n = track.n;
  const curv = line ? line.curvature : track.curvature;
  const m = cfg.mass;
  const kL = 0.5 * cfg.aero.airDensity * cfg.aero.liftArea;
  const kD = 0.5 * cfg.aero.airDensity * cfg.aero.dragArea;
  const mu = cfg.tyre.mu * gripFactor;
  // μ efectivo decrece con la carga (sensibilidad), aproximado por velocidad
  const muAt = (v: number) => mu * Math.pow((m * G + kL * v * v) / (m * G), cfg.tyre.loadExponent - 1);
  const aLatMax = (v: number) => muAt(v) * (G + (kL * v * v) / m);
  const power = 708_000 * cfg.drivetrain.efficiency;
  const vMax = 345 / 3.6;
  const v = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const k = Math.abs(curv[i]);
    // v²·k = aLat(v) → resolver por iteración de punto fijo
    let vi = vMax;
    if (k > 1e-5) for (let it = 0; it < 30; it++) vi = Math.min(vMax, Math.sqrt(aLatMax(vi) / k));
    v[i] = vi;
  }
  const ds = line ? (i: number) => line.ds[i] : (i: number) => { const j = (i + 1) % n; const d = track.s[j] - track.s[i]; return d > 0 ? d : track.length - track.s[i]; };
  // Dos vueltas para resolver el cierre del circuito
  for (let lap = 0; lap < 2; lap++) {
    if (accelLimit) for (let c = 0; c < n; c++) {
      const i = c, j = (c + 1) % n;
      const vi = v[i];
      const aLat = vi * vi * Math.abs(curv[i]);
      const aTot = aLatMax(vi);
      const left = Math.sqrt(Math.max(0, 1 - (aLat / aTot) ** 2));
      const aTrac = Math.min(muAt(vi) * G * 0.55 * 1.15, power / Math.max(vi, 5) / m) * left - (kD * vi * vi) / m;
      v[j] = Math.min(v[j], Math.sqrt(Math.max(0, vi * vi + 2 * Math.max(aTrac, 0) * ds(i))));
    }
    for (let c = n - 1; c >= 0; c--) {
      const i = c, j = (c + 1) % n;
      const vj = v[j];
      const aLat = vj * vj * Math.abs(curv[j]);
      const aTot = aLatMax(vj);
      const left = Math.sqrt(Math.max(0, 1 - (aLat / aTot) ** 2));
      const aBrake = aTot * left + (kD * vj * vj) / m;
      v[i] = Math.min(v[i], Math.sqrt(vj * vj + 2 * aBrake * ds(i)));
    }
  }
  return v;
}
