/** Frecuencia (Hz) con más energía entre f0 y f1, con ventana de Hann y resolución de 1 Hz. */
export function spectrumPeak(x: Float32Array, sr: number, f0: number, f1: number): number {
  let best = 0, bf = 0;
  for (let f = Math.ceil(f0); f <= f1; f++) { const e = energyAt(x, sr, f); if (e > best) { best = e; bf = f; } }
  return bf;
}
/** Amplitud de una frecuencia (Goertzel con ventana de Hann). */
export function energyAt(x: Float32Array, sr: number, f: number): number {
  const c = 2 * Math.cos((2 * Math.PI * f) / sr);
  let a = 0, b = 0;
  for (let n = 0; n < x.length; n++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / x.length); const s = x[n] * w + c * a - b; b = a; a = s; }
  return (Math.sqrt(Math.max(0, a * a + b * b - c * a * b)) * 4) / x.length;
}
