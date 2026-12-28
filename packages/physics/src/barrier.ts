import { V3, Quat, clamp } from '@v10/shared';

/** Contacto de un punto con una barrera (lo calcula el circuito). */
export interface BarrierHit {
  /** Penetración (m, > 0 = dentro del muro). */
  depth: number;
  /** Normal horizontal del muro, hacia la pista. */
  nx: number;
  nz: number;
  /** 0 = neumáticos, 1 = hormigón. */
  type: number;
}

/** Superficie con barreras. Lo implementa el circuito; las físicas no saben de pistas. */
export interface Barriers {
  barrierContact(x: number, z: number, out: BarrierHit): boolean;
}

export const hasBarriers = (s: unknown): s is Barriers => typeof (s as Barriers)?.barrierContact === 'function';

/** Respuesta de cada tipo de barrera. */
export interface BarrierMaterial {
  /** Rigidez del muelle de penetración (N/m). */
  stiffness: number;
  /** Fuerza máxima del muelle (N). */
  maxSpring: number;
  /** Coeficiente de restitución del impulso. */
  restitution: number;
  /** Rozamiento tangencial (raspar el muro). */
  friction: number;
}

/** Neumáticos: blandos, absorben y frenan (más rozamiento). Hormigón: duro, rebota algo y se desliza. */
export const BARRIER_MATERIALS: [BarrierMaterial, BarrierMaterial] = [
  { stiffness: 250_000, maxSpring: 120_000, restitution: 0.08, friction: 0.75 },
  { stiffness: 1_500_000, maxSpring: 400_000, restitution: 0.25, friction: 0.3 },
];

/** Puntos de la huella del coche en planta (m): adelante +z, izquierda +x. */
const FOOTPRINT: [number, number][] = [
  [0.95, 3.0], [-0.95, 3.0], [1.0, 1.1], [-1.0, 1.1], [1.0, -1.2], [-1.0, -1.2], [0.85, -2.4], [-0.85, -2.4],
];

export interface BarrierBody {
  readonly pos: V3;
  readonly quat: Quat;
  readonly vel: V3;
  readonly angVel: V3;
  readonly cfg: { mass: number; inertia: { yaw: number } };
  addExternalForce(f: V3, point: V3): void;
}

const _hit: BarrierHit = { depth: 0, nx: 0, nz: 0, type: 0 };
const _p = new V3(), _f = new V3(), _pt = new V3();

/**
 * Fuerzas de contacto con las barreras para el paso dt. Por punto de la huella
 * que penetra: impulso inelástico que anula la velocidad normal del punto (masa
 * efectiva con la inercia de guiñada, para que un golpe de esquina haga girar
 * lo justo), muelle por la penetración y rozamiento de Coulomb tangencial.
 * Todo horizontal y a la altura del centro de gravedad: un golpe no hace volcar.
 * Devuelve la velocidad normal de impacto más alta (m/s) para sonido y cámara.
 */
export function applyBarriers(car: BarrierBody, walls: Barriers, dt: number): number {
  const m = car.cfg.mass, I = car.cfg.inertia.yaw;
  const hits: { x: number; z: number; depth: number; nx: number; nz: number; type: number }[] = [];
  for (const [lx, lz] of FOOTPRINT) {
    const p = car.quat.rotate(_p.set(lx, 0, lz));
    const x = car.pos.x + p.x, z = car.pos.z + p.z;
    if (walls.barrierContact(x, z, _hit) && _hit.depth > 0) hits.push({ x, z, depth: _hit.depth, nx: _hit.nx, nz: _hit.nz, type: _hit.type });
  }
  if (hits.length === 0) return 0;
  let impact = 0;
  const share = 1 / hits.length;
  for (const h of hits) {
    const mat = BARRIER_MATERIALS[h.type] ?? BARRIER_MATERIALS[0];
    const rx = h.x - car.pos.x, rz = h.z - car.pos.z;
    const w = car.angVel.y;
    // Velocidad del punto (solo guiñada en planta): v + ω × r
    const vx = car.vel.x + w * rz, vz = car.vel.z - w * rx;
    const vn = vx * h.nx + vz * h.nz;
    const rn = rx * h.nz - rz * h.nx;
    const mEff = 1 / (1 / m + (rn * rn) / I);
    const jn = vn < 0 ? mEff * -vn * (1 + mat.restitution) * share : 0;
    impact = Math.max(impact, -vn);
    const spring = clamp(mat.stiffness * h.depth, 0, mat.maxSpring) * share;
    const fn = jn / dt + spring;
    // Rozamiento: se opone a la velocidad tangencial, sin invertirla en un paso.
    const tx = -h.nz, tz = h.nx;
    const vt = vx * tx + vz * tz;
    const ft = -Math.sign(vt) * Math.min(mat.friction * fn, (mEff * Math.abs(vt) * share) / dt);
    _f.set(h.nx * fn + tx * ft, 0, h.nz * fn + tz * ft);
    car.addExternalForce(_f, _pt.set(h.x, car.pos.y, h.z));
  }
  return impact;
}
