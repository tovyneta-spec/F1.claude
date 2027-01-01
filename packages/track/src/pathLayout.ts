import type { MaterialId } from '../../../config/car.config';
import { periodicCubic, splineSamples, type SpacedControlPoint } from './builder';
import { Track, type BarrierType, type SideAttrs, type TrackMeta } from './track';

type Side = Partial<SideAttrs>;

/**
 * Posición en el trazado:
 * - número: fracción de la longitud (0 = meta);
 * - 'T5': vértice de la curva T5; 'T5<' su entrada; 'T5>' su salida;
 * - 'J5': la unión Bézier 5 del plano; 'meta': la línea de meta;
 * - '…@±m': desplazamiento en metros (p. ej. 'T1<@-150').
 */
export type PathPos = number | string;

export interface PathCorner {
  name: string;
  /** Índice de la unión de curvas Bézier del plano donde está la etiqueta (1 = final del primer tramo). */
  joint: number;
  /** Ventana (m) alrededor de la unión en la que se busca el vértice. Por defecto 90. */
  search?: number;
  /** Desplaza el centro de la ventana de búsqueda (m). */
  shift?: number;
  bankDeg?: number;
  inside?: Side;
  outside?: Side;
}

export interface PathZone {
  from: PathPos;
  to: PathPos;
  /** Ancho total de pista (m). */
  width?: number;
  left?: Side;
  right?: Side;
  both?: Side;
}

/** Elemento decorativo situado en coordenadas del plano. */
export interface PathDecor { kind: string; at: [number, number]; color?: string; label?: string }

export interface PathLayoutSpec {
  /** Trazado cerrado como `d` de un path SVG con curvas cúbicas absolutas (M x y C …). Y hacia abajo, sentido horario. */
  d: string;
  /** Punto del plano donde está la línea de meta (s = 0). Por defecto, el inicio del path. */
  start?: [number, number];
  /** Longitud de la vuelta a la que se escala el plano (m). */
  length: number;
  /** Radio mínimo del eje (m): donde el plano es más cerrado se suaviza hasta este radio. */
  minRadius: number;
  defaults: { width: number; runoff: MaterialId; runoffWidth: number; barrier: BarrierType };
  corners: PathCorner[];
  zones?: PathZone[];
  /** Alturas clave (m) por posición; interpolación cúbica periódica. */
  elevation: [PathPos, number][];
  /** Sectores temáticos de ambientación (color por tramo). */
  themes?: { name: string; from: PathPos; to: PathPos; color: string }[];
  decor?: PathDecor[];
  meta: {
    name: string;
    sectors: PathPos[];
    drsZones: [PathPos, PathPos][];
    drsDetection: PathPos[];
    gridStart: PathPos;
    pits?: { from: PathPos; to: PathPos; side: 1 | -1 };
    cutZones?: { name: string; from: PathPos; to: PathPos }[];
    tunnel?: { from: PathPos; to: PathPos };
  };
}

/** Resultado intermedio del plano: polilínea en metros, uniones y curvas detectadas. */
export interface PathPlan {
  x: Float64Array;
  z: Float64Array;
  /** Curvatura suavizada (1/m), positiva = giro a la izquierda. */
  k: Float64Array;
  step: number;
  total: number;
  /** Recorrido de cada unión Bézier (la 0 es la meta). */
  joints: number[];
  corners: { name: string; from: number; to: number; apex: number; sign: number; radius: number }[];
  /** Factor metros por unidad del plano. */
  scale: number;
  /** Coordenadas del plano → mundo (x, z). */
  toWorld: (sx: number, sy: number) => [number, number];
}

const STEP = 2;

function parseBezier(d: string): number[][][] {
  const nums = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (!/^\s*M/i.test(d) || (nums.length - 2) % 6 !== 0) throw new Error('El plano debe ser "M x y" seguido de curvas "C" absolutas');
  const segs: number[][][] = [];
  let cur = [nums[0], nums[1]];
  for (let i = 2; i < nums.length; i += 6) {
    const p = [nums[i + 4], nums[i + 5]];
    segs.push([cur, [nums[i], nums[i + 1]], [nums[i + 2], nums[i + 3]], p]);
    cur = p;
  }
  return segs;
}

/** Remuestreo uniforme de una polilínea cerrada. */
export function resample(xs: number[], zs: number[], step: number): { x: number[]; z: number[]; total: number; acc: number[] } {
  const n = xs.length;
  const acc = [0];
  for (let i = 1; i <= n; i++) acc.push(acc[i - 1] + Math.hypot(xs[i % n] - xs[i - 1], zs[i % n] - zs[i - 1]));
  const total = acc[n];
  const m = Math.round(total / step);
  const x: number[] = [], z: number[] = [];
  let f = 0;
  for (let k = 0; k < m; k++) {
    const t = (k / m) * total;
    while (acc[f + 1] < t) f++;
    const u = (t - acc[f]) / Math.max(acc[f + 1] - acc[f], 1e-12);
    x.push(xs[f] + (xs[(f + 1) % n] - xs[f]) * u);
    z.push(zs[f] + (zs[(f + 1) % n] - zs[f]) * u);
  }
  return { x, z, total, acc };
}

