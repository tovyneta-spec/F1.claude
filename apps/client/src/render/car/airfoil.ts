import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Perfil NACA de 4 cifras: curvatura m, posición p y espesor t (fracciones de la cuerda). */
export function naca4(m: number, p: number, t: number, n: number): { x: number; y: number }[] {
  // Puntos más densos en el borde de ataque (coseno)
  const upper: { x: number; y: number }[] = [], lower: { x: number; y: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const x = 0.5 - 0.5 * Math.cos((Math.PI * i) / n);
    const yt = 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
    let yc = 0, dy = 0;
    if (m > 0) {
      if (x < p) { yc = (m / (p * p)) * (2 * p * x - x * x); dy = ((2 * m) / (p * p)) * (p - x); }
      else { yc = (m / ((1 - p) ** 2)) * (1 - 2 * p + 2 * p * x - x * x); dy = ((2 * m) / ((1 - p) ** 2)) * (p - x); }
    }
    const th = Math.atan(dy);
    upper.push({ x: x - yt * Math.sin(th), y: yc + yt * Math.cos(th) });
    lower.push({ x: x + yt * Math.sin(th), y: yc - yt * Math.cos(th) });
  }
  // Contorno cerrado: del borde de salida por arriba al de ataque y vuelta por abajo
  return [...upper.reverse(), ...lower.slice(1)];
}

export interface WingSpec {
  /** Perfil (contorno en coordenadas de cuerda). */
  profile: { x: number; y: number }[];
  /** Envergadura: de x0 a x1 (coordenada x del coche). */
  x0: number; x1: number;
  /** Para cada x: borde de ataque (z, y), cuerda y ángulo (rad, positivo = borde de salida arriba). */
  at: (x: number) => { z: number; y: number; chord: number; angle: number };
  /** Invertido (genera carga hacia abajo): la curvatura mira al suelo. */
  inverted: boolean;
  /** Divisiones a lo largo de la envergadura. */
  ns: number;
  /** Cerrar los extremos. */
  caps?: boolean;
}

/** Ala extruida a lo largo de la envergadura con cuerda y torsión variables. */
export function wing(s: WingSpec): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const prof = s.profile, np = prof.length;
  const sign = s.inverted ? -1 : 1;
  for (let k = 0; k <= s.ns; k++) {
    const x = s.x0 + ((s.x1 - s.x0) * k) / s.ns;
    const a = s.at(x);
    const ca = Math.cos(a.angle), sa = Math.sin(a.angle);
    for (let j = 0; j < np; j++) {
      const px = prof[j].x * a.chord, py = prof[j].y * a.chord * sign;
      // Dirección de la cuerda hacia atrás (−z) inclinada `angle`; normal perpendicular
      pos.push(x, a.y + px * sa + py * ca, a.z - px * ca + py * sa);
      uv.push(j / (np - 1), k / s.ns);
    }
  }
  for (let k = 0; k < s.ns; k++) for (let j = 0; j < np - 1; j++) {
    const a = k * np + j, b = a + 1, c = a + np, d = c + 1;
    if (s.inverted) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (s.caps === false) return g;
  // Tapas planas con vértices propios (normales a lo largo de la envergadura)
  const cpos: number[] = [], cuv: number[] = [], cidx: number[] = [];
  for (const k of [0, s.ns]) {
    const base = cpos.length / 3;
    for (let j = 0; j < np; j++) { const v = (k * np + j) * 3; cpos.push(pos[v], pos[v + 1], pos[v + 2]); cuv.push(0, 0); }
    for (let j = 1; j < np - 1; j++) {
      const flip = (k === 0) !== s.inverted;
      cidx.push(...(flip ? [base, base + j + 1, base + j] : [base, base + j, base + j + 1]));
    }
  }
  const c = new THREE.BufferGeometry();
  c.setAttribute('position', new THREE.Float32BufferAttribute(cpos, 3));
  c.setAttribute('uv', new THREE.Float32BufferAttribute(cuv, 2));
  c.setIndex(cidx);
  c.computeVertexNormals();
  return mergeGeometries([g, c])!;
}
