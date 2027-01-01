import * as THREE from 'three';
import { PROVINCES, type Track } from '@v10/track';
import { clearance, inPitArea } from './track/common';

/** Paisajes de las provincias; «sierra» es el del circuito original y el óvalo de pruebas. */
export type Land = 'sierra' | 'costa' | 'montaña' | 'meseta' | 'isla';

export interface Landscape {
  land: Land;
  /** Color del horizonte y de la calima, y cuánto se abren las nubes (0: como en Sierra). */
  haze: [number, number, number];
  clear: number;
  /** Tinte del césped junto a la pista y del campo. */
  grass: [number, number, number];
  field: [number, number, number];
  /** Altura (m) desde la que la ladera se cubre de bosque (se oscurece). */
  forest: number;
  /** Parcelas de cultivo (0..1). */
  crops: number;
  /** Dos especies de árbol (ver `treeGeometry`), proporción de la primera, cantidad, y si van en bosquetes. */
  trees: [number, number];
  mix: number;
  amount: number;
  clumps: number;
  /** Cuánto suben las laderas y el horizonte respecto a Sierra; nieve a partir de esta altura. */
  slopes: number;
  peaks: number;
  snow: number;
  wood: number;
  dry: number;
  rock: number;
}

const LANDS: Record<Land, Landscape> = {
  sierra: { land: 'sierra', haze: [0.62, 0.68, 0.74], clear: 0, grass: [1, 1, 1], field: [1, 1, 1], forest: 1e9, crops: 0, trees: [0, 1], mix: 0.6, amount: 6500, clumps: 0.15, slopes: 1, peaks: 1, snow: 1e9, wood: 0x2f4128, dry: 0x7d7a50, rock: 0x83796c },
  costa: { land: 'costa', haze: [0.61, 0.71, 0.78], clear: 0.02, grass: [0.98, 1.06, 0.94], field: [1.04, 1.02, 0.86], forest: 1e9, crops: 0, trees: [3, 1], mix: 0.7, amount: 3600, clumps: 0.2, slopes: 0.7, peaks: 0.75, snow: 1e9, wood: 0x35492b, dry: 0x85835a, rock: 0x94897a },
  'montaña': { land: 'montaña', haze: [0.6, 0.68, 0.78], clear: -0.02, grass: [0.82, 1.1, 0.8], field: [0.8, 1.06, 0.76], forest: 42, crops: 0, trees: [0, 1], mix: 0.85, amount: 6500, clumps: -0.05, slopes: 2.1, peaks: 2.3, snow: 430, wood: 0x22361f, dry: 0x5d6a45, rock: 0x77756f },
  meseta: { land: 'meseta', haze: [0.72, 0.7, 0.66], clear: 0.07, grass: [1.5, 1.14, 1.0], field: [2.15, 1.4, 1.4], forest: 1e9, crops: 1, trees: [1, 4], mix: 0.78, amount: 1500, clumps: -0.9, slopes: 0.35, peaks: 0.42, snow: 1e9, wood: 0x6c6a42, dry: 0xa8935c, rock: 0xa08463 },
  isla: { land: 'isla', haze: [0.6, 0.72, 0.82], clear: 0.04, grass: [1.22, 1.04, 0.85], field: [1.7, 1.04, 0.95], forest: 1e9, crops: 0, trees: [2, 3], mix: 0.75, amount: 2200, clumps: -0.3, slopes: 0.8, peaks: 1, snow: 1e9, wood: 0x4a4a30, dry: 0x7e6345, rock: 0x6d5648 },
};

/** Rumbo (grados desde el norte) hacia el que queda el mar en cada provincia. En las islas, el de su montaña: el resto es mar. */
const SEA: Record<string, number> = {
  'A Coruña': 315, Alicante: 120, 'Almería': 160, Asturias: 0, Barcelona: 135, Bizkaia: 0, Cantabria: 0, 'Castellón': 110, Ceuta: 20, 'Cádiz': 230, Gipuzkoa: 350,
  Girona: 90, Granada: 180, Huelva: 200, Lugo: 0, 'Málaga': 170, Melilla: 90, Murcia: 130, Pontevedra: 270, Tarragona: 140, Valencia: 90,
  Mallorca: 320, Tenerife: 200, Fuerteventura: 190,
};

