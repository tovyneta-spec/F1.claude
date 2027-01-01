/**
 * Convierte el borde de cada provincia (bordes.json, IGN) en un trazado cerrado de 5,1 km que se pueda correr:
 * suaviza lo justo, endereza el lado más recto para la salida y los boxes, y comprueba radios y separación.
 * Uso: npx tsx tools/provincias/generar.ts  → packages/track/src/provincias.data.ts
 */
import fs from 'node:fs';
import path from 'node:path';

type P = [number, number];
const N = 1020, LEN = 5100, DS = LEN / N; // un punto cada 5 m
/** Recta de meta: 325 m antes de la línea y 270 después. */
const BEFORE = 65, AFTER = 54, W = BEFORE + AFTER, BLEND = 24;
const R_MIN = 22, GAP = 64, MAX_CORNERS = 22;
const dir = import.meta.dirname;
const src = JSON.parse(fs.readFileSync(path.join(dir, 'bordes.json'), 'utf8')) as Record<string, { rotulo: string; parte: number; borde: P[] }>;

/** Nombre corto y paisaje (marca la altimetría; en la fase 18, también la decoración). */
const INFO: Record<string, [string, 'costa' | 'montaña' | 'meseta' | 'isla']> = {
  '01': ['Álava', 'montaña'], '02': ['Albacete', 'meseta'], '03': ['Alicante', 'costa'], '04': ['Almería', 'costa'], '05': ['Ávila', 'montaña'], '06': ['Badajoz', 'meseta'],
  '07': ['Mallorca', 'isla'], '08': ['Barcelona', 'costa'], '09': ['Burgos', 'meseta'], '10': ['Cáceres', 'meseta'], '11': ['Cádiz', 'costa'], '12': ['Castellón', 'costa'],
  '13': ['Ciudad Real', 'meseta'], '14': ['Córdoba', 'meseta'], '15': ['A Coruña', 'costa'], '16': ['Cuenca', 'meseta'], '17': ['Girona', 'costa'], '18': ['Granada', 'montaña'],
  '19': ['Guadalajara', 'meseta'], '20': ['Gipuzkoa', 'montaña'], '21': ['Huelva', 'costa'], '22': ['Huesca', 'montaña'], '23': ['Jaén', 'montaña'], '24': ['León', 'montaña'],
  '25': ['Lleida', 'montaña'], '26': ['La Rioja', 'montaña'], '27': ['Lugo', 'costa'], '28': ['Madrid', 'meseta'], '29': ['Málaga', 'costa'], '30': ['Murcia', 'costa'],
  '31': ['Navarra', 'montaña'], '32': ['Ourense', 'montaña'], '33': ['Asturias', 'montaña'], '34': ['Palencia', 'meseta'], '35': ['Fuerteventura', 'isla'], '36': ['Pontevedra', 'costa'],
  '37': ['Salamanca', 'meseta'], '38': ['Tenerife', 'isla'], '39': ['Cantabria', 'costa'], '40': ['Segovia', 'montaña'], '41': ['Sevilla', 'meseta'], '42': ['Soria', 'montaña'],
  '43': ['Tarragona', 'costa'], '44': ['Teruel', 'montaña'], '45': ['Toledo', 'meseta'], '46': ['Valencia', 'costa'], '47': ['Valladolid', 'meseta'], '48': ['Bizkaia', 'costa'],
  '49': ['Zamora', 'meseta'], '50': ['Zaragoza', 'meseta'], '51': ['Ceuta', 'costa'], '52': ['Melilla', 'costa'],
};
/** Nombre de la provincia cuando el circuito es solo su isla mayor. */
const PROVINCE: Record<string, string> = { '07': 'Illes Balears', '35': 'Las Palmas', '38': 'Santa Cruz de Tenerife' };

