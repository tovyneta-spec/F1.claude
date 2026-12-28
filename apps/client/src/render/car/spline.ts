/**
 * Interpolación cúbica monótona (Fritsch-Carlson): pasa por los puntos de control
 * sin pasarse por encima ni por debajo entre ellos. Es lo que da superficies
 * suaves sin bultos en el loft de la carrocería.
 */
export class MonoSpline {
  private readonly x: number[];
  private readonly y: number[];
  private readonly m: number[];

  /** `xs` creciente o decreciente (se ordena). */
  constructor(xs: number[], ys: number[]) {
    const idx = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b]);
    this.x = idx.map((i) => xs[i]);
    this.y = idx.map((i) => ys[i]);
    const n = this.x.length;
    const d: number[] = [];
    for (let i = 0; i < n - 1; i++) d.push((this.y[i + 1] - this.y[i]) / (this.x[i + 1] - this.x[i]));
    const m = new Array(n).fill(0);
    if (n > 1) {
      m[0] = d[0];
      m[n - 1] = d[n - 2];
      for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
      for (let i = 0; i < n - 1; i++) {
        if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
        const a = m[i] / d[i], b = m[i + 1] / d[i];
        const s = a * a + b * b;
        if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
      }
    }
    this.m = m;
  }

  at(x: number): number {
    const xs = this.x, n = xs.length;
    if (n === 1) return this.y[0];
    if (x <= xs[0]) return this.y[0];
    if (x >= xs[n - 1]) return this.y[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const k = (lo + hi) >> 1; if (xs[k] <= x) lo = k; else hi = k; }
    const h = xs[hi] - xs[lo], t = (x - xs[lo]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * this.y[lo] + (t3 - 2 * t2 + t) * h * this.m[lo]
      + (-2 * t3 + 3 * t2) * this.y[hi] + (t3 - t2) * h * this.m[hi];
  }
}

/** Tabla de secciones: cada fila es [z, p1, p2, ...]; devuelve una función z → parámetros. */
export function sectionTable<K extends string>(keys: readonly K[], rows: number[][]): (z: number) => Record<K, number> {
  const zs = rows.map((r) => r[0]);
  const splines = keys.map((_, k) => new MonoSpline(zs, rows.map((r) => r[k + 1])));
  return (z: number) => {
    const out = {} as Record<K, number>;
    keys.forEach((key, k) => { out[key] = splines[k].at(z); });
    return out;
  };
}
