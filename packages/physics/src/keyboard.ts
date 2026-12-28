import { clamp, moveTowards } from '@v10/shared';
import type { CarConfig } from '../../../config/car.config';
import { table } from './engine';
import type { VehicleInput } from './vehicle';

/** Estado digital de las acciones (teclado). Un mando dará valores analógicos directos. */
export interface DigitalControls {
  left: boolean;
  right: boolean;
  throttle: boolean;
  brake: boolean;
}

/**
 * Convierte teclas (todo o nada) en entrada analógica:
 * - Dirección progresiva: límite y velocidad de giro según la velocidad,
 *   retorno suave al centro.
 * - Acelerador y freno con rampa de subida y bajada.
 */
export class KeyboardFilter {
  steer = 0;
  throttle = 0;
  brake = 0;
  constructor(private cfg: CarConfig['keyboard']) {}

  reset(): void { this.steer = this.throttle = this.brake = 0; }

  update(dt: number, keys: DigitalControls, speedMs: number, out: VehicleInput): VehicleInput {
    const kmh = Math.abs(speedMs) * 3.6;
    const limit = table(this.cfg.steerLimit, kmh);
    const rate = table(this.cfg.steerRate, kmh) * limit;
    const dir = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
    if (dir !== 0) {
      const target = dir * limit;
      // Contravolante más rápido que el giro normal
      const opposing = Math.sign(this.steer) !== 0 && Math.sign(this.steer) !== dir;
      this.steer = moveTowards(this.steer, target, opposing ? rate + this.cfg.returnRate * limit : rate, dt);
    } else {
      this.steer = moveTowards(this.steer, 0, this.cfg.returnRate * Math.max(limit, Math.abs(this.steer)), dt);
    }
    this.steer = clamp(this.steer, -1, 1);
    this.throttle = moveTowards(this.throttle, keys.throttle ? 1 : 0, keys.throttle ? this.cfg.throttleRise : this.cfg.throttleFall, dt);
    this.brake = moveTowards(this.brake, keys.brake ? 1 : 0, keys.brake ? this.cfg.brakeRise : this.cfg.brakeFall, dt);
    out.steer = this.steer;
    out.throttle = this.throttle;
    out.brake = this.brake;
    return out;
  }
}
