import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { loft, type Section, DEFAULT_SECTION } from './loft';
import { sectionTable } from './spline';
import { naca4, wing } from './airfoil';
import { sweep, plate, roundedRect, unitArm } from './shapes';

/**
 * Geometría del coche, generada por código. Sin navegador: solo Three.js
 * matemático, para poder medirla en los tests.
 *
 * Ejes del coche (los mismos de la física): x a la izquierda, y arriba, z hacia
 * delante. Aquí y = 0 es el suelo y z = 0 el centro de masas (eje delantero en
 * z = +1,98 y trasero en z = −1,62 con la batalla de 3,6 m y el 45 % delante).
 */

/** Materiales lógicos: el cliente los convierte en materiales PBR. */
export type MatKey = 'paint' | 'accent' | 'carbon' | 'black' | 'metal' | 'glass' | 'light';

export interface Part { name: string; mat: MatKey; geo: THREE.BufferGeometry; closed: boolean }

export interface CarDims {
  wheelbase: number; frontWeight: number; trackFront: number; trackRear: number;
  wheelRadius: number; widthFront: number; widthRear: number;
}

/** Resolución por nivel de detalle (LOD0 ≈ 120 k triángulos, LOD1 ≈ 35 k, LOD2 ≈ 8 k). */
export const LOD_DETAIL = [1, 0.5, 0.2] as const;

const r = (base: number, q: number, min: number) => Math.max(min, Math.round(base * q));

// ── Regiones del atlas de la decoración (u0, v0, u1, v1) ───────────────────
export const ATLAS = {
  body: [0, 0.5, 1, 1] as [number, number, number, number],
  podL: [0, 0.25, 1, 0.5] as [number, number, number, number],
  podR: [0, 0, 1, 0.25] as [number, number, number, number],
};
export const BODY_Z: [number, number] = [3.02, -2.22];
export const POD_Z: [number, number] = [0.8, -1.4];

const KEYS = ['xc', 'yc', 'w', 'hTop', 'hBot', 'nTop', 'nBot', 'bw', 'dip', 'dipW'] as const;

/** Monocasco, morro, toma de aire, tapa motor y caja de cambios. */
export const bodySection: (z: number) => Section = (() => {
  const t = sectionTable(KEYS, [
    //  z      xc  yc     w      hTop   hBot   nTop nBot bw    dip   dipW
    [3.02, 0, 0.235, 0.060, 0.045, 0.045, 2.2, 2.2, 1, 0, 0.6],
    [2.85, 0, 0.255, 0.075, 0.060, 0.055, 2.3, 2.2, 1, 0, 0.6],
    [2.5, 0, 0.3, 0.1, 0.08, 0.065, 2.5, 2.3, 1, 0, 0.6],
    [2.1, 0, 0.385, 0.14, 0.105, 0.085, 2.8, 2.5, 1, 0, 0.6],
    [1.7, 0, 0.445, 0.2, 0.135, 0.115, 3.0, 2.8, 1, 0, 0.6],
    [1.3, 0, 0.465, 0.275, 0.17, 0.165, 3.2, 3.0, 0.9, 0, 0.6],
    [1.02, 0, 0.455, 0.33, 0.195, 0.22, 3.4, 3.2, 0.85, 0, 0.62],
    [0.88, 0, 0.44, 0.365, 0.215, 0.25, 3.5, 3.2, 0.8, 0.16, 0.62],
    [0.55, 0, 0.425, 0.395, 0.235, 0.275, 3.5, 3.2, 0.8, 0.24, 0.66],
    [0.28, 0, 0.425, 0.395, 0.24, 0.275, 3.4, 3.2, 0.8, 0.22, 0.66],
    [0.14, 0, 0.44, 0.36, 0.3, 0.29, 3.0, 3.2, 0.8, 0.06, 0.6],
    [0.04, 0, 0.455, 0.3, 0.47, 0.3, 1.35, 3.0, 0.8, 0, 0.6],
    [-0.2, 0, 0.45, 0.285, 0.44, 0.3, 1.4, 3.0, 0.8, 0, 0.6],
    [-0.6, 0, 0.425, 0.27, 0.31, 0.29, 1.65, 3.0, 0.8, 0, 0.6],
    [-1.0, 0, 0.4, 0.23, 0.21, 0.27, 2.0, 3.0, 0.85, 0, 0.6],
    [-1.4, 0, 0.38, 0.17, 0.13, 0.21, 2.5, 2.8, 0.9, 0, 0.6],
    [-1.8, 0, 0.36, 0.12, 0.085, 0.13, 2.6, 2.6, 1, 0, 0.6],
    [-2.1, 0, 0.345, 0.09, 0.065, 0.075, 2.6, 2.6, 1, 0, 0.6],
    [-2.22, 0, 0.34, 0.075, 0.055, 0.06, 2.6, 2.6, 1, 0, 0.6],
  ]);
  return (z: number) => ({ ...DEFAULT_SECTION, ...t(z) });
})();

