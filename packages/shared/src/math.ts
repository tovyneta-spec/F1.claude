// Matemáticas mínimas sin dependencias (sin Three.js), reutilizables en Node.
// Convención de ejes del coche: +Z adelante, +Y arriba, +X izquierda.

export class V3 {
  constructor(public x = 0, public y = 0, public z = 0) {}
  set(x: number, y: number, z: number): this { this.x = x; this.y = y; this.z = z; return this; }
  copy(v: V3): this { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  clone(): V3 { return new V3(this.x, this.y, this.z); }
  add(v: V3): this { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v: V3): this { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  scale(s: number): this { this.x *= s; this.y *= s; this.z *= s; return this; }
  addScaled(v: V3, s: number): this { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
  dot(v: V3): number { return this.x * v.x + this.y * v.y + this.z * v.z; }
  len(): number { return Math.hypot(this.x, this.y, this.z); }
  lenSq(): number { return this.x * this.x + this.y * this.y + this.z * this.z; }
  normalize(): this { const l = this.len(); if (l > 1e-12) this.scale(1 / l); return this; }
  crossVectors(a: V3, b: V3): this {
    const x = a.y * b.z - a.z * b.y, y = a.z * b.x - a.x * b.z, z = a.x * b.y - a.y * b.x;
    this.x = x; this.y = y; this.z = z; return this;
  }
  /** Elimina la componente a lo largo de n (n unitario). */
  projectOnPlane(n: V3): this { return this.addScaled(n, -this.dot(n)); }
}

export class Quat {
  constructor(public x = 0, public y = 0, public z = 0, public w = 1) {}
  set(x: number, y: number, z: number, w: number): this { this.x = x; this.y = y; this.z = z; this.w = w; return this; }
  copy(q: Quat): this { this.x = q.x; this.y = q.y; this.z = q.z; this.w = q.w; return this; }
  clone(): Quat { return new Quat(this.x, this.y, this.z, this.w); }
  normalize(): this {
    const l = Math.hypot(this.x, this.y, this.z, this.w) || 1;
    this.x /= l; this.y /= l; this.z /= l; this.w /= l; return this;
  }
  setAxisAngle(ax: V3, a: number): this {
    const s = Math.sin(a / 2);
    this.x = ax.x * s; this.y = ax.y * s; this.z = ax.z * s; this.w = Math.cos(a / 2); return this;
  }
  /** Rota v (en el sitio) del espacio local al mundo. */
  rotate(v: V3): V3 {
    const { x: qx, y: qy, z: qz, w: qw } = this;
    const ix = qw * v.x + qy * v.z - qz * v.y;
    const iy = qw * v.y + qz * v.x - qx * v.z;
    const iz = qw * v.z + qx * v.y - qy * v.x;
    const iw = -qx * v.x - qy * v.y - qz * v.z;
    v.x = ix * qw + iw * -qx + iy * -qz - iz * -qy;
    v.y = iy * qw + iw * -qy + iz * -qx - ix * -qz;
    v.z = iz * qw + iw * -qz + ix * -qy - iy * -qx;
    return v;
  }
  /** Rota v (en el sitio) del mundo al espacio local. */
  unrotate(v: V3): V3 {
    this.x = -this.x; this.y = -this.y; this.z = -this.z;
    this.rotate(v);
    this.x = -this.x; this.y = -this.y; this.z = -this.z;
    return v;
  }
  /** Integra una velocidad angular w (mundo) durante dt. */
  integrate(w: V3, dt: number): this {
    const hx = w.x * dt * 0.5, hy = w.y * dt * 0.5, hz = w.z * dt * 0.5;
    const { x, y, z, w: qw } = this;
    this.x += hx * qw + hy * z - hz * y;
    this.y += hy * qw + hz * x - hx * z;
    this.z += hz * qw + hx * y - hy * x;
    this.w += -hx * x - hy * y - hz * z;
    return this.normalize();
  }
  /** this = a · b (primero b, luego a). */
  multiply(a: Quat, b: Quat): this {
    const x = a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y;
    const y = a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x;
    const z = a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w;
    const w = a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z;
    this.x = x; this.y = y; this.z = z; this.w = w;
    return this;
  }
  conjugate(): this { this.x = -this.x; this.y = -this.y; this.z = -this.z; return this; }
  slerp(b: Quat, t: number): this {
    let cos = this.x * b.x + this.y * b.y + this.z * b.z + this.w * b.w;
    let bx = b.x, by = b.y, bz = b.z, bw = b.w;
    if (cos < 0) { cos = -cos; bx = -bx; by = -by; bz = -bz; bw = -bw; }
    let k0: number, k1: number;
    if (cos > 0.9995) { k0 = 1 - t; k1 = t; } else {
      const a = Math.acos(cos), s = Math.sin(a);
      k0 = Math.sin((1 - t) * a) / s; k1 = Math.sin(t * a) / s;
    }
    this.x = this.x * k0 + bx * k1; this.y = this.y * k0 + by * k1;
    this.z = this.z * k0 + bz * k1; this.w = this.w * k0 + bw * k1;
    return this.normalize();
  }
  /** Cuaternión a partir de una base ortonormal (columnas X, Y, Z). */
  static fromBasis(x: V3, y: V3, z: V3): Quat {
    const m00 = x.x, m01 = y.x, m02 = z.x, m10 = x.y, m11 = y.y, m12 = z.y, m20 = x.z, m21 = y.z, m22 = z.z;
    const tr = m00 + m11 + m22;
    const q = new Quat();
    if (tr > 0) {
      const s = 0.5 / Math.sqrt(tr + 1);
      q.w = 0.25 / s; q.x = (m21 - m12) * s; q.y = (m02 - m20) * s; q.z = (m10 - m01) * s;
    } else if (m00 > m11 && m00 > m22) {
      const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
      q.w = (m21 - m12) / s; q.x = 0.25 * s; q.y = (m01 + m10) / s; q.z = (m02 + m20) / s;
    } else if (m11 > m22) {
      const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
      q.w = (m02 - m20) / s; q.x = (m01 + m10) / s; q.y = 0.25 * s; q.z = (m12 + m21) / s;
    } else {
      const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
      q.w = (m10 - m01) / s; q.x = (m02 + m20) / s; q.y = (m12 + m21) / s; q.z = 0.25 * s;
    }
    return q.normalize();
  }
  /** Orientación con yaw (giro sobre Y) desde +Z. */
  static fromYaw(yaw: number): Quat { return new Quat().setAxisAngle(new V3(0, 1, 0), yaw); }
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Acercamiento exponencial independiente del paso. */
export const approach = (cur: number, target: number, rate: number, dt: number) =>
  target + (cur - target) * Math.exp(-rate * dt);
/** Mueve cur hacia target con velocidad máxima maxRate por segundo. */
export const moveTowards = (cur: number, target: number, maxRate: number, dt: number) => {
  const d = target - cur, m = maxRate * dt;
  return Math.abs(d) <= m ? target : cur + Math.sign(d) * m;
};
export const KMH = 1 / 3.6;
export const G = 9.81;
