import type { MaterialId } from '../../../config/car.config';
import { Track, type TrackMeta, type TrackSampleInput, type SideAttrs, type CurbType, type BarrierType } from './track';

/** Punto de control de la spline del circuito, con todos sus atributos. */
export interface ControlPoint {
  x: number;
  y: number;
  z: number;
  /** Peralte (rad), positivo = lado izquierdo más alto. */
  bank: number;
  left: SideAttrs;
  right: SideAttrs;
  /** Pertenece a una curva (los pianos se prolongan a su entrada y salida). */
  arc: boolean;
}

type Side = Partial<SideAttrs>;

/** Tramo de trazado "a tortuga": recta o arco (ángulo positivo = izquierda). */
export type Segment = {
  label?: string;
  /** Altura (m) al final del tramo: fotograma clave del perfil de altura. */
  y?: number;
  /** Ancho total de la pista (m); en los arcos se reparte igual a cada lado. */
  width?: number;
  left?: Side;
  right?: Side;
} & (
  | { kind: 'straight'; length: number | 'solve' }
  | { kind: 'arc'; radius: number; angleDeg: number; bankDeg?: number; inside?: Side; outside?: Side }
);

export interface LayoutSpec {
  segments: Segment[];
  /** Valores por defecto de cada lado. */
  defaults: { width: number; runoff: MaterialId; runoffWidth: number; barrier: BarrierType };
  /** Separación de los puntos de control (m). */
  controlSpacing?: number;
  meta: Omit<TrackMeta, 'corners' | 'cutZones' | 'sectors' | 'drsZones' | 'drsDetection' | 'gridStart' | 'pits'> & {
    /** Posiciones: número = fracción de la longitud; texto = inicio del tramo con esa etiqueta (+ "@m" para desplazar). */
    sectors: Pos[];
    drsZones: [Pos, Pos][];
    drsDetection: Pos[];
    gridStart: Pos;
    pits?: { from: Pos; to: Pos; side: 1 | -1 };
    /** Curvas: nombre, etiquetas de tramo que la forman y velocidad objetivo. */
    corners?: { name: string; labels: string[]; targetKmh?: number }[];
    /** Zonas de atajo: desde el inicio de la primera etiqueta al final de la última. */
    cutZones?: { name: string; labels: string[] }[];
  };
}

const DS = 1;

/** Posición en el trazado: fracción de longitud o 'Etiqueta' / 'Etiqueta@-40' (inicio del tramo ± m). */
export type Pos = number | string;

interface Pose { x: number; z: number; h: number }

function advance(p: Pose, sg: Segment, L: number, t: number): Pose {
  if (sg.kind === 'straight') return { x: p.x + Math.sin(p.h) * t, z: p.z + Math.cos(p.h) * t, h: p.h };
  const a = (sg.angleDeg * Math.PI) / 180, R = sg.radius, sgn = Math.sign(a);
  const cx = p.x + Math.cos(p.h) * R * sgn, cz = p.z - Math.sin(p.h) * R * sgn;
  const hh = p.h + a * (t / L);
  return { x: cx - Math.cos(hh) * R * sgn, z: cz + Math.sin(hh) * R * sgn, h: hh };
}

const segLength = (sg: Segment, solved: number[], k: { v: number }) =>
  sg.kind === 'straight' ? (sg.length === 'solve' ? solved[k.v++] : sg.length) : (Math.abs(sg.angleDeg) * Math.PI / 180) * sg.radius;

function walk(segs: Segment[], solved: number[]): Pose {
  let p: Pose = { x: 0, z: 0, h: 0 };
  const k = { v: 0 };
  for (const sg of segs) { const L = segLength(sg, solved, k); p = advance(p, sg, L, L); }
  return p;
}

/** Longitudes de las dos rectas 'solve' que cierran el trazado (sistema lineal 2×2). */
function solveClosure(segs: Segment[]): number[] {
  const nSolve = segs.filter((s) => s.kind === 'straight' && s.length === 'solve').length;
  if (nSolve === 0) return [];
  if (nSolve !== 2) throw new Error('Hacen falta exactamente dos rectas "solve"');
  const e0 = walk(segs, [0, 0]), e1 = walk(segs, [1, 0]), e2 = walk(segs, [0, 1]);
  const a = e1.x - e0.x, b = e2.x - e0.x, c = e1.z - e0.z, d = e2.z - e0.z;
  const det = a * d - b * c;
  const L = [(-e0.x * d + b * e0.z) / det, (-a * e0.z + c * e0.x) / det];
  if (L[0] < 0 || L[1] < 0) throw new Error(`Trazado imposible de cerrar: ${L.map((v) => v.toFixed(1))}`);
  return L;
}

