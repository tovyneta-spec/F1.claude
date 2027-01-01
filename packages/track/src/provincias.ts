import { periodicCubic } from './builder';
import { buildPathLayout, curvature, gauss, resample, type PathCorner, type PathLayoutSpec, type PathPlan, type PathZone } from './pathLayout';
import { PROVINCES, type ProvinceData } from './provincias.data';
import { PROVINCE_ZONES } from './provincias.zonas';
import { SIERRA, createSierra } from './circuit';
import type { Track } from './track';

/** Longitud de la vuelta en todas las provincias (m). */
const LENGTH = 5100;
/** La recta de meta que deja el generador: desde 310 m antes de la línea hasta 270 m después. */
const STRAIGHT_BEFORE = 310;
const STEP = 2;
const COLORS = ['#43a5b6', '#c27a49', '#56a889', '#d59a36', '#dd7157', '#438da5'];
/** Desnivel (m) de cada paisaje respecto a la cota media. Inventado: no es el relieve real. */
const RELIEF: Record<ProvinceData['land'], number> = { meseta: 5, costa: 8, isla: 12, 'montaña': 14 };

/** Circuito de quien aún no ha elegido. */
export const DEFAULT_TRACK = 'madrid';
/** Circuitos que existen. Sierra 125 ya no está en el selector, pero sigue en ?pista=sierra para las pruebas. */
export const TRACK_IDS = ['sierra', ...PROVINCES.map((p) => p.id)];
export const provinceOf = (id: string) => PROVINCES.find((p) => p.id === id);
export const trackName = (id: string) => provinceOf(id)?.name ?? 'Sierra 125';
export function createCircuit(id: string): Track { return id === 'sierra' ? createSierra() : createProvince(id); }
/** Tiempo ideal de cada atajo vigilado, calculado de antemano: al servidor le ahorra la trazada ideal (null en Sierra 125). */
export const zoneTimes = (id: string): number[] | null => PROVINCE_ZONES[id] ?? null;

/** Puntos guardados de una provincia, en metros del mapa (x a la derecha, y hacia abajo). */
function savedPoints(p: ProvinceData): [number, number][] {
  const d2 = p.d.split(' ').map(Number), pts: [number, number][] = [[0, 0]];
  for (let i = 0, x = 0, y = 0, u = 0, v = 0; i < d2.length; i += 2) { u += d2[i]; v += d2[i + 1]; x += u; y += v; pts.push([x * 0.02, y * 0.02]); }
  return pts;
}
/** Silueta del circuito como `d` de SVG, con la caja que ocupa. Empieza en la meta. */
export function trackOutline(id: string): { d: string; box: [number, number, number, number]; start: [number, number] } {
  const p = provinceOf(id);
  const pts = p ? savedPoints(p) : [], nums = p ? pts.flat() : SIERRA.d.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < nums.length; i += 2) { x0 = Math.min(x0, nums[i]); x1 = Math.max(x1, nums[i]); y0 = Math.min(y0, nums[i + 1]); y1 = Math.max(y1, nums[i + 1]); }
  return { d: p ? `M${pts.map((q) => q.map(Math.round).join(' ')).join('L')}Z` : SIERRA.d, box: [x0, y0, x1 - x0, y1 - y0], start: p ? [0, 0] : SIERRA.start! };
}
/** Número de curvas, sin construir la pista. */
export const cornerCount = (id: string): number => { const p = provinceOf(id); return p ? planProvince(p).corners.length : SIERRA.corners.length; };

/** Trazado guardado → polilínea en metros (mundo: derecha del mapa = −X, abajo = −Z) con sus curvas. */
function planProvince(p: ProvinceData): PathPlan {
  const pts = savedPoints(p).map(([x, y]) => [-x, -y]);
  // Curva suave por los puntos guardados (cada 10 m) y un alisado corto que quita los saltos de curvatura entre ellos
  const n0 = pts.length, sx = periodicCubic(pts.map((q, s) => ({ s, y: q[0] })), n0), sz = periodicCubic(pts.map((q, s) => ({ s, y: q[1] })), n0);
  const u = Array.from({ length: n0 * 5 }, (_, i) => i / 5), r = resample(gauss(u.map(sx), 2.5), gauss(u.map(sz), 2.5), STEP), f = LENGTH / r.total;
  const x = r.x.map((v) => v * f), z = r.z.map((v) => v * f), n = x.length, step = LENGTH / n, k = gauss(curvature(x, z, 3), 5);

  // Curvas: tramos del mismo signo con un vértice de menos de 160 m de radio
  const found: { a: number; b: number; ip: number; sign: number; radius: number }[] = [];
  for (let i = 0; i < n; i++) {
    const sign = Math.sign(k[i]), kp = Math.abs(k[i]);
    if (kp < 1 / 160) continue;
    let a = i, b = i, ip = i;
    while (b + 1 < n && sign * k[b + 1] > 1 / 500) { b++; if (Math.abs(k[b]) > Math.abs(k[ip])) ip = b; }
    while (a > 0 && sign * k[a - 1] > 1 / 500 && a - 1 > (found.at(-1)?.b ?? 0)) a--;
    const thr = Math.max(0.3 * Math.abs(k[ip]), 1 / 500), end = b;
    while (a < ip && Math.abs(k[a]) < thr) a++;
    while (b > ip && Math.abs(k[b]) < thr) b--;
    found.push({ a, b, ip, sign, radius: 1 / Math.abs(k[ip]) });
    i = end;
  }
  const corners = found.map((c, q) => ({ name: `T${q + 1}`, from: c.a * step, to: c.b * step, apex: c.ip * step, sign: c.sign, radius: c.radius }));
  return { x: Float64Array.from(x), z: Float64Array.from(z), k: Float64Array.from(k), step, total: LENGTH, joints: [0], corners, scale: f, toWorld: (a, b) => [-a, -b] };
}

