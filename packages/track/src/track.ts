import { V3 } from '@v10/shared';
import type { Surface, SurfaceSample } from '@v10/physics';
import type { MaterialId } from '../../../config/car.config';

/** Atributos por muestra (cada ~1 m) del eje del circuito. */
export interface TrackSampleInput {
  x: number;
  y: number;
  z: number;
  /** Peralte (rad); positivo = el lado izquierdo más alto. */
  bank: number;
  halfWidth: number;
  curbLeft: boolean;
  curbRight: boolean;
  runoffLeft: MaterialId;
  runoffRight: MaterialId;
}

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
}

const CURB_WIDTH = 1.2;
const RUNOFF_WIDTH = 18;
const CELL = 20;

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

/**
 * Circuito muestreado. Lo usan las físicas (superficie), los bots, el render
 * y los límites de pista. Sin dependencias del navegador.
 */
export class Track implements Surface {
  readonly n: number;
  readonly length: number;
  readonly px: Float64Array; readonly py: Float64Array; readonly pz: Float64Array;
  /** Tangente horizontal unitaria. */
  readonly tx: Float64Array; readonly tz: Float64Array;
  /** Pendiente longitudinal (dy/ds). */
  readonly slope: Float64Array;
  readonly s: Float64Array;
  readonly bank: Float64Array;
  readonly halfWidth: Float64Array;
  readonly curvature: Float64Array;
  readonly curbL: Uint8Array; readonly curbR: Uint8Array;
  readonly runoffL: MaterialId[]; readonly runoffR: MaterialId[];
  readonly meta: TrackMeta;
  private readonly grid = new Map<string, number[]>();

  constructor(samples: TrackSampleInput[], meta: TrackMeta) {
    const n = samples.length;
    this.n = n;
    this.meta = meta;
    this.px = new Float64Array(n); this.py = new Float64Array(n); this.pz = new Float64Array(n);
    this.tx = new Float64Array(n); this.tz = new Float64Array(n); this.slope = new Float64Array(n);
    this.s = new Float64Array(n); this.bank = new Float64Array(n); this.halfWidth = new Float64Array(n);
    this.curvature = new Float64Array(n);
    this.curbL = new Uint8Array(n); this.curbR = new Uint8Array(n);
    this.runoffL = new Array(n); this.runoffR = new Array(n);
    for (let i = 0; i < n; i++) {
      const p = samples[i];
      this.px[i] = p.x; this.py[i] = p.y; this.pz[i] = p.z;
      this.bank[i] = p.bank; this.halfWidth[i] = p.halfWidth;
      this.curbL[i] = p.curbLeft ? 1 : 0; this.curbR[i] = p.curbRight ? 1 : 0;
      this.runoffL[i] = p.runoffLeft; this.runoffR[i] = p.runoffRight;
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
  }

  private smoothCurvature(passes: number) {
    const n = this.n, c = this.curvature, tmp = new Float64Array(n);
    for (let p = 0; p < passes; p++) {
      for (let i = 0; i < n; i++) tmp[i] = (c[(i - 1 + n) % n] + 2 * c[i] + c[(i + 1) % n]) / 4;
      c.set(tmp);
    }
  }

  private key(cx: number, cz: number) { return cx + ',' + cz; }

  /** Ancho total de la zona con superficie definida a cada lado. */
  edge(i: number): number { return this.halfWidth[i] + CURB_WIDTH + RUNOFF_WIDTH; }

  /** Muestra más cercana (búsqueda en anillos de la rejilla). */
  nearest(x: number, z: number, hint = -1): number {
    // Búsqueda local rápida alrededor de una pista previa (coches en movimiento).
    if (hint >= 0) {
      let best = hint, bd = this.d2(hint, x, z);
      for (let k = 1; k < 40; k++) {
        const a = (hint + k) % this.n, b = (hint - k + this.n) % this.n;
        const da = this.d2(a, x, z), db = this.d2(b, x, z);
        if (da < bd) { bd = da; best = a; }
        if (db < bd) { bd = db; best = b; }
      }
      if (bd < 900) return best;
    }
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    let best = -1, bd = Infinity;
    for (let r = 0; r < 60; r++) {
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const arr = this.grid.get(this.key(cx + i, cz + j));
        if (!arr) continue;
        for (const k of arr) { const d = this.d2(k, x, z); if (d < bd) { bd = d; best = k; } }
      }
      // Un anillo más tras encontrar candidato garantiza el mínimo.
      if (best >= 0 && (r + 1) * CELL > Math.sqrt(bd) + CELL) break;
    }
    return best < 0 ? 0 : best;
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
    // Izquierda horizontal = (tz, -tx) rotado: con +Z adelante, +X es la izquierda.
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
    const hw = this.halfWidth[i];
    const d = p.d;
    const ad = Math.abs(d);
    const edge = this.edge(i);
    const tb = Math.tan(bank);
    let height: number, onBank: boolean;
    if (ad <= edge) { height = cy + d * tb; onBank = true; }
    else {
      // Fuera de la zona definida: terreno que vuelve suavemente a la cota del eje.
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
    // T = (tx, sl, tz); B = (lx, by, lz)
    const nx = sl * lz - tz * by;
    const ny = tz * lx - tx * lz;
    const nz = tx * by - sl * lx;
    out.normal.set(nx, ny, nz).normalize();
    if (out.normal.y < 0) out.normal.scale(-1);
    if (ad <= hw) out.material = 'asphalt';
    else if (ad <= hw + CURB_WIDTH && (d > 0 ? this.curbL[i] : this.curbR[i])) out.material = 'curb';
    else if (ad <= edge) out.material = d > 0 ? this.runoffL[i] : this.runoffR[i];
    else out.material = 'grass';
  }

  /** Posición y rumbo del eje en un recorrido s (para parrilla, reaparición, cámaras). */
  pointAt(s: number, d = 0): { pos: V3; yaw: number; i: number } {
    let ss = s % this.length; if (ss < 0) ss += this.length;
    // Búsqueda binaria en s
    let lo = 0, hi = this.n - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.s[m] <= ss) lo = m; else hi = m - 1; }
    const i = lo, j = (i + 1) % this.n;
    const segLen = this.s[j] - this.s[i] > 0 ? this.s[j] - this.s[i] : this.length - this.s[i];
    const t = (ss - this.s[i]) / segLen;
    const x = this.px[i] + (this.px[j] - this.px[i]) * t + this.tz[i] * d;
    const z = this.pz[i] + (this.pz[j] - this.pz[i]) * t - this.tx[i] * d;
    const y = this.py[i] + (this.py[j] - this.py[i]) * t + d * Math.tan(this.bank[i]);
    return { pos: new V3(x, y, z), yaw: Math.atan2(this.tx[i], this.tz[i]), i };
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

  static readonly CURB_WIDTH = CURB_WIDTH;
  static readonly RUNOFF_WIDTH = RUNOFF_WIDTH;
}