/** Catmull-Rom centrípeta (α = 0,5) entre p1 y p2. */
function centripetal(p0: number[], p1: number[], p2: number[], p3: number[], t: number, out: number[]) {
  const d = (a: number[], b: number[]) => Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])) || 1e-4;
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
  const u = t1 + (t2 - t1) * t;
  for (let c = 0; c < 2; c++) {
    const a1 = ((t1 - u) * p0[c] + (u - t0) * p1[c]) / (t1 - t0);
    const a2 = ((t2 - u) * p1[c] + (u - t1) * p2[c]) / (t2 - t1);
    const a3 = ((t3 - u) * p2[c] + (u - t2) * p3[c]) / (t3 - t2);
    const b1 = ((t2 - u) * a1 + (u - t0) * a2) / (t2 - t0);
    const b2 = ((t3 - u) * a2 + (u - t1) * a3) / (t3 - t1);
    out[c] = ((t2 - u) * b1 + (u - t1) * b2) / (t2 - t1);
  }
}

/** Interpolación cúbica periódica de Hermite (tangentes de Catmull-Rom) por recorrido. */
export function periodicCubic(keys: { s: number; y: number }[], total: number): (s: number) => number {
  if (keys.length === 0) return () => 0;
  if (keys.length === 1) return () => keys[0].y;
  const K = keys.slice().sort((a, b) => a.s - b.s);
  const n = K.length;
  const at = (k: number) => { const q = ((k % n) + n) % n; const wrap = Math.floor(k / n); return { s: K[q].s + wrap * total, y: K[q].y }; };
  const T = K.map((_, k) => { const a = at(k - 1), b = at(k + 1); return (b.y - a.y) / (b.s - a.s); });
  const tan = (k: number) => T[((k % n) + n) % n];
  return (s: number) => {
    const ss = ((s % total) + total) % total;
    let k = -1; // antes de la primera clave: viene de la última de la vuelta anterior
    for (let lo = 0, hi = n - 1; lo <= hi;) { const m = (lo + hi) >> 1; if (K[m].s <= ss) { k = m; lo = m + 1; } else hi = m - 1; }
    const a = at(k), b = at(k + 1);
    const h = b.s - a.s, t = (ss - a.s) / h;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * a.y + (t3 - 2 * t2 + t) * h * tan(k) + (-2 * t3 + 3 * t2) * b.y + (t3 - t2) * h * tan(k + 1);
  };
}

/**
 * Construye un circuito cerrado. El trazado se describe con rectas y arcos (fácil
 * de diseñar con radios y velocidades), que se convierten en puntos de control
 * cada ~10 m con todos sus atributos. Por ellos pasa una spline cerrada
 * Catmull-Rom centrípeta, que suaviza las transiciones recta-curva como una
 * clotoide, y se remuestrea cada 1 m en la tabla de pista.
 */
export function buildLayout(spec: LayoutSpec): Track {
  return new Track(...sampleLayout(spec));
}

