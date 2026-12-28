import { V3, Quat, clamp } from '@v10/shared';

/**
 * Contacto entre coches (multijugador). Cada coche es un rectángulo en planta
 * (huella de 5,5 × 2 m). Cada cliente calcula el contacto de SU coche contra la
 * pose de los rivales que está viendo y aplica la fuerza solo a sí mismo:
 * - Impulso inelástico: al acercarse, cada coche asume la mitad del cambio de
 *   velocidad relativa (masas iguales), con un poco de rebote. Lo mismo calcula
 *   el otro cliente para su coche, así que el resultado es simétrico.
 * - Muelle + amortiguador con tope para el solape que quede (roces).
 * Todo horizontal y a la altura del centro de gravedad: el retardo puede dar
 * un empujón, nunca un vuelo.
 */
export interface ContactConfig {
  front: number; // m por delante del CG
  rear: number; // m por detrás del CG
  halfWidth: number;
  stiffness: number; // N/m
  damping: number; // N·s/m
  maxForce: number; // N (muelle)
  restitution: number;
  /** Cambio de velocidad máximo por impulso (m/s). */
  maxDeltaV: number;
}

export const DEFAULT_CONTACT: ContactConfig = {
  front: 3.05, rear: 2.45, halfWidth: 1.0, stiffness: 400_000, damping: 20_000, maxForce: 2.5 * 720 * 9.81,
  restitution: 0.2, maxDeltaV: 25,
};

export interface BodyPose { pos: V3; quat: Quat; vel: V3 }

export interface ContactResult {
  /** Fuerza total a aplicar durante un paso dt (muelle + impulso/dt). */
  force: V3;
  point: V3;
  depth: number;
  /** Cambio de velocidad por el impulso (m/s, horizontal). */
  dv: V3;
}

const _f = new V3(), _a = new V3();

function corners(b: BodyPose, c: ContactConfig): { x: number; z: number }[] {
  const f = b.quat.rotate(_f.set(0, 0, 1)); const fx = f.x, fz = f.z;
  const l = Math.hypot(fx, fz) || 1; const ux = fx / l, uz = fz / l; // adelante en planta
  const lx = uz, lz = -ux; // izquierda... (perpendicular)
  const pts = [] as { x: number; z: number }[];
  for (const [a, s] of [[c.front, 1], [c.front, -1], [-c.rear, -1], [-c.rear, 1]] as const) {
    pts.push({ x: b.pos.x + ux * a + lx * s * c.halfWidth, z: b.pos.z + uz * a + lz * s * c.halfWidth });
  }
  return pts;
}

/** Contacto de `own` con `other` (masa `mass`, paso `dt`), o null si no se tocan. */
export function carContact(own: BodyPose, other: BodyPose, mass: number, dt: number, c: ContactConfig = DEFAULT_CONTACT): ContactResult | null {
  if (Math.abs(own.pos.y - other.pos.y) > 1.5) return null;
  const dx0 = other.pos.x - own.pos.x, dz0 = other.pos.z - own.pos.z;
  const reach = c.front + c.halfWidth;
  if (dx0 * dx0 + dz0 * dz0 > 4 * reach * reach) return null;
  const A = corners(own, c), B = corners(other, c);
  // Separación de ejes (SAT) en 2D: ejes = normales de las aristas de ambos rectángulos
  let best = Infinity, nx = 0, nz = 0;
  for (const P of [A, B]) {
    for (let i = 0; i < 2; i++) {
      const ex = P[i + 1].x - P[i].x, ez = P[i + 1].z - P[i].z;
      const l = Math.hypot(ex, ez); const ax = -ez / l, az = ex / l;
      let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
      for (const p of A) { const d = p.x * ax + p.z * az; amin = Math.min(amin, d); amax = Math.max(amax, d); }
      for (const p of B) { const d = p.x * ax + p.z * az; bmin = Math.min(bmin, d); bmax = Math.max(bmax, d); }
      const overlap = Math.min(amax, bmax) - Math.max(amin, bmin);
      if (overlap <= 0) return null;
      if (overlap < best) {
        best = overlap; nx = ax; nz = az;
        if (nx * dx0 + nz * dz0 > 0) { nx = -nx; nz = -nz; } // normal: de other hacia own
      }
    }
  }
  // Punto de contacto: media de las esquinas que se meten en el otro rectángulo
  const inside = (p: { x: number; z: number }, R: { x: number; z: number }[]) => {
    for (let i = 0; i < 4; i++) {
      const a = R[i], b = R[(i + 1) % 4];
      if ((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x) > 1e-9 !== ((R[1].x - R[0].x) * (R[2].z - R[0].z) - (R[1].z - R[0].z) * (R[2].x - R[0].x) > 0)) return false;
    }
    return true;
  };
  let px = 0, pz = 0, n = 0;
  for (const p of A) if (inside(p, B)) { px += p.x; pz += p.z; n++; }
  for (const p of B) if (inside(p, A)) { px += p.x; pz += p.z; n++; }
  if (n === 0) { px = (own.pos.x + other.pos.x) / 2; pz = (own.pos.z + other.pos.z) / 2; n = 1; }
  const vrel = _a.copy(own.vel).sub(other.vel);
  const vn = vrel.x * nx + vrel.z * nz; // <0: acercándose
  const dvn = vn < 0 ? Math.min(c.maxDeltaV, (-vn * (1 + c.restitution)) / 2) : 0;
  const spring = clamp(c.stiffness * best - c.damping * Math.min(0, vn), 0, c.maxForce);
  const mag = spring + (mass * dvn) / dt;
  return { force: new V3(nx * mag, 0, nz * mag), point: new V3(px / n, own.pos.y, pz / n), depth: best, dv: new V3(nx * dvn, 0, nz * dvn) };
}

/**
 * Contacto con un rival remoto teniendo en cuenta el retardo: hasta que llegan
 * sus datos, se supone que el rival ya ha recibido el impulso contrario al que
 * me he dado yo (masas iguales). Sin esto, el retardo haría que mi coche se
 * llevase el golpe entero dos o tres veces.
 */
export class RemoteContact {
  private recent: { t: number; dv: V3 }[] = [];
  private readonly vel = new V3();
  private readonly pose: BodyPose = { pos: new V3(), quat: new Quat(), vel: this.vel };

  /** `now` y `latencyMs` en ms. Devuelve el contacto aplicado (o null). */
  apply(own: BodyPose & { addExternalForce(f: V3, p: V3): void }, other: BodyPose, mass: number, dt: number, now: number, latencyMs: number, c: ContactConfig = DEFAULT_CONTACT): ContactResult | null {
    const keep = latencyMs + 60;
    this.recent = this.recent.filter((r) => now - r.t < keep);
    this.vel.copy(other.vel);
    for (const r of this.recent) this.vel.sub(r.dv); // reacción supuesta del rival
    this.pose.pos.copy(other.pos); this.pose.quat.copy(other.quat);
    const res = carContact(own, this.pose, mass, dt, c);
    if (!res) return null;
    own.addExternalForce(res.force, res.point);
    if (res.dv.lenSq() > 0) this.recent.push({ t: now, dv: res.dv.clone() });
    return res;
  }
}