/** Pontón izquierdo (el derecho es su reflejo), con socavado. */
export const podSection: (z: number) => Section = (() => {
  const t = sectionTable(KEYS, [
    [0.8, 0.5, 0.4, 0.19, 0.165, 0.165, 3.6, 3.0, 0.8, 0, 0.6],
    [0.62, 0.53, 0.395, 0.235, 0.185, 0.2, 3.4, 2.8, 0.55, 0, 0.6],
    [0.2, 0.52, 0.37, 0.245, 0.175, 0.21, 3.2, 2.6, 0.5, 0, 0.6],
    [-0.4, 0.45, 0.335, 0.21, 0.15, 0.19, 3.0, 2.6, 0.5, 0, 0.6],
    [-0.95, 0.31, 0.3, 0.13, 0.11, 0.16, 2.8, 2.6, 0.6, 0, 0.6],
    [-1.4, 0.19, 0.28, 0.06, 0.08, 0.13, 2.6, 2.6, 0.8, 0, 0.6],
  ]);
  return (z: number) => ({ ...DEFAULT_SECTION, ...t(z) });
})();

/** Boca del pontón: labio pintado y fondo oscuro (sin huecos). */
function podIntake(side: 1 | -1, nt: number): { lip: THREE.BufferGeometry; hole: THREE.BufferGeometry } {
  const z0 = POD_Z[0];
  const s = podSection(z0);
  if (side < 0) s.xc = -s.xc;
  const outer: THREE.Vector2[] = [], inner: THREE.Vector2[] = [];
  const p = new THREE.Vector2();
  for (let j = 0; j <= nt; j++) {
    const t = (j / nt) * Math.PI * 2;
    // misma parametrización que el loft
    const sx = Math.sin(t), cy = -Math.cos(t), top = cy >= 0, n = top ? s.nTop : s.nBot;
    const w = top ? s.w : s.w * (1 - (1 - s.bw) * Math.pow(-cy, 0.8));
    p.set(s.xc + Math.sign(sx) * Math.pow(Math.abs(sx), 2 / n) * w, s.yc + Math.sign(cy) * Math.pow(Math.abs(cy), 2 / n) * (top ? s.hTop : s.hBot));
    outer.push(p.clone());
    inner.push(new THREE.Vector2(s.xc + (p.x - s.xc) * 0.82, s.yc + (p.y - s.yc) * 0.78));
  }
  const lp: number[] = [], li: number[] = [];
  const zi = z0 - 0.035;
  for (let j = 0; j <= nt; j++) { lp.push(outer[j].x, outer[j].y, z0, inner[j].x, inner[j].y, zi); }
  for (let j = 0; j < nt; j++) {
    const a = j * 2, b = a + 1, c = a + 2, d = a + 3;
    if (side > 0) li.push(a, c, b, b, c, d); else li.push(a, b, c, b, d, c);
  }
  const lip = new THREE.BufferGeometry();
  lip.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
  lip.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((lp.length / 3) * 2).fill(0), 2));
  lip.setIndex(li);
  lip.computeVertexNormals();
  // Fondo: abanico algo más atrás
  const hp: number[] = [s.xc, s.yc, zi - 0.09], hi: number[] = [];
  for (let j = 0; j <= nt; j++) hp.push(inner[j].x, inner[j].y, zi);
  for (let j = 0; j < nt; j++) { if (side > 0) hi.push(0, j + 2, j + 1); else hi.push(0, j + 1, j + 2); }
  const hole = new THREE.BufferGeometry();
  hole.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3));
  hole.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((hp.length / 3) * 2).fill(0), 2));
  hole.setIndex(hi);
  hole.computeVertexNormals();
  return { lip, hole };
}