/** Curvatura con signo (izquierda +) por el círculo de tres puntos separados h muestras. */
export function curvature(x: number[], z: number[], h: number): number[] {
  const n = x.length;
  const k = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const a = (i - h + n) % n, c = (i + h) % n;
    const ax = x[a], az = z[a], bx = x[i], bz = z[i], cx = x[c], cz = z[c];
    const A = Math.hypot(bx - ax, bz - az), B = Math.hypot(cx - bx, cz - bz), C = Math.hypot(cx - ax, cz - az);
    // Con +X a la izquierda, un giro a la izquierda tiene producto cruzado (x,z) negativo.
    const cr = (bx - ax) * (cz - bz) - (bz - az) * (cx - bx);
    k[i] = A * B * C > 1e-9 ? (-2 * cr) / (A * B * C) : 0;
  }
  return k;
}

export function gauss(v: number[], sigma: number): number[] {
  const n = v.length, r = Math.ceil(sigma * 3);
  const w: number[] = [];
  for (let q = -r; q <= r; q++) w.push(Math.exp(-(q * q) / (2 * sigma * sigma)));
  const ws = w.reduce((a, b) => a + b, 0);
  return v.map((_, i) => { let s = 0; for (let q = -r; q <= r; q++) s += v[(i + q + n) % n] * w[q + r]; return s / ws; });
}