export function controlPoints(spec: LayoutSpec): { points: ControlPoint[]; segStart: number[]; segEnd: number[]; total: number } {
  const segs = spec.segments;
  const solved = solveClosure(segs);
  const totalAngle = segs.reduce((a, s) => a + (s.kind === 'arc' ? s.angleDeg : 0), 0);
  if (Math.abs(Math.abs(totalAngle) - 360) > 1e-6) throw new Error(`Los giros suman ${totalAngle}°, no ±360°`);
  const end = walk(segs, solved);
  if (Math.hypot(end.x, end.z) > 0.01) throw new Error(`El trazado no cierra (residuo ${Math.hypot(end.x, end.z).toFixed(2)} m)`);

  const spacing = spec.controlSpacing ?? 10;
  const df = spec.defaults;
  const base = (): SideAttrs => ({ width: df.width / 2, curb: 'none', runoff: df.runoff, runoffWidth: df.runoffWidth, barrier: df.barrier });
  const points: ControlPoint[] = [];
  const yKeys: { s: number; y: number }[] = [];
  const segStart: number[] = [], segEnd: number[] = [];
  let p: Pose = { x: 0, z: 0, h: 0 };
  let s0 = 0;
  const k = { v: 0 };
  for (const sg of segs) {
    const L = segLength(sg, solved, k);
    const left = base(), right = base();
    if (sg.width) { left.width = sg.width / 2; right.width = sg.width / 2; }
    let bank = 0;
    if (sg.kind === 'arc') {
      const isLeft = sg.angleDeg > 0;
      left.curb = 'normal'; right.curb = 'normal';
      Object.assign(isLeft ? left : right, sg.inside ?? {});
      Object.assign(isLeft ? right : left, sg.outside ?? {});
      // Peralte hacia el interior: el exterior queda más alto.
      bank = -((sg.bankDeg ?? 0) * Math.PI) / 180 * Math.sign(sg.angleDeg);
    }
    Object.assign(left, sg.left ?? {});
    Object.assign(right, sg.right ?? {});
    const nPts = Math.max(1, Math.round(L / spacing));
    segStart.push(s0);
    for (let q = 0; q < nPts; q++) {
      const t = (q / nPts) * L;
      const pp = advance(p, sg, L, t);
      points.push({ x: pp.x, y: 0, z: pp.z, bank, left: { ...left }, right: { ...right }, arc: sg.kind === 'arc' });
      (points[points.length - 1] as ControlPoint & { s?: number }).s = s0 + t;
    }
    p = advance(p, sg, L, L);
    s0 += L;
    segEnd.push(s0);
    if (sg.y !== undefined) yKeys.push({ s: s0, y: sg.y });
  }
  const total = s0;
  // La última altura clave cae en s = total ≡ 0
  for (const kk of yKeys) if (Math.abs(kk.s - total) < 1e-6) kk.s = 0;
  const elev = periodicCubic(yKeys, total);
  for (const cp of points) cp.y = elev((cp as ControlPoint & { s: number }).s);
  return { points, segStart, segEnd, total };
}

/** Punto de control con su recorrido nominal (m). */
export type SpacedControlPoint = ControlPoint & { s: number };

/**
 * Spline cerrada Catmull-Rom centrípeta por los puntos de control, remuestreada
 * cada DS con atributos interpolados y suavizados. `realS` convierte un recorrido
 * nominal (el de los puntos de control) en recorrido real de la spline.
 */
