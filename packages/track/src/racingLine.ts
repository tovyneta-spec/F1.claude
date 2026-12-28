import type { Track } from './track';

/**
 * Trazada ideal de mínima curvatura. Para cada muestra de la pista se busca el
 * desplazamiento lateral α (dentro de la pista, con margen para el coche) que
 * minimiza Σ|p(i-1) − 2·p(i) + p(i+1)|², es decir, la curvatura al cuadrado.
 * Se resuelve por descenso de gradiente proyectado, de lo grueso a lo fino
 * (puntos cada 16, 8, 4 y 2 m) para que converjan también las curvas largas.
 */
export interface RacingLineData {
  /** Desplazamiento lateral por muestra de pista (m, + izquierda). */
  offset: Float64Array;
  /** Curvatura con signo de la trazada, por muestra. */
  curvature: Float64Array;
  /** Longitud del tramo de trazada de la muestra i a la i+1. */
  ds: Float64Array;
  length: number;
}

/** Distancia que se deja entre el centro del coche y la línea blanca (m). */
export const LINE_MARGIN = 1.15;
/** Curvatura (1/m) a partir de la cual pesa más aplanar el pico que acortar la trazada. */
const K_REF = 0.02;

export function computeRacingLine(track: Track, margin = LINE_MARGIN): RacingLineData {
  const N = track.n;
  let alpha: Float64Array | null = null;
  let prevStep = 0;
  for (const step of [16, 8, 4, 2]) {
    const m = Math.floor(N / step);
    const idx = new Int32Array(m);
    for (let k = 0; k < m; k++) idx[k] = Math.round((k * N) / m) % N;
    const cx = new Float64Array(m), cz = new Float64Array(m), nx = new Float64Array(m), nz = new Float64Array(m);
    const lo = new Float64Array(m), hi = new Float64Array(m);
    for (let k = 0; k < m; k++) {
      const i = idx[k];
      cx[k] = track.px[i]; cz[k] = track.pz[i];
      nx[k] = track.tz[i]; nz[k] = -track.tx[i]; // izquierda
      hi[k] = Math.max(0, track.wL[i] - margin);
      lo[k] = -Math.max(0, track.wR[i] - margin);
    }
    const a = new Float64Array(m);
    if (alpha && prevStep) {
      // Partir de la solución del nivel anterior (interpolada)
      for (let k = 0; k < m; k++) {
        const pos = (idx[k] / prevStep);
        const k0 = Math.floor(pos) % alpha.length, k1 = (k0 + 1) % alpha.length, t = pos - Math.floor(pos);
        a[k] = Math.min(hi[k], Math.max(lo[k], alpha[k0] * (1 - t) + alpha[k1] * t));
      }
    }
    const px = new Float64Array(m), pz = new Float64Array(m), dx = new Float64Array(m), dz = new Float64Array(m);
    // Peso de cada término: |Δ²p|² ≈ κ²·l⁴, así que sin peso la curvatura "sale más
    // barata" donde los puntos se juntan (el interior de las horquillas). Con
    // w = (h/l)³ la energía es Σ κ²·l, la curvatura al cuadrado por metro.
    const w = new Float64Array(m).fill(1);
    const h = (track.length / m);
    let wMax = 1;
    const iters = step === 16 ? 6000 : step === 8 ? 5000 : step === 4 ? 4000 : 3000;
    for (let it = 0; it < iters; it++) {
      for (let k = 0; k < m; k++) { px[k] = cx[k] + nx[k] * a[k]; pz[k] = cz[k] + nz[k] * a[k]; }
      if (it % 100 === 0) {
        wMax = 0;
        for (let k = 0; k < m; k++) {
          const p = (k - 1 + m) % m, q = (k + 1) % m;
          const l = (Math.hypot(px[q] - px[k], pz[q] - pz[k]) + Math.hypot(px[k] - px[p], pz[k] - pz[p])) / 2;
          // Además se penalizan más las curvaturas altas (≈ κ⁴): aplana los picos, que son
          // los que limitan la velocidad en el perfil.
          const kap = Math.hypot(px[p] - 2 * px[k] + px[q], pz[p] - 2 * pz[k] + pz[q]) / (l * l);
          w[k] = Math.min(16, Math.max(0.25, (h / l) ** 3 * (1 + (kap / K_REF) ** 2)));
          wMax = Math.max(wMax, w[k]);
        }
      }
      // Paso estable para el operador biarmónico (autovalor máximo 16·wMax).
      const lr = 0.055 / wMax;
      for (let k = 0; k < m; k++) {
        const p = (k - 1 + m) % m, q = (k + 1) % m;
        dx[k] = (px[p] - 2 * px[k] + px[q]) * w[k];
        dz[k] = (pz[p] - 2 * pz[k] + pz[q]) * w[k];
      }
      for (let k = 0; k < m; k++) {
        const p = (k - 1 + m) % m, q = (k + 1) % m;
        const gx = dx[p] - 2 * dx[k] + dx[q], gz = dz[p] - 2 * dz[k] + dz[q];
        const g = gx * nx[k] + gz * nz[k];
        a[k] = Math.min(hi[k], Math.max(lo[k], a[k] - lr * g));
      }
    }
    alpha = a; prevStep = N / m;
  }
  // A cada muestra de 1 m (interpolación y un suavizado ligero)
  const off = new Float64Array(N);
  const A = alpha!, M = A.length;
  for (let i = 0; i < N; i++) {
    const pos = i / prevStep;
    const k0 = Math.floor(pos) % M, k1 = (k0 + 1) % M, t = pos - Math.floor(pos);
    off[i] = A[k0] * (1 - t) + A[k1] * t;
  }
  for (let i = 0; i < N; i++) off[i] = Math.min(track.wL[i] - margin, Math.max(-(track.wR[i] - margin), off[i]));
  return lineGeometry(track, off);
}

/** Curvatura y longitudes de una trazada dada por desplazamientos laterales. */
export function lineGeometry(track: Track, off: Float64Array): RacingLineData {
  const N = track.n;
  const x = new Float64Array(N), z = new Float64Array(N);
  for (let i = 0; i < N; i++) { x[i] = track.px[i] + track.tz[i] * off[i]; z[i] = track.pz[i] - track.tx[i] * off[i]; }
  const ds = new Float64Array(N), hd = new Float64Array(N);
  let L = 0;
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    ds[i] = Math.hypot(x[j] - x[i], z[j] - z[i]) || 1e-6;
    hd[i] = Math.atan2(x[j] - x[i], z[j] - z[i]);
    L += ds[i];
  }
  const curv = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const a = (i - 1 + N) % N;
    let dh = hd[i] - hd[a];
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    curv[i] = dh / ((ds[a] + ds[i]) / 2);
  }
  // Suavizado del ruido de discretización
  const tmp = new Float64Array(N);
  for (let p = 0; p < 6; p++) {
    for (let i = 0; i < N; i++) tmp[i] = (curv[(i - 1 + N) % N] + 2 * curv[i] + curv[(i + 1) % N]) / 4;
    curv.set(tmp);
  }
  return { offset: off, curvature: curv, ds, length: L };
}
