import type { CarConfig } from '../../../config/car.config';

/**
 * Neumático Pacejka simplificado con deslizamiento combinado.
 *
 * Se normalizan los deslizamientos por su valor de pico:
 *   σx = κ / κpico,   σy = tan α / tan αpico,   σ = |(σx, σy)|
 * y una única curva "fórmula mágica" f(σ) = sin(C·atan(B·σ)), con B elegido para
 * que el pico esté en σ = 1, reparte la fuerza en la dirección del deslizamiento.
 * Así el agarre longitudinal y lateral comparten la elipse de fricción.
 */
export class TyreModel {
  readonly B: number;
  readonly C: number;
  readonly kp: number;
  readonly tanAp: number;

  constructor(private cfg: CarConfig['tyre']) {
    this.C = cfg.shape;
    this.B = Math.tan(Math.PI / (2 * this.C));
    this.kp = cfg.peakSlipRatio;
    this.tanAp = Math.tan(cfg.peakSlipAngle);
  }

  /** Fuerza pico (N) para una carga, con sensibilidad a la carga. */
  peakForce(fz: number, gripMul: number, widthScale = 1): number {
    if (fz <= 0) return 0;
    const r = this.cfg.refLoad * widthScale;
    return this.cfg.mu * r * Math.pow(fz / r, this.cfg.loadExponent) * gripMul;
  }

  /** f(σ)/σ, finita en σ → 0. */
  private shapeOverSigma(s: number): number {
    if (s < 1e-6) return this.C * this.B;
    return Math.sin(this.C * Math.atan(this.B * s)) / s;
  }

  /**
   * Fuerzas en el plano de la rueda.
   * @param kappa deslizamiento longitudinal (+ = la rueda gira más rápido que el suelo)
   * @param tanAlpha tangente del ángulo de deriva (+ = la rueda se desliza hacia +lateral)
   * @param fmax fuerza pico ya calculada con peakForce
   * @returns fx (+ adelante) y fy (opuesta al deslizamiento lateral)
   */
  forces(kappa: number, tanAlpha: number, fmax: number, out: { fx: number; fy: number }): void {
    const sx = kappa / this.kp;
    const sy = tanAlpha / this.tanAp;
    const s = Math.hypot(sx, sy);
    const k = fmax * this.shapeOverSigma(s);
    out.fx = k * sx;
    out.fy = -k * sy;
  }
}