export function splineSamples(points: SpacedControlPoint[]): { samples: TrackSampleInput[]; total: number; realS: (sNom: number) => number } {
  const m = points.length;
  // Spline cerrada: muestreo fino por tramo, longitud de arco acumulada y remuestreo cada DS.
  const fine: { x: number; z: number; seg: number; t: number }[] = [];
  const tmp = [0, 0];
  const P = (i: number) => { const c = points[((i % m) + m) % m]; return [c.x, c.z]; };
  const SUB = 24;
  for (let i = 0; i < m; i++) {
    for (let q = 0; q < SUB; q++) {
      centripetal(P(i - 1), P(i), P(i + 1), P(i + 2), q / SUB, tmp);
      fine.push({ x: tmp[0], z: tmp[1], seg: i, t: q / SUB });
    }
  }
  const acc = new Float64Array(fine.length + 1);
  for (let i = 1; i <= fine.length; i++) {
    const a = fine[i - 1], b = fine[i % fine.length];
    acc[i] = acc[i - 1] + Math.hypot(b.x - a.x, b.z - a.z);
  }
  const total = acc[fine.length];
  const n = Math.round(total / DS);
  const raw: (TrackSampleInput & { arc: boolean; sNom: number })[] = [];
  let f = 0;
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  for (let k = 0; k < n; k++) {
    const target = (k / n) * total;
    while (acc[f + 1] < target) f++;
    const u = (target - acc[f]) / Math.max(acc[f + 1] - acc[f], 1e-9);
    const A = fine[f], B = fine[(f + 1) % fine.length];
    const x = lerp(A.x, B.x, u), z = lerp(A.z, B.z, u);
    // Atributos: interpolados entre puntos de control (posición fraccionaria en la spline)
    const pos = A.seg + A.t + u / SUB;
    const i0 = Math.floor(pos) % m, i1 = (i0 + 1) % m, w = pos - Math.floor(pos);
    const c0 = points[i0], c1 = points[i1];
    const near = w < 0.5 ? c0 : c1;
    raw.push({
      x, z, y: lerp(c0.y, c1.y, w), bank: lerp(c0.bank, c1.bank, w),
      left: { ...near.left, width: lerp(c0.left.width, c1.left.width, w), runoffWidth: lerp(c0.left.runoffWidth, c1.left.runoffWidth, w) },
      right: { ...near.right, width: lerp(c0.right.width, c1.right.width, w), runoffWidth: lerp(c0.right.runoffWidth, c1.right.runoffWidth, w) },
      arc: near.arc,
      sNom: (near as ControlPoint & { s: number }).s,
    });
  }
  // Transiciones suaves de peralte y anchos.
  const smooth = (get: (r: (typeof raw)[0]) => number, set: (r: (typeof raw)[0], v: number) => void, passes: number) => {
    const v = raw.map(get);
    const t = new Float64Array(n);
    for (let p = 0; p < passes; p++) {
      for (let i = 0; i < n; i++) t[i] = (v[(i - 1 + n) % n] + v[i] + v[(i + 1) % n]) / 3;
      for (let i = 0; i < n; i++) v[i] = t[i];
    }
    raw.forEach((r, i) => set(r, v[i]));
  };
  smooth((r) => r.bank, (r, v) => { r.bank = v; }, 40);
  smooth((r) => r.left.width, (r, v) => { r.left.width = v; }, 30);
  smooth((r) => r.right.width, (r, v) => { r.right.width = v; }, 30);
  smooth((r) => r.left.runoffWidth, (r, v) => { r.left.runoffWidth = v; }, 20);
  smooth((r) => r.right.runoffWidth, (r, v) => { r.right.runoffWidth = v; }, 20);
  // Los pianos de las curvas se prolongan 20 m a la entrada y a la salida.
  const ext = 20;
  const rank: Record<CurbType, number> = { none: 0, normal: 1, ancho: 2 };
  for (const side of ['left', 'right'] as const) {
    const orig = raw.map((r) => (r.arc ? r[side].curb : 'none'));
    for (let i = 0; i < n; i++) {
      let best: CurbType = raw[i][side].curb;
      for (let k2 = -ext; k2 <= ext; k2++) {
        const c = orig[(i + k2 + n) % n];
        if (rank[c] > rank[best]) best = c;
      }
      raw[i][side].curb = best;
    }
  }
  // Conversión de recorridos nominales a recorridos reales de la spline.
  const realS = (sNom: number) => {
    let best = 0, bd = Infinity;
    for (let i = 0; i < n; i++) { const d = Math.abs(raw[i].sNom - sNom); if (d < bd) { bd = d; best = i; } }
    return (best / n) * total;
  };
  const samples: TrackSampleInput[] = raw.map(({ arc: _a, sNom: _s, ...r }) => r);
  return { samples, total, realS };
}

function sampleLayout(spec: LayoutSpec): [TrackSampleInput[], TrackMeta] {
  const { points, segStart, segEnd } = controlPoints(spec);
  const { samples, realS } = splineSamples(points as SpacedControlPoint[]);
  const nominalTotal = segEnd[segEnd.length - 1];
  const mt = spec.meta;
  const labelIdx = (lb: string) => {
    const i = spec.segments.findIndex((sg) => sg.label === lb);
    if (i < 0) throw new Error(`No hay tramo con la etiqueta ${lb}`);
    return i;
  };
  const frac = (p: Pos) => {
    if (typeof p === 'number') return realS(p * nominalTotal);
    const [lb, off] = p.split('@');
    const sn = segStart[labelIdx(lb)] + Number(off ?? 0);
    return realS(((sn % nominalTotal) + nominalTotal) % nominalTotal);
  };
  const corners = (mt.corners ?? []).map((c) => {
    const a = labelIdx(c.labels[0]), b = labelIdx(c.labels[c.labels.length - 1]);
    const from = realS(segStart[a]), to = realS(segEnd[b] % nominalTotal);
    return { name: c.name, from, to, apex: realS((segStart[a] + segEnd[b]) / 2), targetKmh: c.targetKmh };
  });
  const cutZones = (mt.cutZones ?? []).map((z) => ({ name: z.name, from: realS(segStart[labelIdx(z.labels[0])]), to: realS(segEnd[labelIdx(z.labels[z.labels.length - 1])]) }));
  return [samples, {
    name: mt.name,
    sectors: mt.sectors.map(frac),
    drsZones: mt.drsZones.map(([a, b]) => [frac(a), frac(b)] as [number, number]),
    drsDetection: mt.drsDetection.map(frac),
    gridStart: frac(mt.gridStart),
    corners, cutZones,
    pits: mt.pits ? { from: frac(mt.pits.from), to: frac(mt.pits.to), side: mt.pits.side } : undefined,
  }];
}
