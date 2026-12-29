import { V3 } from '@v10/shared';
import type { Surface, SurfaceSample, Barriers, BarrierHit } from '@v10/physics';
import type { MaterialId } from '../../../config/car.config';

/** Tipo de piano: ninguno, normal (1,2 m) o ancho (2 m, salidas y chicanes). */
export type CurbType = 'none' | 'normal' | 'ancho';
/** Tipo de barrera al final de la escapatoria. */
export type BarrierType = 'neumaticos' | 'hormigon';

export const CURB_WIDTHS: Record<CurbType, number> = { none: 0, normal: 1.2, ancho: 2.0 };

/** Atributos de un lado de la pista. */
export interface SideAttrs {
  /** Distancia del eje a la línea blanca (m). */
  width: number;
  curb: CurbType;
  runoff: MaterialId;
  /** Anchura de la escapatoria tras el piano (m). */
  runoffWidth: number;
  barrier: BarrierType;
}

/** Atributos por muestra (cada ~1 m) del eje del circuito. */
export interface TrackSampleInput {
  x: number;
  y: number;
  z: number;
  /** Peralte (rad); positivo = el lado izquierdo más alto. */
  bank: number;
  left: SideAttrs;
  right: SideAttrs;
}

/** Zona marcada donde se puede atajar (chicanes y enlazadas). */
export interface CutZone { name: string; from: number; to: number }

/** Curva con nombre para el cuaderno de ruta, los tests y las capturas. */
export interface CornerInfo { name: string; from: number; to: number; apex: number; targetKmh?: number }

export interface TrackMeta {
  name: string;
  /** Zonas de DRS [inicio, fin] en metros de recorrido. */
  drsZones: [number, number][];
  /** Puntos de detección de DRS. */
  drsDetection: number[];
  /** Límites de sector en metros (el primero es la meta, 0). */
  sectors: number[];
  /** Posición de la parrilla: s de la pole (los demás detrás). */
  gridStart: number;
  corners?: CornerInfo[];
  cutZones?: CutZone[];
  /** Tramo de la recta de meta junto al que van los boxes [desde, hasta] y el lado (+1 izquierda). */
  pits?: { from: number; to: number; side: 1 | -1 };
  /** Tramo cubierto por el túnel (decorado: la física solo ve los muros). */
  tunnel?: { from: number; to: number };
  /** Sectores temáticos de ambientación. */
  themes?: { name: string; from: number; to: number; color: string }[];
  /** Elementos decorativos (posición en el mundo y proyección sobre la pista). */
  decor?: { kind: string; x: number; z: number; s: number; d: number; color?: string; label?: string }[];
}

const CELL = 20;
/** Holgura entre una barrera y el borde del otro tramo cuando dos tramos pasan cerca. */
const BARRIER_GAP = 1.5;

export interface Projection {
  /** Índice de muestra inferior. */
  i: number;
  /** Recorrido (m) desde la meta. */
  s: number;
  /** Desplazamiento lateral (m), positivo = izquierda. */
  d: number;
  /** Distancia horizontal al eje. */
  dist: number;
}

const BARRIERS: BarrierType[] = ['neumaticos', 'hormigon'];

/**
 * Circuito muestreado. Lo usan las físicas (superficie y barreras), los bots, el
 * render y los límites de pista. Sin dependencias del navegador.
 */
export class Track implements Surface, Barriers {
  readonly n: number;
  readonly length: number;
  readonly px: Float64Array; readonly py: Float64Array; readonly pz: Float64Array;
  /** Tangente horizontal unitaria. */
  readonly tx: Float64Array; readonly tz: Float64Array;
  /** Pendiente longitudinal (dy/ds). */
  readonly slope: Float64Array;
  readonly s: Float64Array;
  readonly bank: Float64Array;
  /** Distancia del eje a la línea blanca, izquierda y derecha. */
  readonly wL: Float64Array; readonly wR: Float64Array;
  /** Anchura del piano (0 = sin piano). */
  readonly curbL: Float64Array; readonly curbR: Float64Array;
  readonly runoffWL: Float64Array; readonly runoffWR: Float64Array;
  /** Distancia del eje a la barrera (recortada donde dos tramos pasan cerca). */
  readonly barrierL: Float64Array; readonly barrierR: Float64Array;
  readonly barrierTL: Uint8Array; readonly barrierTR: Uint8Array;
  readonly curvature: Float64Array;
  readonly runoffL: MaterialId[]; readonly runoffR: MaterialId[];
  readonly meta: TrackMeta;
  private readonly grid = new Map<string, number[]>();