/** Convierte el plano en una polilínea en metros, limita el radio mínimo y localiza las curvas. */
export function planPath(spec: PathLayoutSpec): PathPlan {
  const segs = parseBezier(spec.d);
  // Plano → mundo: derecha del plano = −X, abajo del plano = −Z (vista cenital con +Z hacia arriba).
  const xs: number[] = [], zs: number[] = [];
  const jointXY: number[][] = [];
  const S = 300;
  for (const [a, b, c, e] of segs) {
    jointXY.push([-a[0], -a[1]]);
    for (let q = 0; q < S; q++) {
      const t = q / S, u = 1 - t;
      const w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
      xs.push(-(w0 * a[0] + w1 * b[0] + w2 * c[0] + w3 * e[0]));
      zs.push(-(w0 * a[1] + w1 * b[1] + w2 * c[1] + w3 * e[1]));
    }
  }
  const raw = resample(xs, zs, 0.25);
  const scale = spec.length / raw.total;
  const ox = jointXY[0][0], oz = jointXY[0][1];
  let P = resample(raw.x.map((v) => (v - ox) * scale), raw.z.map((v) => (v - oz) * scale), STEP);
  const joints0 = jointXY.map(([x, z]) => [(x - ox) * scale, (z - oz) * scale]);
  // Fracción de vuelta de cada unión en el plano original (para no confundirla con otro tramo cercano).
  const jointFrac = segs.map((_, j) => j / segs.length);
  {
    let acc = 0; const L: number[] = [];
    for (let j = 0; j < segs.length; j++) {
      L.push(acc);
      for (let q = 0; q < S; q++) { const i = j * S + q, i2 = (i + 1) % xs.length; acc += Math.hypot(xs[i2] - xs[i], zs[i2] - zs[i]); }
    }
    for (let j = 0; j < segs.length; j++) jointFrac[j] = L[j] / acc;
  }

  // Limitación de curvatura: suavizado laplaciano local donde el radio es menor que el mínimo.
  const kMax = 1 / spec.minRadius;
  for (let round = 0; round < 60; round++) {
    const x = P.x, z = P.z, n = x.length;
    const k = gauss(curvature(x, z, 3), 2);
    let worst = 0;
    const hot = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const e = Math.abs(k[i]) / kMax;
      worst = Math.max(worst, e);
      if (e > 0.97) for (let q = -12; q <= 12; q++) hot[(i + q + n) % n] = Math.max(hot[(i + q + n) % n], 1 - Math.abs(q) / 13);
    }
    if (worst <= 1) break;
    for (let it = 0; it < 20; it++) {
      const nx = x.slice(), nz = z.slice();
      for (let i = 0; i < n; i++) {
        if (!hot[i]) continue;
        const a = (i - 1 + n) % n, c = (i + 1) % n;
        nx[i] = x[i] + 0.5 * hot[i] * ((x[a] + x[c]) / 2 - x[i]);
        nz[i] = z[i] + 0.5 * hot[i] * ((z[a] + z[c]) / 2 - z[i]);
      }
      for (let i = 0; i < n; i++) { x[i] = nx[i]; z[i] = nz[i]; }
    }
    P = resample(x, z, STEP);
  }
  // Reescalado final a la longitud pedida (el suavizado acorta un poco).
  const f = spec.length / P.total;
  P = resample(P.x.map((v) => v * f), P.z.map((v) => v * f), STEP);
  const n = P.x.length, step = P.total / n;
  const toWorld = (sx: number, sy: number): [number, number] => [(-sx - ox) * scale * f, (-sy - oz) * scale * f];
  for (const j of joints0) { j[0] *= f; j[1] *= f; }
  // Línea de meta: la polilínea empieza en el punto más cercano a `start` (primer cuarto de vuelta).
  let i0 = 0;
  if (spec.start) {
    const [wx, wz] = toWorld(spec.start[0], spec.start[1]);
    let bd = Infinity;
    for (let i = 0; i < n / 4; i++) { const dd = Math.hypot(P.x[i] - wx, P.z[i] - wz); if (dd < bd) { bd = dd; i0 = i; } }
    P = { ...P, x: [...P.x.slice(i0), ...P.x.slice(0, i0)], z: [...P.z.slice(i0), ...P.z.slice(0, i0)] };
    for (let j = 0; j < jointFrac.length; j++) jointFrac[j] = (jointFrac[j] - i0 / n + 1) % 1;
  }
  const k = gauss(curvature(P.x, P.z, 3), 5);

  // Recorrido de cada unión: el punto más cercano dentro de ±8 % de su fracción de vuelta.
  const joints = joints0.map(([jx, jz], j) => {
    const c = Math.round(jointFrac[j] * n), w = Math.round(0.08 * n);
    let best = c, bd = Infinity;
    for (let q = -w; q <= w; q++) {
      const i = (c + q + n) % n;
      const dd = Math.hypot(P.x[i] - jx, P.z[i] - jz);
      if (dd < bd) { bd = dd; best = i; }
    }
    return best * step;
  });

  const corners = spec.corners.map((c) => {
    if (c.joint < 0 || c.joint >= joints.length) throw new Error(`${c.name}: la unión ${c.joint} no existe en el plano`);
    const center = Math.round((joints[c.joint] + (c.shift ?? 0)) / step);
    const win = Math.round((c.search ?? 90) / step);
    let ip = center, kp = 0;
    for (let q = -win; q <= win; q++) {
      const i = (center + q + n) % n;
      if (Math.abs(k[i]) > kp) { kp = Math.abs(k[i]); ip = i; }
    }
    const sign = Math.sign(k[ip]);
    const thr = Math.max(0.3 * kp, 1 / 800);
    let a = ip, b = ip;
    while (sign * k[(a - 1 + n) % n] > thr && (ip - a) < n / 4) a--;
    while (sign * k[(b + 1) % n] > thr && (b - ip) < n / 4) b++;
    return { name: c.name, a, b, ip, sign, radius: 1 / kp };
  });
  // Ninguna zona invade la de la curva vecina: se recorta a medio camino entre vértices.
  const order = corners.map((_, i) => i).sort((p, q) => corners[p].ip - corners[q].ip);
  const cyc = (d: number) => ((d % n) + n) % n;
  order.forEach((ci, oi) => {
    const c = corners[ci];
    const prev = corners[order[(oi - 1 + order.length) % order.length]], next = corners[order[(oi + 1) % order.length]];
    const back = Math.floor(cyc(c.ip - prev.ip) / 2), fwd = Math.floor(cyc(next.ip - c.ip) / 2);
    c.a = c.ip - Math.min(c.ip - c.a, back);
    c.b = c.ip + Math.min(c.b - c.ip, fwd);
  });
  const wrap = (i: number) => cyc(i) * step;
  const named = corners.map((c) => ({ name: c.name, from: wrap(c.a), to: wrap(c.b), apex: wrap(c.ip), sign: c.sign, radius: c.radius }));
  return { x: Float64Array.from(P.x), z: Float64Array.from(P.z), k: Float64Array.from(k), step, total: P.total, joints, corners: named, scale, toWorld };
}

/** Resuelve una PathPos en recorrido sobre la polilínea del plano. */
function resolvePos(plan: PathPlan, p: PathPos): number {
  const L = plan.total;
  if (typeof p === 'number') return ((p * L) % L + L) % L;
  const [ref, off] = p.split('@');
  let s: number;
  if (ref === 'meta') s = 0;
  else if (/^J\d+$/.test(ref)) {
    const j = Number(ref.slice(1)) % plan.joints.length;
    s = plan.joints[j];
  } else {
    const m = /^(.+?)([<>]?)$/.exec(ref)!;
    const c = plan.corners.find((cc) => cc.name === m[1]);
    if (!c) throw new Error(`No hay curva ${m[1]}`);
    s = m[2] === '<' ? c.from : m[2] === '>' ? c.to : c.apex;
  }
  s += Number(off ?? 0);
  return ((s % L) + L) % L;
}