const M = (i: number, n = N) => ((i % n) + n) % n;
const area = (p: P[]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
const length = (p: P[]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + Math.hypot(b[0] - a[0], b[1] - a[1]); }, 0);
function resample(p: P[], n: number): P[] {
  const L = length(p), out: P[] = [];
  let i = 0, acc = 0;
  for (let k = 0; k < n; k++) {
    const d = (k * L) / n;
    for (;;) {
      const a = p[i % p.length], b = p[(i + 1) % p.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (acc + l >= d) { const u = l ? (d - acc) / l : 0; out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]); break; }
      acc += l; i++;
    }
  }
  return out;
}
/** Curvatura con signo en 1/m de circuito (el plano se escala a 5,1 km). */
function curvature(p: P[]): number[] {
  const f = LEN / length(p);
  const raw = p.map((b, i) => {
    const a = p[M(i - 2)], c = p[M(i + 2)], x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = c[0] - b[0], y2 = c[1] - b[1];
    return Math.atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2) / (((Math.hypot(x1, y1) + Math.hypot(x2, y2)) / 2) * f);
  });
  return raw.map((v, i) => (raw[M(i - 1)] + 2 * v + raw[M(i + 1)]) / 4);
}
function corners(k: number[]): number {
  let c = 0, sign = 0;
  for (let i = 0; i < N; i++) { const s = Math.sign(k[i]); if (Math.abs(k[i]) > 1 / 120 && s !== sign) { c++; sign = s; } else if (Math.abs(k[i]) < 1 / 250) sign = 0; }
  return c;
}
/** Menor distancia (m) entre dos tramos que no son vecinos. */
function gap(p: P[]): number {
  const f = LEN / length(p);
  let m = Infinity;
  for (let i = 0; i < N; i += 2) for (let j = i + 32; j < N && N - j + i >= 32; j += 2) m = Math.min(m, (p[i][0] - p[j][0]) ** 2 + (p[i][1] - p[j][1]) ** 2);
  return Math.sqrt(m) * f;
}
/** Puntos que estorban: más cerrados que el radio mínimo o demasiado cerca de otro tramo (1 en el centro, 0 a 30 o 100 m). */
function offenders(p: P[], k: number[], reach = 6): Float64Array {
  const w = new Float64Array(N), f = LEN / length(p), mark = (i: number, r: number) => { for (let q = -r; q <= r; q++) w[M(i + q)] = Math.max(w[M(i + q)], 1 - Math.abs(q) / (r + 1)); };
  for (let i = 0; i < N; i++) if (Math.abs(k[i]) * R_MIN > 0.97) mark(i, reach);
  for (let i = 0; i < N; i += 2) for (let j = i + 32; j < N && N - j + i >= 32; j += 2) if (Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]) * f < GAP) { mark(i, 20); mark(j, 20); }
  return w;
}
const inside = (p: P[], x: number, y: number) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const a = p[i], b = p[j]; if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
/** Parecido con la provincia: superficie común entre superficie total. */
function likeness(a: P[], b: P[]): number {
  const all = [...a, ...b], x0 = Math.min(...all.map((q) => q[0])), x1 = Math.max(...all.map((q) => q[0])), y0 = Math.min(...all.map((q) => q[1])), y1 = Math.max(...all.map((q) => q[1]));
  let both = 0, any = 0;
  for (let i = 0; i < 110; i++) for (let j = 0; j < 110; j++) { const x = x0 + ((x1 - x0) * (i + 0.5)) / 110, y = y0 + ((y1 - y0) * (j + 0.5)) / 110, p = inside(a, x, y), q = inside(b, x, y); both += +(p && q); any += +(p || q); }
  return both / any;
}
/** Suavizado; `w` 0 deja el punto quieto. */
const relax = (p: P[], w?: (i: number) => number): P[] => p.map((a, i) => { const b = p[M(i - 1)], c = p[M(i + 1)], k = 0.5 * (w ? w(i) : 1); return [a[0] + k * ((b[0] + c[0]) / 2 - a[0]), a[1] + k * ((b[1] + c[1]) / 2 - a[1])]; });