  constructor(samples: TrackSampleInput[], meta: TrackMeta) {
    const n = samples.length;
    this.n = n;
    this.meta = meta;
    const f = () => new Float64Array(n);
    this.px = f(); this.py = f(); this.pz = f(); this.tx = f(); this.tz = f(); this.slope = f();
    this.s = f(); this.bank = f(); this.wL = f(); this.wR = f(); this.curbL = f(); this.curbR = f();
    this.runoffWL = f(); this.runoffWR = f(); this.barrierL = f(); this.barrierR = f(); this.curvature = f();
    this.barrierTL = new Uint8Array(n); this.barrierTR = new Uint8Array(n);
    this.runoffL = new Array(n); this.runoffR = new Array(n);
    for (let i = 0; i < n; i++) {
      const p = samples[i];
      this.px[i] = p.x; this.py[i] = p.y; this.pz[i] = p.z; this.bank[i] = p.bank;
      this.wL[i] = p.left.width; this.wR[i] = p.right.width;
      this.curbL[i] = CURB_WIDTHS[p.left.curb]; this.curbR[i] = CURB_WIDTHS[p.right.curb];
      this.runoffL[i] = p.left.runoff; this.runoffR[i] = p.right.runoff;
      this.runoffWL[i] = p.left.runoffWidth; this.runoffWR[i] = p.right.runoffWidth;
      this.barrierTL[i] = BARRIERS.indexOf(p.left.barrier); this.barrierTR[i] = BARRIERS.indexOf(p.right.barrier);
    }
    let acc = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const dx = this.px[j] - this.px[i], dz = this.pz[j] - this.pz[i];
      const h = Math.hypot(dx, dz) || 1e-9;
      this.tx[i] = dx / h; this.tz[i] = dz / h;
      this.slope[i] = (this.py[j] - this.py[i]) / h;
      this.s[i] = acc;
      acc += h;
    }
    this.length = acc;
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n;
      // Curvatura con signo (+ = giro a la izquierda): variación del rumbo.
      const h0 = Math.atan2(this.tx[a], this.tz[a]);
      const h1 = Math.atan2(this.tx[i], this.tz[i]);
      let dh = h1 - h0;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      const ds = i > 0 ? this.s[i] - this.s[a] : this.length - this.s[a];
      this.curvature[i] = dh / Math.max(ds, 1e-6);
    }
    this.smoothCurvature(4);
    for (let i = 0; i < n; i++) {
      const key = this.key(Math.floor(this.px[i] / CELL), Math.floor(this.pz[i] / CELL));
      let arr = this.grid.get(key);
      if (!arr) this.grid.set(key, (arr = []));
      arr.push(i);
    }
    this.placeBarriers();
  }

  private smoothCurvature(passes: number) {
    const n = this.n, c = this.curvature, tmp = new Float64Array(n);
    for (let p = 0; p < passes; p++) {
      for (let i = 0; i < n; i++) tmp[i] = (c[(i - 1 + n) % n] + 2 * c[i] + c[(i + 1) % n]) / 4;
      c.set(tmp);
    }
  }

  /**
   * Barreras al final de cada escapatoria. Donde dos tramos pasan cerca (la
   * escapatoria de uno llegaría a la pista del otro), la barrera se acerca hasta
   * dejar `BARRIER_GAP` m con el borde del otro tramo, sin invadir el piano
   * propio. En el interior de las curvas cerradas no pasa del 90 % del radio.
   */
  private placeBarriers() {
    const n = this.n;
    for (const side of [1, -1] as const) {
      const out = side > 0 ? this.barrierL : this.barrierR;
      for (let i = 0; i < n; i++) {
        const w = side > 0 ? this.wL[i] : this.wR[i];
        const own = w + (side > 0 ? this.curbL[i] : this.curbR[i]);
        let d = own + (side > 0 ? this.runoffWL[i] : this.runoffWR[i]);
        const k = this.curvature[i] * side;
        if (k > 0) d = Math.max(own + 0.5, Math.min(d, 0.9 / k));
        const lx = this.tz[i], lz = -this.tx[i];
        const clear = (dd: number) => this.clearOfOthers(i, this.px[i] + lx * side * dd, this.pz[i] + lz * side * dd);
        if (!clear(d)) {
          let lo = own + 0.3, hi = d;
          if (!clear(lo)) { out[i] = lo; continue; }
          for (let it = 0; it < 14; it++) { const m = (lo + hi) / 2; if (clear(m)) lo = m; else hi = m; }
          d = lo;
        }
        out[i] = d;
      }
      // Suavizado (sin pasar nunca del valor de partida) para que no haya dientes.
      const tmp = new Float64Array(n);
      for (let p = 0; p < 6; p++) {
        for (let i = 0; i < n; i++) tmp[i] = Math.min(out[i], (out[(i - 1 + n) % n] + 2 * out[i] + out[(i + 1) % n]) / 4);
        out.set(tmp);
      }
    }
  }

  /** ¿El punto queda fuera de la pista y los pianos de los tramos lejanos (en s) a i? */
  private clearOfOthers(i: number, x: number, z: number): boolean {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const arr = this.grid.get(this.key(cx + a, cz + b));
      if (!arr) continue;
      for (const k of arr) {
        let ds = Math.abs(this.s[k] - this.s[i]); ds = Math.min(ds, this.length - ds);
        if (ds < 120) continue;
        const dx = x - this.px[k], dz = z - this.pz[k];
        const along = dx * this.tx[k] + dz * this.tz[k];
        if (Math.abs(along) > 1.5) continue;
        const d = dx * this.tz[k] - dz * this.tx[k];
        const lim = (d > 0 ? this.wL[k] + this.curbL[k] : this.wR[k] + this.curbR[k]) + BARRIER_GAP;
        if (Math.abs(d) < lim) return false;
      }
    }
    return true;
  }

  private key(cx: number, cz: number) { return cx + ',' + cz; }

  /** Línea blanca del lado del desplazamiento d. */
  width(i: number, d: number): number { return d > 0 ? this.wL[i] : this.wR[i]; }
  /** Barrera del lado de d. */
  edge(i: number, d = 1): number { return d > 0 ? this.barrierL[i] : this.barrierR[i]; }
  /** Barrera más lejana de los dos lados (render del terreno). */
  maxEdge(i: number): number { return Math.max(this.barrierL[i], this.barrierR[i]); }
  barrierType(i: number, d: number): BarrierType { return BARRIERS[d > 0 ? this.barrierTL[i] : this.barrierTR[i]]; }

  /** Muestra más cercana (búsqueda en anillos de la rejilla). */
  nearest(x: number, z: number, hint = -1): number {
    // Búsqueda local rápida alrededor de una pista previa (coches en movimiento).
    if (hint >= 0) {
      let best = hint, bd = this.d2(hint, x, z), at = 0;
      for (let k = 1; k < 40; k++) {
        const a = (hint + k) % this.n, b = (hint - k + this.n) % this.n;
        const da = this.d2(a, x, z), db = this.d2(b, x, z);
        if (da < bd) { bd = da; best = a; at = k; }
        if (db < bd) { bd = db; best = b; at = k; }
      }
      // En el borde de la ventana, el mínimo está más allá (la pista venía de otro coche)
      if (bd < 900 && at < 38) return best;
    }
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    let best = -1, bd = Infinity;
    for (let r = 0; r < 6; r++) {
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const arr = this.grid.get(this.key(cx + i, cz + j));
        if (!arr) continue;
        for (const k of arr) { const d = this.d2(k, x, z); if (d < bd) { bd = d; best = k; } }
      }
      // Un anillo más tras encontrar candidato garantiza el mínimo.
      if (best >= 0 && (r + 1) * CELL > Math.sqrt(bd) + CELL) return best;
    }
    // Lejos de la pista (terreno, decorado): recorrido grueso de todas las muestras y refinado local.
    best = 0; bd = Infinity;
    for (let k = 0; k < this.n; k += 4) { const d = this.d2(k, x, z); if (d < bd) { bd = d; best = k; } }
    const c = best;
    for (let q = -4; q <= 4; q++) { const k = (c + q + this.n) % this.n; const d = this.d2(k, x, z); if (d < bd) { bd = d; best = k; } }
    return best;
  }

  private d2(i: number, x: number, z: number) { const dx = this.px[i] - x, dz = this.pz[i] - z; return dx * dx + dz * dz; }

  /** Proyección de un punto sobre el eje. */
  project(x: number, z: number, out: Projection, hint = -1): Projection {
    let i = this.nearest(x, z, hint);
    // Elegir el segmento [i, i+1] o [i-1, i] según el lado.
    const dx = x - this.px[i], dz = z - this.pz[i];
    let along = dx * this.tx[i] + dz * this.tz[i];
    if (along < 0) {
      i = (i - 1 + this.n) % this.n;
      along = (x - this.px[i]) * this.tx[i] + (z - this.pz[i]) * this.tz[i];
    }
    const ex = x - this.px[i], ez = z - this.pz[i];
    // Izquierda horizontal = (tz, -tx): con +Z adelante, +X es la izquierda.
    const lx = this.tz[i], lz = -this.tx[i];
    out.i = i;
    out.d = ex * lx + ez * lz;
    let s = this.s[i] + along;
    if (s >= this.length) s -= this.length;
    if (s < 0) s += this.length;
    out.s = s;
    out.dist = Math.abs(out.d);
    return out;
  }

  private readonly _proj: Projection = { i: 0, s: 0, d: 0, dist: 0 };
  private hint = -1;

  /** Superficie: altura, normal y material en (x, z). */
  sample(x: number, z: number, out: SurfaceSample): void {
    const p = this.project(x, z, this._proj, this.hint);
    this.hint = p.i;
    const i = p.i, j = (i + 1) % this.n;
    const segLen = this.s[j] - this.s[i] > 0 ? this.s[j] - this.s[i] : this.length - this.s[i];
    const t = Math.min(1, Math.max(0, (p.s - this.s[i]) / Math.max(segLen, 1e-6)));
    const cy = this.py[i] + (this.py[j] - this.py[i]) * t;
    const bank = this.bank[i] + (this.bank[j] - this.bank[i]) * t;
    const d = p.d;
    const ad = Math.abs(d);
    const left = d > 0;
    const w = left ? this.wL[i] : this.wR[i];
    const curbW = left ? this.curbL[i] : this.curbR[i];
    const edge = left ? this.barrierL[i] : this.barrierR[i];
    const tb = Math.tan(bank);
    let height: number, onBank: boolean;
    if (ad <= edge) { height = cy + d * tb; onBank = true; }
    else {
      // Más allá de la barrera: terreno que vuelve suavemente a la cota del eje.
      const e = Math.sign(d) * edge;
      const k = Math.min(1, (ad - edge) / 25);
      height = cy + e * tb * (1 - k * k * (3 - 2 * k));
      onBank = false;
    }
    out.height = height;
    // Normal = T × B, con T la tangente 3D y B la izquierda peraltada.
    const tx = this.tx[i], tz = this.tz[i], sl = this.slope[i];
    const lx = tz, lz = -tx;
    const by = onBank ? tb : 0;
    const nx = sl * lz - tz * by;
    const ny = tz * lx - tx * lz;
    const nz = tx * by - sl * lx;
    out.normal.set(nx, ny, nz).normalize();
    if (out.normal.y < 0) out.normal.scale(-1);
    if (ad <= w) out.material = 'asphalt';
    else if (ad <= w + curbW) out.material = 'curb';
    else if (ad <= edge) out.material = left ? this.runoffL[i] : this.runoffR[i];
    else out.material = 'grass';
  }

  private readonly _bproj: Projection = { i: 0, s: 0, d: 0, dist: 0 };
  private bhint = -1;

  /** Contacto de un punto con la barrera de su lado (físicas). */
  barrierContact(x: number, z: number, out: BarrierHit): boolean {
    const p = this.project(x, z, this._bproj, this.bhint);
    this.bhint = p.i;
    const left = p.d > 0;
    const edge = left ? this.barrierL[p.i] : this.barrierR[p.i];
    const depth = p.dist - edge;
    // Más de 3 m dentro: el punto está al otro lado del muro (no se empuja a través de él).
    if (depth <= 0 || depth > 3) return false;
    const side = left ? 1 : -1;
    out.depth = depth;
    out.nx = -side * this.tz[p.i];
    out.nz = side * this.tx[p.i];
    out.type = left ? this.barrierTL[p.i] : this.barrierTR[p.i];
    return true;
  }

  /** Posición y rumbo del eje en un recorrido s (para parrilla, reaparición, cámaras). */
  pointAt(s: number, d = 0): { pos: V3; yaw: number; i: number } {
    let ss = s % this.length; if (ss < 0) ss += this.length;
    const i = this.indexAt(ss), j = (i + 1) % this.n;
    const segLen = this.s[j] - this.s[i] > 0 ? this.s[j] - this.s[i] : this.length - this.s[i];
    const t = (ss - this.s[i]) / segLen;
    const x = this.px[i] + (this.px[j] - this.px[i]) * t + this.tz[i] * d;
    const z = this.pz[i] + (this.pz[j] - this.pz[i]) * t - this.tx[i] * d;
    const y = this.py[i] + (this.py[j] - this.py[i]) * t + d * Math.tan(this.bank[i]);
    return { pos: new V3(x, y, z), yaw: Math.atan2(this.tx[i], this.tz[i]), i };
  }

  /** Índice de la muestra con s ≤ ss (búsqueda binaria). */
  indexAt(ss: number): number {
    let lo = 0, hi = this.n - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.s[m] <= ss) lo = m; else hi = m - 1; }
    return lo;
  }

  /** Índice de sector (0..n-1) para un recorrido s. */
  sectorAt(s: number): number {
    const sec = this.meta.sectors;
    let k = 0;
    for (let i = 0; i < sec.length; i++) if (s >= sec[i]) k = i;
    return k;
  }

  inDrsZone(s: number): boolean {
    for (const [a, b] of this.meta.drsZones) {
      if (a <= b ? s >= a && s <= b : s >= a || s <= b) return true;
    }
    return false;
  }

  /** Zona de atajo que contiene s, si la hay. */
  cutZoneAt(s: number): CutZone | null {
    for (const z of this.meta.cutZones ?? []) if (z.from <= z.to ? s >= z.from && s <= z.to : s >= z.from || s <= z.to) return z;
    return null;
  }
}