function mirrorX(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const m = g.clone();
  m.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
  // El reflejo invierte el sentido de las caras: se reordenan los índices
  const idx = m.getIndex();
  if (idx) { const a = idx.array as Uint16Array | Uint32Array; for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; } idx.needsUpdate = true; }
  else {
    const p = m.getAttribute('position'), n = m.getAttribute('normal'), uv = m.getAttribute('uv');
    for (let i = 0; i < p.count; i += 3) for (const at of [p, n, uv]) {
      if (!at) continue;
      for (let c = 0; c < at.itemSize; c++) { const t = at.getComponent(i + 1, c); at.setComponent(i + 1, c, at.getComponent(i + 2, c)); at.setComponent(i + 2, c, t); }
    }
  }
  m.computeVertexNormals();
  return m;
}

/** Elemento de alerón encadenado: borde de ataque, cuerda y ángulo para una x. */
interface El { z: number; y: number; chord: number; angle: number }
function chain(first: El, rest: { chord: number; angle: number }[], overlap: number, gap: number): El[] {
  const out: El[] = [first];
  for (const e of rest) {
    const p = out[out.length - 1];
    const tez = p.z - p.chord * Math.cos(p.angle), tey = p.y + p.chord * Math.sin(p.angle);
    out.push({ z: tez + overlap, y: tey + gap + overlap * Math.tan(p.angle) * 0.5, chord: e.chord, angle: e.angle });
  }
  return out;
}

const deg = (d: number) => (d * Math.PI) / 180;

/** Puntos de suspensión (coordenadas de suelo; rueda izquierda, la derecha es su reflejo). */
export interface Arm { inner: THREE.Vector3; outer: THREE.Vector3; front: boolean; steer: boolean }
export function suspensionArms(d: CarDims): Arm[] {
  const a = d.wheelbase * (1 - d.frontWeight), b = d.wheelbase * d.frontWeight;
  const xf = d.trackFront / 2, xr = d.trackRear / 2, R = d.wheelRadius;
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // Los puntos exteriores se dan respecto al centro de la rueda (se mueven con ella)
  const F = (ix: number, iy: number, iz: number, ox: number, oy: number, oz: number, steer = false): Arm => ({ inner: v(ix, iy, iz), outer: v(ox - xf, oy - R, oz - a), front: true, steer });
  const B = (ix: number, iy: number, iz: number, ox: number, oy: number, oz: number): Arm => ({ inner: v(ix, iy, iz), outer: v(ox - xr, oy - R, oz + b), front: false, steer: false });
  return [
    // Delantera: trapecio superior e inferior, empujador y bieleta de dirección
    F(0.15, 0.555, a + 0.3, xf - 0.1, 0.52, a),
    F(0.17, 0.53, a - 0.3, xf - 0.1, 0.52, a),
    F(0.11, 0.31, a + 0.34, xf - 0.08, 0.2, a),
    F(0.14, 0.29, a - 0.36, xf - 0.08, 0.2, a),
    F(0.14, 0.6, a - 0.1, xf - 0.1, 0.22, a + 0.01),
    F(0.15, 0.33, a + 0.12, xf - 0.08, 0.3, a + 0.1, true),
    // Trasera: trapecios, tirante y bieleta de convergencia
    B(0.12, 0.5, -b + 0.32, xr - 0.12, 0.55, -b),
    B(0.12, 0.5, -b - 0.24, xr - 0.12, 0.55, -b),
    B(0.1, 0.22, -b + 0.36, xr - 0.1, 0.18, -b + 0.02),
    B(0.1, 0.22, -b - 0.28, xr - 0.1, 0.18, -b + 0.02),
    B(0.1, 0.24, -b + 0.06, xr - 0.13, 0.53, -b),
    B(0.12, 0.31, -b - 0.12, xr - 0.1, 0.31, -b - 0.11),
  ];
}

export interface CarGeometry {
  parts: Part[];
  /** Geometrías fusionadas por material (lo que se dibuja). */
  merged: Partial<Record<MatKey, THREE.BufferGeometry>>;
  /** Flap móvil del DRS: geometría con el eje de giro en el origen y su posición. */
  drsFlap: THREE.BufferGeometry;
  drsPivot: THREE.Vector3;
  /** Luz trasera. */
  light: THREE.BufferGeometry;
  arm: THREE.BufferGeometry;
  arms: Arm[];
  triangles: number;
}

function tris(g: THREE.BufferGeometry) { return (g.index ? g.index.count : g.getAttribute('position').count) / 3; }