export interface Setting extends Landscape {
  /** Nivel del mar, o nulo si no hay. */
  sea: number | null;
  /** Hacia el mar (o hacia la montaña, en las islas). En el mundo, el norte es +z y el este −x. */
  dir: [number, number];
  cx: number; cz: number;
  /** Media diagonal del circuito. */
  reach: number;
}

const cache = new WeakMap<Track, Setting>();
export function landscapeOf(track: Track): Setting {
  const hit = cache.get(track);
  if (hit) return hit;
  const p = PROVINCES.find((q) => q.name === track.meta.name);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, low = Infinity;
  for (let i = 0; i < track.n; i++) { x0 = Math.min(x0, track.px[i]); x1 = Math.max(x1, track.px[i]); z0 = Math.min(z0, track.pz[i]); z1 = Math.max(z1, track.pz[i]); low = Math.min(low, track.py[i]); }
  const b = p && SEA[p.name], a = ((b ?? 0) * Math.PI) / 180;
  const s: Setting = { ...LANDS[p?.land ?? 'sierra'], sea: b === undefined ? null : low - 9, dir: [-Math.sin(a), Math.cos(a)], cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, reach: Math.hypot(x1 - x0, z1 - z0) / 2 };
  cache.set(track, s);
  return s;
}

const ramp = THREE.MathUtils.smoothstep;
/** Cuánto manda el mar en (x, z): 0 tierra, 1 mar. */
export function seaAt(s: Setting, x: number, z: number): number {
  if (s.sea === null) return 0;
  const vx = (x - s.cx) / s.reach, vz = (z - s.cz) / s.reach, u = vx * s.dir[0] + vz * s.dir[1], r = Math.hypot(vx, vz) || 1;
  return s.land === 'isla' ? 1 - ramp(u / r, 0.55, 0.85) : ramp(u / Math.max(1, r), 0.08, 0.42);
}

/** Altura del terreno fuera de la pista, a partir de la de la superficie (`base`): laderas, ondas y costa. */
export function terrainHeight(track: Track, q: { s: number; d: number; dist: number }, x: number, z: number, base: number): number {
  const l = landscapeOf(track), far = Math.max(0, q.dist - 120);
  const y = base + far * far * 0.00012 * l.slopes + Math.sin(x * 0.011) * Math.cos(z * 0.009) * Math.min(1, far / 200) * 6;
  // El mar solo por fuera del circuito, y lejos de gradas y boxes
  if (l.sea === null || q.d < 0 || q.dist < 70) return y;
  const from = inPitArea(track, q.s, 1, 60) ? 130 : 70;
  return y + (l.sea - 12 - y) * seaAt(l, x, z) * ramp(q.dist, from, from + 130);
}

/** Jardines en las curvas, banderines en la recta y dos pantallas: lo que el plano daba hecho en Sierra, aquí sale solo. */
export function decorate(track: Track, nearStand: (t: Track, s: number, side: number) => boolean) {
  const out: NonNullable<Track['meta']['decor']> = [], C = (track.meta.corners ?? []).map((c) => { const k = track.curvature[track.indexAt(c.apex)]; return { ...c, sign: Math.sign(k) || 1, radius: 1 / Math.max(1e-4, Math.abs(k)) }; }), L = track.length, colors = (track.meta.themes ?? []).map((t) => t.color);
  const put = (kind: string, s: number, side: number, gap: number, color?: string) => {
    const at = ((s % L) + L) % L, i = track.indexAt(at), d = side * ((side > 0 ? track.barrierL[i] : track.barrierR[i]) + gap), p = track.pointAt(at, d).pos;
    if (inPitArea(track, at, side) || nearStand(track, at, side) || clearance(track, p.x, p.z) < gap - 1.5) return false;
    out.push({ kind, x: p.x, z: p.z, s: at, d, color });
    return true;
  };
  // Por fuera de la curva es donde se mira al llegar
  C.forEach((c, k) => { const o = -c.sign; if (!put('jardin', c.apex, o, 7)) put('jardin', c.to + 15, -o, 7); if (k % 2) for (const q of [-14, 0, 14]) put('banderin', c.from + q, o, 5, colors[k % colors.length]); });
  for (let k = 0; k < 12; k++) put('banderin', L - 280 + k * 42, k % 2 ? 1 : -1, 5, colors[k % colors.length]);
  let screens = 0;
  for (const c of [...C].sort((a, b) => a.radius - b.radius)) if (screens < 2 && put('pantalla-led', c.to + 30, -c.sign, 14)) screens++;
  track.meta.decor = out;
}