/** ¿Está s en el intervalo cíclico [a, b]? */
const inRange = (s: number, a: number, b: number) => (a <= b ? s >= a && s <= b : s >= a || s <= b);

/**
 * Circuito a partir de un plano dibujado (curvas Bézier): se escala a la longitud
 * pedida, se suaviza donde el plano es más cerrado que el radio mínimo, se colocan
 * puntos de control cada ~4 m con atributos y se pasa la misma spline cerrada
 * que en `buildLayout`.
 */
export function buildPathLayout(spec: PathLayoutSpec, plan: PathPlan = planPath(spec)): Track {
  const df = spec.defaults;
  // La polilínea ya es suave: puntos de control densos para que la spline no añada ruido de curvatura.
  const spacing = 4;
  const nCp = Math.round(plan.total / spacing);
  const elevKeys = spec.elevation.map(([p, y]) => ({ s: resolvePos(plan, p), y }));
  const elev = periodicCubic(elevKeys, plan.total);
  const zones = (spec.zones ?? []).map((z) => ({ ...z, a: resolvePos(plan, z.from), b: resolvePos(plan, z.to) }));
  const n = plan.x.length;
  const points: SpacedControlPoint[] = [];
  for (let q = 0; q < nCp; q++) {
    const s = (q / nCp) * plan.total;
    const i = Math.round(s / plan.step) % n;
    const left: SideAttrs = { width: df.width / 2, curb: 'none', runoff: df.runoff, runoffWidth: df.runoffWidth, barrier: df.barrier };
    const right: SideAttrs = { ...left };
    const arc = Math.abs(plan.k[i]) > 1 / 350;
    if (arc) { left.curb = 'normal'; right.curb = 'normal'; }
    let bank = 0;
    for (let c = 0; c < plan.corners.length; c++) {
      const cr = plan.corners[c], sc = spec.corners[c];
      if (!inRange(s, cr.from, cr.to)) continue;
      const leftTurn = cr.sign > 0;
      Object.assign(leftTurn ? left : right, sc.inside ?? {});
      Object.assign(leftTurn ? right : left, sc.outside ?? {});
      bank = -((sc.bankDeg ?? 0) * Math.PI) / 180 * cr.sign;
    }
    for (const z of zones) {
      if (!inRange(s, z.a, z.b)) continue;
      if (z.width) { left.width = z.width / 2; right.width = z.width / 2; }
      Object.assign(left, z.both ?? {}, z.left ?? {});
      Object.assign(right, z.both ?? {}, z.right ?? {});
    }
    points.push({ x: plan.x[i], y: elev(s), z: plan.z[i], bank, left, right, arc, s });
  }
  const { samples, realS } = splineSamples(points);
  const R = (p: PathPos) => realS(resolvePos(plan, p));
  const mt = spec.meta;
  const meta: TrackMeta = {
    name: mt.name,
    sectors: mt.sectors.map(R),
    drsZones: mt.drsZones.map(([a, b]) => [R(a), R(b)] as [number, number]),
    drsDetection: mt.drsDetection.map(R),
    gridStart: R(mt.gridStart),
    corners: plan.corners.map((c) => ({ name: c.name, from: realS(c.from), to: realS(c.to), apex: realS(c.apex) })),
    cutZones: (mt.cutZones ?? []).map((z) => ({ name: z.name, from: R(z.from), to: R(z.to) })),
    pits: mt.pits ? { from: R(mt.pits.from), to: R(mt.pits.to), side: mt.pits.side } : undefined,
    tunnel: mt.tunnel ? { from: R(mt.tunnel.from), to: R(mt.tunnel.to) } : undefined,
    themes: (spec.themes ?? []).map((t) => ({ name: t.name, from: R(t.from), to: R(t.to), color: t.color })),
  };
  const track = new Track(samples, meta);
  // Decoración: a su sitio del plano, pero siempre detrás de la barrera (el plano no está a escala).
  const pr = { i: 0, s: 0, d: 0, dist: 0 };
  meta.decor = (spec.decor ?? []).map((dc) => {
    let [x, z] = plan.toWorld(dc.at[0], dc.at[1]);
    track.project(x, z, pr);
    const side = pr.d >= 0 ? 1 : -1;
    const clear = (side > 0 ? track.barrierL[pr.i] : track.barrierR[pr.i]) + 6;
    if (pr.dist < clear) {
      const p = track.pointAt(pr.s, side * clear);
      x = p.pos.x; z = p.pos.z;
      track.project(x, z, pr);
    }
    return { kind: dc.kind, x, z, s: pr.s, d: pr.d, color: dc.color, label: dc.label };
  });
  return track;
}
