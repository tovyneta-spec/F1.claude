/** Mapa de España para elegir provincia: bordes.json → apps/client/src/ui/spainMap.data.ts (trazos SVG simplificados). */
import fs from 'node:fs';
import path from 'node:path';
import { PROVINCES } from '@v10/track';

type P = [number, number];
const src = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'bordes.json'), 'utf8')) as Record<string, { borde: P[]; islas: P[][] }>;
const K = 88; // unidades del dibujo por grado de latitud
/** Península y Baleares a su sitio; Canarias, en un recuadro abajo a la izquierda. */
const at = (ine: string) => (ine === '35' || ine === '38')
  ? ([lo, la]: P): P => [16 + (lo + 18.25) * Math.cos(0.494) * K * 0.72, 772 + (29.5 - la) * K * 0.72]
  : ([lo, la]: P): P => [(lo + 9.4) * Math.cos(0.698) * K, (43.85 - la) * K];
/** Douglas-Peucker sobre un trazo abierto. */
function simplify(p: P[], tol: number): P[] {
  const [a, b] = [p[0], p[p.length - 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9;
  let m = 0, k = 0;
  for (let i = 1; i < p.length - 1; i++) { const d = L < 1e-6 ? Math.hypot(p[i][0] - a[0], p[i][1] - a[1]) : Math.abs((p[i][0] - a[0]) * (b[1] - a[1]) - (p[i][1] - a[1]) * (b[0] - a[0])) / L; if (d > m) { m = d; k = i; } }
  return m > tol ? [...simplify(p.slice(0, k + 1), tol).slice(0, -1), ...simplify(p.slice(k), tol)] : [a, b];
}
const ring = (r: P[], f: (q: P) => P) => { const p = r.map(f), h = p.length >> 1, s = [...simplify(p.slice(0, h + 1), 0.6).slice(0, -1), ...simplify([...p.slice(h), p[0]], 0.6).slice(0, -1)]; return `M${s.map((q) => q.map((v) => v.toFixed(1)).join(' ')).join('L')}Z`; };
const rows = PROVINCES.map((p) => { const s = src[p.ine], f = at(p.ine); return `  '${p.id}': '${[s.borde, ...s.islas].map((r) => ring(r, f)).join('')}',`; });
fs.writeFileSync(path.join(import.meta.dirname, '../../apps/client/src/ui/spainMap.data.ts'), `/** Generado por tools/provincias/mapa.ts: no editar a mano. Bordes: © Instituto Geográfico Nacional (CC BY 4.0), simplificados. */
export const MAP_BOX = '0 0 930 920';
export const MAP: Record<string, string> = {
${rows.join('\n')}
};
`);