/** Triángulos (sin índice) cuyas UV no cubren área: proyección plana, para que la trama y su brillo tengan dirección. */
function fixDegenerateUv(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv');
  if (!uv) return;
  for (let k = 0; k < p.count; k += 3) {
    const du1 = uv.getX(k + 1) - uv.getX(k), dv1 = uv.getY(k + 1) - uv.getY(k), du2 = uv.getX(k + 2) - uv.getX(k), dv2 = uv.getY(k + 2) - uv.getY(k);
    if (Math.abs(du1 * dv2 - du2 * dv1) > 1e-10) continue;
    const ax = Math.abs(n.getX(k)), ay = Math.abs(n.getY(k)), az = Math.abs(n.getZ(k));
    for (let q = k; q < k + 3; q++) {
      if (ax >= ay && ax >= az) uv.setXY(q, p.getZ(q), p.getY(q));
      else if (ay >= az) uv.setXY(q, p.getX(q), p.getZ(q));
      else uv.setXY(q, p.getX(q), p.getY(q));
    }
  }
}

/** Carrocería y piezas fijas del coche para un nivel de detalle. */
export function buildCarGeometry(d: CarDims, lod: number): CarGeometry {
  const q = LOD_DETAIL[lod];
  const far = lod >= 2; // a más de 80 m: sin piezas pequeñas
  const parts: Part[] = [];
  const add = (name: string, mat: MatKey, geo: THREE.BufferGeometry, closed = true) => { parts.push({ name, mat, geo, closed }); };

  // Carrocería principal
  add('carrocería', 'paint', loft(bodySection, BODY_Z[0], BODY_Z[1], { nz: r(170, q, 36), nt: r(112, q, 24), uvRect: ATLAS.body, capFront: 0.03, capRear: 0.01 }));

  // Pontones
  const podNt = r(64, q, 16);
  const podL = loft(podSection, POD_Z[0], POD_Z[1], { nz: r(80, q, 16), nt: podNt, uvRect: ATLAS.podL, capRear: 0.02 });
  const podR = loft((z) => { const s = podSection(z); s.xc = -s.xc; return s; }, POD_Z[0], POD_Z[1], { nz: r(80, q, 16), nt: podNt, uvRect: ATLAS.podR, capRear: 0.02 });
  const inL = podIntake(1, podNt), inR = podIntake(-1, podNt);
  add('pontón izquierdo', 'paint', mergeGeometries([podL, inL.lip])!, false);
  add('pontón derecho', 'paint', mergeGeometries([podR, inR.lip])!, false);
  add('boca pontones', 'black', mergeGeometries([inL.hole, inR.hole])!, false);

  // Toma de aire sobre el piloto (fondo negro)
  const intake = new THREE.CircleGeometry(1, r(28, q, 10));
  intake.scale(0.075, 0.062, 1);
  intake.rotateX(-deg(28));
  intake.translate(0, 0.845, 0.088);
  add('toma de aire', 'black', intake, false);

  // Cámara de TV sobre la toma
  if (!far) add('cámara TV', 'black', plate(roundedRect(-0.04, 0.88, 0.06, 0.945, 0.015), 0.035, 'zy', 0, 0.004));

  // Fondo plano, canales y difusor
  const floorOutline: [number, number][] = [[0.2, 1.3], [0.42, 1.05], [0.62, 0.85], [0.8, 0.7], [0.8, -1.2], [0.62, -1.35], [0.55, -1.62], [-0.55, -1.62], [-0.62, -1.35], [-0.8, -1.2], [-0.8, 0.7], [-0.62, 0.85], [-0.42, 1.05], [-0.2, 1.3]];
  add('fondo plano', 'carbon', plate(floorOutline, 0.02, 'xz', 0.075, 0.004, 1));
  const fences: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    for (let k = 0; k < 4; k++) {
      const z0 = -0.85 - k * 0.12;
      fences.push(plate([[z0, 0.08], [z0 - 0.1, 0.08], [z0 - 0.1, 0.13], [z0 - 0.02, 0.11]], 0.006, 'zy', s * (0.74 - k * 0.01), 0.001, 1));
    }
  }
  if (!far) add('canales del fondo', 'carbon', mergeGeometries(fences)!);
  const ramp = new THREE.BoxGeometry(1.06, 0.012, 0.66, 1, 1, 1);
  ramp.rotateX(deg(19));
  ramp.translate(0, 0.19, -1.88);
  add('difusor', 'carbon', ramp);
  const strakes: THREE.BufferGeometry[] = [];
  for (const x of [-0.53, -0.36, -0.18, 0.18, 0.36, 0.53]) {
    const tall = Math.abs(x) > 0.5 ? 0.33 : 0.27;
    strakes.push(plate([[-1.52, 0.07], [-2.2, 0.07], [-2.2, tall], [-1.56, 0.1]], 0.01, 'zy', x, 0.002, 1));
  }
  add('aletas del difusor', 'carbon', mergeGeometries(strakes)!);

  // Deflectores laterales (delante de los pontones)
  const vanes: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    vanes.push(plate([[1.36, 0.09], [0.92, 0.09], [0.92, 0.37], [1.16, 0.31], [1.36, 0.17]], 0.008, 'zy', s * 0.56, 0.002, 1));
    vanes.push(plate([[1.25, 0.09], [0.95, 0.09], [0.95, 0.25], [1.25, 0.15]], 0.008, 'zy', s * 0.69, 0.002, 1));
  }
  add('deflectores', 'carbon', mergeGeometries(vanes)!);

  // ── Alerón delantero (4 elementos) ──
  const ns = r(32, q, 5), np = r(22, q, 6);
  const pMain = naca4(0.06, 0.4, 0.1, np), pFlap = naca4(0.09, 0.45, 0.11, np);
  const fwChain = (x: number) => {
    const ax = Math.abs(x);
    const tip = Math.min(1, (0.965 - ax) / 0.08);
    return chain(
      { z: 3.095, y: 0.085, chord: ax < 0.25 ? 0.28 : 0.3 * (0.85 + 0.15 * tip), angle: deg(ax < 0.25 ? 2 : 4) },
      [{ chord: 0.14, angle: deg(16 + 2 * (ax - 0.25)) }, { chord: 0.11, angle: deg(28 + 3 * (ax - 0.25)) }, { chord: 0.09, angle: deg(40 + 4 * (ax - 0.25)) }],
      0.035, 0.012,
    );
  };
  const fw: THREE.BufferGeometry[] = [];
  fw.push(wing({ profile: pMain, x0: -0.965, x1: 0.965, at: (x) => fwChain(x)[0], inverted: true, ns: ns * 2 }));
  for (let k = 1; k <= 3; k++) {
    for (const s of [1, -1]) {
      const inner = 0.26 + k * 0.02;
      const at = (x: number) => { const e = fwChain(x)[k]; const ax = Math.abs(x); const f = Math.min(1, (ax - inner) / 0.1); return { ...e, chord: e.chord * (0.6 + 0.4 * f) }; };
      fw.push(wing({ profile: pFlap, x0: s > 0 ? inner : -0.965, x1: s > 0 ? 0.965 : -inner, at, inverted: true, ns }));
    }
  }
  add('alerón delantero', 'carbon', mergeGeometries(fw)!);
  // Placas laterales con lamas, y soportes del morro
  const fwPlates: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    fwPlates.push(plate([[3.11, 0.05], [3.11, 0.19], [3.0, 0.27], [2.8, 0.33], [2.58, 0.34], [2.58, 0.05]], 0.012, 'zy', s * 0.975, 0.003));
    for (let k = 0; k < (far ? 0 : 3); k++) {
      const z0 = 3.05 - k * 0.13;
      fwPlates.push(plate([[z0, 0.07 + k * 0.025], [z0 - 0.1, 0.1 + k * 0.025], [z0 - 0.1, 0.11 + k * 0.025], [z0, 0.08 + k * 0.025]], 0.022, 'zy', s * 0.988, 0.001, 1));
    }
  }
  add('placas del alerón delantero', 'carbon', mergeGeometries(fwPlates)!);
  add('soportes del morro', 'accent', mergeGeometries([1, -1].map((s) => plate([[3.0, 0.1], [2.8, 0.1], [2.78, 0.235], [2.96, 0.205]], 0.012, 'zy', s * 0.085, 0.002)))!);

  // ── Alerón trasero (2 elementos; el superior gira con el DRS) ──
  const rwMain: El = { z: -1.95, y: 0.775, chord: 0.31, angle: deg(9) };
  const [, rwFlapEl] = chain(rwMain, [{ chord: 0.19, angle: deg(32) }], 0.03, 0.012);
  const pRw = naca4(0.08, 0.45, 0.12, np), pRf = naca4(0.09, 0.45, 0.11, np);
  add('alerón trasero', 'carbon', wing({ profile: pRw, x0: -0.476, x1: 0.476, at: () => rwMain, inverted: true, ns }));
  // Flap: eje de giro cerca del borde de salida, geometría centrada en él
  const pivot = new THREE.Vector3(0, rwFlapEl.y + rwFlapEl.chord * 0.85 * Math.sin(rwFlapEl.angle), rwFlapEl.z - rwFlapEl.chord * 0.85 * Math.cos(rwFlapEl.angle));
  const flap = wing({ profile: pRf, x0: -0.476, x1: 0.476, at: () => rwFlapEl, inverted: true, ns });
  flap.translate(0, -pivot.y, -pivot.z);
  add('beam wing', 'carbon', wing({ profile: pMain, x0: -0.4, x1: 0.4, at: () => ({ z: -2.08, y: 0.43, chord: 0.15, angle: deg(8) }), inverted: true, ns: Math.max(6, ns >> 1) }));
  const rwPlates: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    rwPlates.push(plate([[-1.9, 0.4], [-1.93, 0.945], [-2.4, 0.945], [-2.4, 0.52], [-2.24, 0.36], [-1.96, 0.36]], 0.012, 'zy', s * 0.482, 0.003));
    for (let k = 0; k < (far ? 0 : 4); k++) {
      const y0 = 0.9 - k * 0.04;
      rwPlates.push(plate([[-1.96, y0], [-2.1, y0 - 0.025], [-2.1, y0 - 0.018], [-1.96, y0 + 0.007]], 0.02, 'zy', s * 0.494, 0.001, 1));
    }
  }
  add('placas del alerón trasero', 'carbon', mergeGeometries(rwPlates)!);
  add('soporte del alerón', 'carbon', plate([[-1.98, 0.36], [-2.13, 0.36], [-2.2, 0.8], [-2.05, 0.8]], 0.018, 'zy', 0, 0.003));

  // ── Halo ──
  const haloPts = [[0.3, 0.645, 0.2], [0.285, 0.8, 0.25], [0.26, 0.865, 0.4], [0.2, 0.88, 0.62], [0.09, 0.886, 0.78], [0, 0.888, 0.82]];
  const hp = [...haloPts.map(([x, y, z]) => new THREE.Vector3(x, y, z)), ...haloPts.slice(0, -1).reverse().map(([x, y, z]) => new THREE.Vector3(-x, y, z))];
  const haloCurve = new THREE.CatmullRomCurve3(hp, false, 'centripetal');
  const halo = sweep(haloCurve, (f) => { const e = Math.min(f, 1 - f); const k = Math.max(0, 1 - e / 0.12); return [0.026 + 0.01 * k, 0.021 + 0.01 * k]; }, r(110, q, 24), r(20, q, 8));
  const pillar = sweep(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.888, 0.82), new THREE.Vector3(0, 0.84, 0.93), new THREE.Vector3(0, 0.73, 1.02), new THREE.Vector3(0, 0.62, 1.07)]), (f) => [0.016, 0.03 + 0.01 * f], r(24, q, 6), r(16, q, 6));
  add('halo', 'accent', halo);
  add('pilar del halo', 'accent', pillar);

  // ── Retrovisores ──
  if (lod < 2) {
    const mirrors: THREE.BufferGeometry[] = [], stalks: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [];
    for (const s of [1, -1]) {
      const h = new THREE.SphereGeometry(1, r(20, q, 8), r(12, q, 6));
      h.scale(0.08, 0.036, 0.032);
      h.translate(s * 0.53, 0.705, 0.79);
      mirrors.push(h);
      stalks.push(sweep(new THREE.LineCurve3(new THREE.Vector3(s * 0.33, 0.6, 0.8), new THREE.Vector3(s * 0.5, 0.7, 0.795)), () => [0.012, 0.004], 4, 8));
      const gl = new THREE.PlaneGeometry(0.15, 0.058);
      gl.rotateY(Math.PI);
      gl.translate(s * 0.53, 0.705, 0.756);
      glass.push(gl);
    }
    add('retrovisores', 'accent', mergeGeometries(mirrors)!);
    add('soportes de retrovisores', 'carbon', mergeGeometries(stalks)!);
    add('espejos', 'glass', mergeGeometries(glass)!, false);
  }

  // Luz trasera (posición)
  const light = new THREE.BoxGeometry(0.075, 0.035, 0.012);
  light.translate(0, 0.345, BODY_Z[1] - 0.004);

  // Fusionar por material
  const byMat = new Map<MatKey, THREE.BufferGeometry[]>();
  for (const p of parts) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (p.mat === 'carbon') fixDegenerateUv(g);
    if (!byMat.has(p.mat)) byMat.set(p.mat, []);
    byMat.get(p.mat)!.push(g);
  }
  const merged: Partial<Record<MatKey, THREE.BufferGeometry>> = {};
  for (const [k, list] of byMat) merged[k] = mergeGeometries(list)!;

  const arm = unitArm(0.042, 0.013, r(12, q, 6));
  let triangles = parts.reduce((n, p) => n + tris(p.geo), 0) + tris(flap) + tris(light);
  const arms = suspensionArms(d);
  triangles += tris(arm) * arms.length * 2;
  return { parts, merged, drsFlap: flap, drsPivot: pivot, light, arm, arms, triangles };
}

