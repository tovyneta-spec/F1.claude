import { V3 } from '@v10/shared';
import type { CarConfig } from '../../../config/car.config';
import type { AeroEnv } from './vehicle';

export interface CarPose {
  pos: V3;
  /** Dirección de avance (unitaria). */
  fwd: V3;
  speed: number;
}

/**
 * Rebufo: cono detrás de cada coche. Dentro, menos resistencia (rebufo) y menos
 * carga (aire sucio). Función pura: recibe las posturas de los demás coches.
 */
export function computeAeroEnv(self: CarPose, others: readonly CarPose[], cfg: CarConfig['aero']['slipstream'], out: AeroEnv): AeroEnv {
  let drag = 0, df = 0;
  const d = new V3();
  for (const o of others) {
    if (o.speed < 15) continue;
    d.copy(self.pos).sub(o.pos);
    const behind = -d.dot(o.fwd); // >0 si self está detrás de o
    if (behind <= 2 || behind > cfg.length) continue;
    const lateral = Math.sqrt(Math.max(0, d.lenSq() - behind * behind));
    const half = 1.0 + (cfg.halfWidth - 1.0) * (behind / cfg.length);
    if (lateral > half) continue;
    const along = 1 - behind / cfg.length; // más fuerte cerca
    const across = 1 - lateral / half;
    const k = along * across * Math.min(1, o.speed / 50);
    drag = Math.max(drag, k * cfg.maxDragReduction);
    df = Math.max(df, k * cfg.maxDownforceLoss);
  }
  out.dragMul = 1 - drag;
  out.downforceMul = 1 - df;
  return out;
}