/** Endereza W puntos desde `i0` sobre su recta de mejor ajuste y funde los extremos. */
function straighten(p: P[], i0: number): { p: P[]; cost: number } {
  const win = Array.from({ length: W }, (_, k) => p[M(i0 + k)]), cx = win.reduce((s, q) => s + q[0], 0) / W, cy = win.reduce((s, q) => s + q[1], 0) / W;
  let xx = 0, xy = 0, yy = 0;
  for (const q of win) { xx += (q[0] - cx) ** 2; xy += (q[0] - cx) * (q[1] - cy); yy += (q[1] - cy) ** 2; }
  const th = 0.5 * Math.atan2(2 * xy, xx - yy);
  let ux = Math.cos(th), uy = Math.sin(th);
  const e = win[W - 1], s = win[0];
  if (ux * (e[0] - s[0]) + uy * (e[1] - s[1]) < 0) { ux = -ux; uy = -uy; }
  const f = LEN / length(p), a0 = (s[0] - cx) * ux + (s[1] - cy) * uy, a1 = (e[0] - cx) * ux + (e[1] - cy) * uy, out = p.slice();
  // Un borde con ondas es más corto en línea recta: se estira por los dos lados hasta la longitud pedida
  const short = Math.max(0, (W * DS) / f - (a1 - a0)) / 2, t0 = a0 - short, t1 = a1 + short;
  let cost = 0;
  for (const q of win) cost += (((q[0] - cx) * uy - (q[1] - cy) * ux) * f) ** 2;
  for (let k = -BLEND; k < W + BLEND; k++) {
    const i = M(i0 + k), o = k < 0 ? -k / BLEND : k >= W ? (k - W + 1) / BLEND : 0, u = 1 - o * o * (3 - 2 * o), q = p[i];
    const t = k < 0 || k >= W ? (q[0] - cx) * ux + (q[1] - cy) * uy + (k < 0 ? -short : short) : t0 + ((t1 - t0) * k) / (W - 1);
    out[i] = [q[0] + (cx + ux * t - q[0]) * u, q[1] + (cy + uy * t - q[1]) * u];
  }
  return { p: out, cost: Math.sqrt(cost / W) + short * f };
}
/** Sitio para los boxes: por fuera (izquierda) de la recta no puede pasar otro tramo a menos de 110 m. */
function roomy(p: P[], i0: number): boolean {
  const f = LEN / length(p), a = p[M(i0)], b = p[M(i0 + W - 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
  for (let k = W + 20; k < N - 20; k++) { const q = p[M(i0 + k)], t = ((q[0] - a[0]) * ux + (q[1] - a[1]) * uy) * f, d = ((q[0] - a[0]) * uy - (q[1] - a[1]) * ux) * f; if (t > 20 && t < l * f - 60 && d > -20 && d < 110) return false; }
  return true;
}
/** Deja fija la recta y suaviza el resto hasta que se pueda correr. */
function finish(p: P[], i0: number): P[] | null {
  // Cada vez alcanza más lejos: un vértice pegado a la recta fija necesita mover también lo que tiene al lado
  for (let it = 0; ; it++) {
    const k = curvature(p), many = corners(k) > MAX_CORNERS;
    if (!many && Math.max(...k.map(Math.abs)) * R_MIN <= 1 && gap(p) >= GAP) break;
    if (it === 160) return null;
    const bad = many ? null : offenders(p, k, 6 + Math.floor(it / 8)), w = (i: number) => (M(i - i0) < W ? 0 : bad ? bad[i] : 1);
    for (let q = 0; q < 20; q++) p = relax(p, w);
  }
  // Empieza en la meta
  const at = M(i0 + BEFORE);
  return resample(p.map((_, i) => p[M(at + i)]), N);
}

const UNIT = 0.02, KEEP = N / 2;
const out: string[] = [], report: Record<string, unknown>[] = [], shapes: Record<string, { raw: P[]; p: P[] }> = {};
for (const [id, info] of Object.entries(INFO)) {
  const s = src[id], lat = (s.borde.reduce((a, q) => a + q[1], 0) / s.borde.length) * (Math.PI / 180);
  let raw: P[] = s.borde.map((q) => [q[0] * Math.cos(lat) * 111.32, -q[1] * 110.57]);
  if (area(raw) < 0) raw = raw.reverse(); // horario visto en el mapa (y hacia abajo)
  let p = resample(raw, N);
  for (let it = 0; it < 400; it++) {
    const k = curvature(p);
    if (Math.max(...k.map(Math.abs)) * R_MIN <= 1.25 && corners(k) <= MAX_CORNERS + 4 && gap(p) >= GAP) break;
    const bad = corners(k) > MAX_CORNERS + 4 ? null : offenders(p, k, 6 + Math.floor(it / 20));
    for (let q = 0; q < 8; q++) p = relax(p, bad ? (i) => bad[i] : undefined);
    p = resample(p, N);
  }
  // Los mejores sitios para la recta, del menos al más torcido; se queda el que más se parece
  const cands = Array.from({ length: N / 6 }, (_, q) => q * 6).filter((i) => roomy(p, i)).map((i) => ({ i, c: straighten(p, i).cost })).sort((a, b) => a.c - b.c);
  const tried: number[] = [], failed: number[] = [];
  let best: P[] | null = null, score = -1;
  for (const c of cands) {
    if (tried.length >= 3 || failed.length > 12) break;
    if ([...tried, ...failed].some((t) => Math.min(M(t - c.i), M(c.i - t)) < (failed.length > 4 ? 12 : 30))) continue;
    const q = finish(straighten(p, c.i).p, c.i);
    if (!q) { failed.push(c.i); continue; }
    tried.push(c.i);
    const l = likeness(raw, q);
    if (l > score) { score = l; best = q; }
  }
  if (!best) { console.log(`${info[0]}: sin trazado posible`); process.exitCode = 1; continue; }
  if (failed.length) console.log(info[0], 'descarta', failed.length, 'sitios para la recta');
  const f = LEN / length(best), k = curvature(best);
  shapes[info[0]] = { raw, p: best };
  // Uno de cada dos puntos (10 m), en pasos de 2 cm, como diferencias segundas: números pequeños que comprimen bien
  const ints = Array.from({ length: KEEP }, (_, i) => best![i * 2].map((v, c) => Math.round(((v - best![0][c]) * f) / UNIT)) as P);
  const d2: number[] = [];
  for (let i = 1; i < KEEP; i++) for (const c of [0, 1]) d2.push(ints[i][c] - 2 * ints[i - 1][c] + (i > 1 ? ints[i - 2][c] : 0));
  const slug = info[0].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ /g, '-');
  out.push(`  { id: '${slug}', ine: '${id}', name: '${info[0]}', province: '${PROVINCE[id] ?? info[0]}', land: '${info[1]}', d: '${d2.join(' ')}' },`);
  report.push({ provincia: info[0], parecido: Math.round(score * 100), curvas: corners(k), radio: Math.round(1 / Math.max(...k.map(Math.abs))), hueco: Math.round(gap(best)) });
}
fs.writeFileSync(path.join(dir, '../../packages/track/src/provincias.data.ts'), `/**
 * Generado por tools/provincias/generar.ts: no editar a mano.
 * Bordes: CartoBase ANE 1:3.000.000, © Instituto Geográfico Nacional (CC BY 4.0), adaptados.
 * \`d\`: un punto cada 10 m desde la meta (x a la derecha, y hacia abajo en el mapa), en pasos de 2 cm y diferencias segundas.
 */
export interface ProvinceData { id: string; ine: string; name: string; province: string; land: 'costa' | 'montaña' | 'meseta' | 'isla'; d: string }

export const PROVINCES: ProvinceData[] = [
${out.sort((a, b) => a.localeCompare(b, 'es')).join('\n')}
];
`);
console.table(report);
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(shapes));