/** Circuito con la silueta de una provincia: escapatorias, pianos, desnivel, sectores, DRS y boxes salen del propio trazado. */
export function createProvince(id: string): Track {
  const p = PROVINCES.find((q) => q.id === id);
  if (!p) throw new Error(`No hay circuito «${id}»`);
  const plan = planProvince(p), C = plan.corners, n = C.length, last = C[n - 1];
  const before = (i: number) => (i ? C[i].from - C[i - 1].to : C[0].from + LENGTH - last.to); // recta que llega a la curva
  const corners: PathCorner[] = C.map((c, i) => {
    const fast = before(i) > 130, tight = c.radius < 60;
    return {
      name: c.name, joint: 0,
      outside: fast ? { runoff: 'gravel', runoffWidth: 26 } : { runoff: 'asphalt', runoffWidth: tight ? 20 : 16 },
      inside: tight ? { curb: 'ancho' } : undefined,
      bankDeg: c.radius > 70 && c.to - c.from > 90 ? 3 : 0,
    };
  });
  const startS = -Math.min(STRAIGHT_BEFORE, LENGTH - last.to - 10), endS = Math.min(260, C[0].from);
  const zones: PathZone[] = [{ from: `meta@${startS + 20}`, to: `meta@${endS - 70}`, width: 15, left: { runoff: 'asphalt', runoffWidth: 2, barrier: 'hormigon' }, right: { runoffWidth: 12, barrier: 'hormigon' } }];

  // Desnivel: ondas suaves propias de cada provincia, con la recta de meta llana
  const seed = Number(p.ine) * 1.7, amp = RELIEF[p.land], elevation: PathLayoutSpec['elevation'] = [];
  for (let s = 0; s < LENGTH; s += 170) {
    const d = Math.min(s, LENGTH - s), flat = Math.min(1, Math.max(0, (d - 320) / 500)), t = (s / LENGTH) * 2 * Math.PI;
    elevation.push([s / LENGTH, 20 + amp * flat * flat * (3 - 2 * flat) * (0.6 * Math.sin(t + seed) + 0.3 * Math.sin(2 * t + seed * 2.3) + 0.1 * Math.sin(4 * t + seed * 3.1))]);
  }

  // DRS: la recta de meta y la siguiente recta más larga que tenga sitio
  const drsZones: [string, string][] = [[`meta@${startS + 60}`, `meta@${endS - 90}`]], drsDetection = [`meta@${startS - 60}`];
  const second = C.map((c, i) => ({ i, len: i ? before(i) : 0 })).sort((a, b) => b.len - a.len)[0];
  if (second.len > 260) { drsZones.push([`T${second.i}>@50`, `T${second.i + 1}<@-80`]); drsDetection.push(`T${second.i}<@-40`); }

  // Atajos vigilados: parejas de curvas enlazadas de sentido contrario
  const cutZones: { name: string; from: string; to: string }[] = [];
  for (let i = 1; i < n && cutZones.length < 4; i++) if (C[i].sign !== C[i - 1].sign && before(i) < 45 && Math.min(C[i].radius, C[i - 1].radius) < 55) { cutZones.push({ name: `Enlazada T${i}–T${i + 1}`, from: `T${i}<`, to: `T${i + 1}>` }); i++; }

  return buildPathLayout({
    d: '', length: LENGTH, minRadius: 20,
    defaults: { width: 13, runoff: 'grass', runoffWidth: 14, barrier: 'neumaticos' },
    corners, zones, elevation,
    themes: COLORS.map((color, i) => ({ name: `Tramo ${i + 1}`, from: i / 6, to: (i + 1) / 6, color })),
    meta: {
      name: p.name, sectors: [0, 1 / 3, 2 / 3], drsZones, drsDetection, cutZones,
      gridStart: 'meta@-15', pits: { from: 'meta@-260', to: 'meta@140', side: 1 },
    },
  }, plan);
}
