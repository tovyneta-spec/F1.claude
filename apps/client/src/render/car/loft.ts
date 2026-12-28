import * as THREE from 'three';

/**
 * Sección transversal deformable (superelipse) del loft. Medidas en metros, en
 * los ejes del coche: x a la izquierda, y arriba, z hacia delante.
 */
export interface Section {
  /** Centro de la sección. */
  xc: number; yc: number;
  /** Semiancho. */
  w: number;
  /** Alto por encima y por debajo del centro. */
  hTop: number; hBot: number;
  /** Exponentes de la superelipse (2 = elipse; más = más cuadrada). */
  nTop: number; nBot: number;
  /** Estrechamiento de la mitad inferior (1 = ninguno): el socavado de los pontones. */
  bw: number;
  /** Hundimiento del centro de la parte de arriba (hueco del cockpit) y su anchura relativa. */
  dip: number; dipW: number;
}

export const DEFAULT_SECTION: Section = { xc: 0, yc: 0, w: 0.1, hTop: 0.1, hBot: 0.1, nTop: 2, nBot: 2, bw: 1, dip: 0, dipW: 0.6 };

const spow = (v: number, p: number) => Math.sign(v) * Math.pow(Math.abs(v), p);

/**
 * Punto de la sección para el ángulo t ∈ [0, 2π): t = 0 abajo en el centro,
 * π/2 en el costado izquierdo (+x), π arriba y 3π/2 en el derecho.
 */
export function sectionPoint(s: Section, t: number, out: THREE.Vector2): THREE.Vector2 {
  const sx = Math.sin(t), cy = -Math.cos(t);
  const top = cy >= 0;
  const n = top ? s.nTop : s.nBot;
  const w = top ? s.w : s.w * (1 - (1 - s.bw) * Math.pow(-cy, 0.8));
  const x = spow(sx, 2 / n) * w;
  let y = spow(cy, 2 / n) * (top ? s.hTop : s.hBot);
  if (top && s.dip > 0) {
    const u = x / (s.w * s.dipW);
    if (Math.abs(u) < 1) { const b = 1 - u * u; y -= s.dip * b * b * Math.min(1, cy * 3); }
  }
  return out.set(s.xc + x, s.yc + y);
}

export interface LoftOptions {
  /** Número de anillos a lo largo y de puntos alrededor. */
  nz: number; nt: number;
  /** Rectángulo del atlas de la decoración que ocupa esta pieza (u0, v0, u1, v1). */
  uvRect: [number, number, number, number];
  /** Cerrar los extremos con una punta redondeada (delante / detrás). */
  capFront?: number; capRear?: number;
}

/**
 * Malla continua a partir de secciones: z va de `zFront` a `zRear` (zFront > zRear).
 * UV: u a lo largo (0 = delante), v alrededor (0 = abajo, 0,5 = arriba), dentro de `uvRect`.
 */
export function loft(section: (z: number) => Section, zFront: number, zRear: number, o: LoftOptions): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const p = new THREE.Vector2();
  const [u0, v0, u1, v1] = o.uvRect;
  // Anillos más juntos en los extremos (las puntas se curvan más)
  const zAt = (k: number) => { const f = k / o.nz; const e = 0.5 - 0.5 * Math.cos(Math.PI * f); const g = 0.35 * f + 0.65 * e; return zFront + (zRear - zFront) * g; };
  for (let k = 0; k <= o.nz; k++) {
    const z = zAt(k);
    const s = section(z);
    for (let j = 0; j <= o.nt; j++) {
      const t = (j / o.nt) * Math.PI * 2;
      sectionPoint(s, t, p);
      pos.push(p.x, p.y, z);
      uv.push(u0 + (u1 - u0) * ((zFront - z) / (zFront - zRear)), v0 + (v1 - v0) * (j / o.nt));
    }
  }
  const row = o.nt + 1;
  for (let k = 0; k < o.nz; k++) for (let j = 0; j < o.nt; j++) {
    const a = k * row + j, b = a + 1, c = a + row, d = c + 1;
    idx.push(a, c, b, b, c, d); // caras hacia fuera
  }
  // Puntas: un abanico hacia un punto adelantado/retrasado en el centro de la sección
  const cap = (k: number, dz: number, front: boolean) => {
    const z = zAt(k), s = section(z);
    const tip = pos.length / 3;
    pos.push(s.xc, s.yc + (s.hTop - s.hBot) * 0.25, z + dz);
    uv.push(front ? u0 : u1, v0 + (v1 - v0) * 0.5);
    for (let j = 0; j < o.nt; j++) {
      const a = k * row + j, b = a + 1;
      if (front) idx.push(tip, a, b); else idx.push(tip, b, a);
    }
  };
  if (o.capFront !== undefined) cap(0, o.capFront, true);
  if (o.capRear !== undefined) cap(o.nz, -o.capRear, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
