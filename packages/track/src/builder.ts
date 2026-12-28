import type { MaterialId } from '../../../config/car.config';
import { Track, type TrackMeta, type TrackSampleInput } from './track';

/** Tramo de trazado "a tortuga": recta o arco (positivo = izquierda). */
export type Segment =
  | { kind: 'straight'; length: number | 'solve'; label?: string }
  | { kind: 'arc'; radius: number; angleDeg: number; bankDeg?: number; runoffOutside?: MaterialId; runoffInside?: MaterialId; label?: string };

export interface LayoutSpec {
  segments: Segment[];
  halfWidth: number;
  /** Perfil de altura: pares [s/longitud (0..1), y] interpolados suavemente. */
  elevation: [number, number][];
  defaultRunoff: MaterialId;
  meta: Omit<TrackMeta, 'sectors' | 'drsZones' | 'drsDetection' | 'gridStart'> & {
    /** Fracciones de longitud. */
    sectors: number[];
    drsZones: [number, number][];
    drsDetection: number[];
    gridStart: number;
  };
}

const DS = 1;

function walk(segs: Segment[], lengths: number[]) {
  let x = 0, z = 0, h = 0;
  let k = 0;
  for (const sg of segs) {
    if (sg.kind === 'straight') {
      const L = sg.length === 'solve' ? lengths[k++] : sg.length;
      x += Math.sin(h) * L; z += Math.cos(h) * L;
    } else {
      const a = (sg.angleDeg * Math.PI) / 180, R = sg.radius, sgn = Math.sign(a);
      // Centro a la izquierda (sgn>0) o derecha del rumbo actual
      const cx = x + Math.cos(h) * R * sgn, cz = z - Math.sin(h) * R * sgn;
      const h2 = h + a;
      x = cx - Math.cos(h2) * R * sgn; z = cz + Math.sin(h2) * R * sgn;
      h = h2;
    }
  }
  return { x, z, h };
}

/**
 * Construye un circuito cerrado a partir de rectas y arcos. Dos rectas marcadas
 * como 'solve' se calculan para cerrar el trazado exactamente.
 */
export function buildLayout(spec: LayoutSpec): Track {
  const segs = spec.segments;
  const nSolve = segs.filter((s) => s.kind === 'straight' && s.length === 'solve').length;
  let lengths = [0, 0];
  if (nSolve === 2) {
    // Cierre lineal en las longitudes desconocidas: resolver 2x2.
    const e0 = walk(segs, [0, 0]);
    const e1 = walk(segs, [1, 0]);
    const e2 = walk(segs, [0, 1]);
    const a = e1.x - e0.x, b = e2.x - e0.x, c = e1.z - e0.z, d = e2.z - e0.z;
    const det = a * d - b * c;
    lengths = [(-e0.x * d + b * e0.z) / det, (-a * e0.z + c * e0.x) / det];
    if (lengths[0] < 0 || lengths[1] < 0) throw new Error(`Trazado imposible de cerrar: ${lengths}`);
  }
  const end = walk(segs, lengths);
  const residual = Math.hypot(end.x, end.z);
  if (residual > 0.01) throw new Error(`El trazado no cierra (residuo ${residual.toFixed(2)} m)`);

  // Muestreo cada DS metros con atributos por tramo
  const raw: (TrackSampleInput & { arc: boolean })[] = [];
  let x = 0, z = 0, h = 0, k = 0;
  const hw = spec.halfWidth;
  for (const sg of segs) {
    if (sg.kind === 'straight') {
      const L = sg.length === 'solve' ? lengths[k++] : sg.length;
      const n = Math.max(1, Math.round(L / DS));
      for (let i = 0; i < n; i++) {
        const t = (i / n) * L;
        raw.push({ x: x + Math.sin(h) * t, y: 0, z: z + Math.cos(h) * t, bank: 0, halfWidth: hw, curbLeft: false, curbRight: false, runoffLeft: spec.defaultRunoff, runoffRight: spec.defaultRunoff, arc: false });
      }
      x += Math.sin(h) * L; z += Math.cos(h) * L;
    } else {
      const a = (sg.angleDeg * Math.PI) / 180, R = sg.radius, sgn = Math.sign(a);
      const cx = x + Math.cos(h) * R * sgn, cz = z - Math.sin(h) * R * sgn;
      const L = Math.abs(a) * R;
      const n = Math.max(2, Math.round(L / DS));
      // Peralte hacia el interior: el exterior queda más alto.
      const bank = -((sg.bankDeg ?? 0) * Math.PI) / 180 * sgn;
      const out = sg.runoffOutside ?? spec.defaultRunoff, inn = sg.runoffInside ?? spec.defaultRunoff;
      for (let i = 0; i < n; i++) {
        const hh = h + (a * i) / n;
        raw.push({
          x: cx - Math.cos(hh) * R * sgn, y: 0, z: cz + Math.sin(hh) * R * sgn,
          bank, halfWidth: hw, curbLeft: true, curbRight: true,
          runoffLeft: sgn > 0 ? inn : out, runoffRight: sgn > 0 ? out : inn, arc: true,
        });
      }
      h += a;
      x = cx - Math.cos(h) * R * sgn; z = cz + Math.sin(h) * R * sgn;
    }
  }
  const n = raw.length;
  // Cálculo de s provisional para el perfil de altura
  const sArr = new Float64Array(n);
  for (let i = 1; i < n; i++) sArr[i] = sArr[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].z - raw[i - 1].z);
  const total = sArr[n - 1] + Math.hypot(raw[0].x - raw[n - 1].x, raw[0].z - raw[n - 1].z);
  const el = spec.elevation;
  for (let i = 0; i < n; i++) {
    const u = sArr[i] / total;
    let j = 0;
    while (j < el.length - 2 && u > el[j + 1][0]) j++;
    const [u0, y0] = el[j], [u1, y1] = el[j + 1];
    const t = Math.min(1, Math.max(0, (u - u0) / (u1 - u0)));
    raw[i].y = y0 + (y1 - y0) * (t * t * (3 - 2 * t));
  }
  // Transiciones suaves de peralte y extensión de pianos a la entrada/salida
  const bankS = raw.map((r) => r.bank);
  for (let pass = 0; pass < 40; pass++) {
    const tmp = bankS.slice();
    for (let i = 0; i < n; i++) tmp[i] = (bankS[(i - 1 + n) % n] + bankS[i] + bankS[(i + 1) % n]) / 3;
    for (let i = 0; i < n; i++) bankS[i] = tmp[i];
  }
  const curb = raw.map((r) => r.arc);
  const ext = 20;
  const curbExt = curb.slice();
  for (let i = 0; i < n; i++) if (curb[i]) for (let k2 = -ext; k2 <= ext; k2++) curbExt[(i + k2 + n) % n] = true;
  const samples: TrackSampleInput[] = raw.map((r, i) => ({ ...r, bank: bankS[i], curbLeft: curbExt[i], curbRight: curbExt[i] }));
  const m = spec.meta;
  return new Track(samples, {
    name: m.name,
    sectors: m.sectors.map((f) => f * total),
    drsZones: m.drsZones.map(([a, b]) => [a * total, b * total] as [number, number]),
    drsDetection: m.drsDetection.map((f) => f * total),
    gridStart: m.gridStart * total,
  });
}