// ── Ruedas ─────────────────────────────────────────────────────────────────

export interface WheelGeometry {
  /** Partes que giran con la rueda. */
  tyre: THREE.BufferGeometry; band: THREE.BufferGeometry; rim: THREE.BufferGeometry; cap: THREE.BufferGeometry;
  /** Partes fijas al portamangueta. */
  disc: THREE.BufferGeometry; caliper: THREE.BufferGeometry; drum: THREE.BufferGeometry;
  triangles: number;
}

/** Rueda izquierda (cara exterior hacia +x); la derecha se dibuja reflejada. */
export function buildWheelGeometry(radius: number, width: number, lod: number): WheelGeometry {
  const q = LOD_DETAIL[lod];
  const seg = r(80, q, 20);
  const R = radius, rimR = 0.2286, hw = width / 2;
  // Perfil del neumático (r, x) con flanco abombado, de la cara interior a la exterior
  const prof: THREE.Vector2[] = [];
  const np = r(26, q, 10);
  for (let i = 0; i <= np; i++) {
    const t = i / np; // 0 → talón interior, 1 → talón exterior
    const a = (t - 0.5) * Math.PI; // −π/2 … π/2
    const side = Math.sign(a);
    const c = Math.cos(a), s = Math.sin(a);
    // Superelipse: banda de rodadura plana, hombro redondeado, flanco que sale algo
    const rr = rimR + 0.006 + (R - rimR - 0.006) * Math.pow(Math.abs(c), 0.32);
    const x = side * hw * Math.pow(Math.abs(s), 0.42) * (1 + 0.04 * Math.sin(Math.PI * Math.min(1, Math.abs(s) * 1.1)));
    prof.push(new THREE.Vector2(rr, x));
  }
  const tyre = new THREE.LatheGeometry(prof, seg);
  tyre.rotateZ(-Math.PI / 2);
  tyre.scale(1, 1, 1);
  // Banda de color del compuesto en el flanco exterior
  const band = new THREE.RingGeometry(0.287, 0.302, seg, 1);
  band.rotateY(Math.PI / 2);
  band.translate(hw * 1.012 + 0.002, 0, 0);
  // Llanta: barril, labio, radios y buje
  const rimParts: THREE.BufferGeometry[] = [];
  const barrel = new THREE.CylinderGeometry(rimR, rimR, width - 0.03, seg, 1, true);
  barrel.rotateZ(Math.PI / 2);
  barrel.scale(-1, 1, 1); // caras hacia dentro (se ve desde fuera a través de los radios)
  rimParts.push(barrel);
  const lip = new THREE.RingGeometry(rimR - 0.018, rimR + 0.004, seg, 1);
  lip.rotateY(Math.PI / 2);
  lip.translate(hw - 0.012, 0, 0);
  rimParts.push(lip);
  const nSpokes = lod >= 2 ? 0 : 10;
  for (let k = 0; k < nSpokes; k++) {
    const sp = new THREE.BoxGeometry(0.014, 0.16, 0.026, 1, 1, 1);
    sp.translate(0, 0.06 + 0.08, 0);
    sp.rotateZ(deg(-8)); // radio con algo de copa
    sp.translate(hw - 0.045, 0, 0);
    sp.rotateX((k / nSpokes) * Math.PI * 2);
    rimParts.push(sp);
  }
  const hub = new THREE.CylinderGeometry(0.062, 0.062, 0.05, r(28, q, 10));
  hub.rotateZ(Math.PI / 2);
  hub.translate(hw - 0.05, 0, 0);
  rimParts.push(hub);
  const rim = mergeGeometries(rimParts.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => { for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n); return g; }))!;
  rim.computeVertexNormals();
  // Tapacubos (cúpula central)
  const cap = new THREE.SphereGeometry(0.045, r(24, q, 8), r(10, q, 4), 0, Math.PI * 2, 0, Math.PI / 2);
  cap.rotateZ(-Math.PI / 2);
  cap.scale(0.5, 1, 1);
  cap.translate(hw - 0.025, 0, 0);
  // Disco, pinza y conducto de freno (por dentro)
  const disc = new THREE.LatheGeometry([new THREE.Vector2(0.1, -0.016), new THREE.Vector2(0.165, -0.016), new THREE.Vector2(0.165, 0.016), new THREE.Vector2(0.1, 0.016), new THREE.Vector2(0.1, -0.016)], r(48, q, 12));
  disc.rotateZ(-Math.PI / 2);
  disc.translate(-0.02, 0, 0);
  const caliper = new THREE.BoxGeometry(0.075, 0.11, 0.05, 1, 1, 1);
  if (lod >= 2) caliper.scale(0.001, 0.001, 0.001);
  caliper.translate(-0.02, 0.155, 0);
  caliper.rotateX(deg(-35));
  const drum = new THREE.CylinderGeometry(0.205, 0.205, width * 0.6, r(40, q, 12), 1, false);
  drum.rotateZ(Math.PI / 2);
  drum.translate(-hw * 0.4 - 0.01, 0, 0);
  const all = [tyre, band, rim, cap, disc, caliper, drum];
  return { tyre, band, rim, cap, disc, caliper, drum, triangles: all.reduce((n, g) => n + tris(g), 0) };
}

// ── Piloto y volante ───────────────────────────────────────────────────────

export interface DriverGeometry {
  helmet: THREE.BufferGeometry; visor: THREE.BufferGeometry; suit: THREE.BufferGeometry;
  gloves: THREE.BufferGeometry; wheel: THREE.BufferGeometry; display: THREE.BufferGeometry;
  /** Posición del casco y del volante (coordenadas de suelo); inclinación del volante. */
  helmetPos: THREE.Vector3; wheelPos: THREE.Vector3; wheelTilt: number;
  triangles: number;
}

export function buildDriverGeometry(lod: number): DriverGeometry {
  const q = LOD_DETAIL[lod];
  const helmetPos = new THREE.Vector3(0, 0.745, 0.42);
  const helmet = new THREE.SphereGeometry(0.135, r(36, q, 12), r(26, q, 8));
  helmet.scale(1, 1, 1.1);
  // Visera: franja delantera un poco por fuera del casco
  const visor = new THREE.SphereGeometry(0.1375, r(28, q, 8), r(8, q, 3), Math.PI / 2 - 0.95, 1.9, 1.2, 0.42);
  visor.scale(1, 1, 1.1);
  // Hombros y brazos (casi todo queda dentro del monocasco)
  const sh = new THREE.CapsuleGeometry(0.1, 0.24, lod >= 2 ? 1 : 4, r(24, q, 6));
  sh.rotateZ(Math.PI / 2);
  sh.translate(0, -0.18, -0.06);
  const armsG: THREE.BufferGeometry[] = [sh];
  for (const s of [1, -1]) {
    const from = new THREE.Vector3(s * 0.17, -0.16, -0.04), to = new THREE.Vector3(s * 0.12, -0.13, 0.31);
    if (lod < 2) armsG.push(sweep(new THREE.LineCurve3(from, to), () => [0.04, 0.04], 2, r(24, q, 6)));
  }
  const suit = mergeGeometries(armsG.map((g) => g.index ? g.toNonIndexed() : g).map((g) => { for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n); return g; }))!;
  suit.translate(helmetPos.x, helmetPos.y, helmetPos.z);
  // Volante: en su propio marco (cara hacia el piloto = −z), se inclina y gira en el modelo
  const wheel = plate([[-0.14, -0.03], [-0.13, -0.065], [-0.07, -0.072], [0.07, -0.072], [0.13, -0.065], [0.14, -0.03], [0.135, 0.045], [0.1, 0.07], [-0.1, 0.07], [-0.135, 0.045]], 0.03, 'xy', 0, 0.008, 2);
  const display = new THREE.PlaneGeometry(0.1, 0.05);
  display.rotateY(Math.PI);
  display.translate(0, 0.012, -0.0165);
  const gl: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) { const g = new THREE.SphereGeometry(0.034, r(24, q, 6), r(16, q, 4)); g.scale(1, 1.2, 1); g.translate(s * 0.135, -0.005, -0.02); gl.push(g); }
  const gloves = mergeGeometries(gl)!;
  const all = [helmet, visor, suit, gloves, wheel, display];
  return { helmet, visor, suit, gloves, wheel, display, helmetPos, wheelPos: new THREE.Vector3(0, 0.63, 0.79), wheelTilt: deg(22), triangles: all.reduce((n, g) => n + tris(g), 0) };
}
