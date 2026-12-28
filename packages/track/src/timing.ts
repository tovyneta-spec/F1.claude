import type { Track } from './track';

export type SectorColor = 'purple' | 'green' | 'yellow' | 'none';

export interface LapRecord {
  time: number;
  sectors: number[];
  valid: boolean;
}

/**
 * Cronometraje de un coche: vueltas, sectores y validez (límites de pista).
 * Puro: recibe el recorrido s y el tiempo de simulación en cada paso.
 */
export class LapTimer {
  lap = 0; // vueltas completadas
  lapStart = NaN; // tiempo de inicio de la vuelta en curso (NaN = antes de la primera línea)
  sectorStart = NaN;
  sector = 0;
  currentSectors: number[] = [];
  valid = true;
  last: LapRecord | null = null;
  best: LapRecord | null = null;
  bestSectors: number[] = [];
  readonly laps: LapRecord[] = [];
  private lastS = NaN;
  /** Color del último sector cerrado de cada índice en la vuelta en curso. */
  sectorColors: SectorColor[] = [];
  /** Tiempo de vuelta cada TRACE_STEP metros: vuelta en curso y mejor vuelta (para el delta). */
  private trace: Float64Array;
  private bestTrace: Float64Array | null = null;
  private static readonly TRACE_STEP = 5;

  constructor(private track: Track) {
    this.sectorColors = track.meta.sectors.map(() => 'none');
    this.trace = new Float64Array(Math.ceil(track.length / LapTimer.TRACE_STEP) + 2).fill(NaN);
  }

  /** Diferencia con la mejor vuelta válida en este punto (s): negativa = más rápido. */
  delta(s: number, time: number): number | null {
    const b = this.bestTrace;
    if (!b || Number.isNaN(this.lapStart)) return null;
    const f = s / LapTimer.TRACE_STEP, i = Math.floor(f), u = f - i;
    const t0 = b[i], t1 = b[i + 1];
    if (Number.isNaN(t0)) return null;
    const ref = Number.isNaN(t1) ? t0 : t0 + (t1 - t0) * u;
    return time - this.lapStart - ref;
  }

  /** Avanza con el recorrido actual. Devuelve true si se ha cerrado una vuelta. */
  update(s: number, time: number, offTrack: boolean): boolean {
    const L = this.track.length;
    const sec = this.track.meta.sectors;
    let closed = false;
    if (!Number.isNaN(this.lastS)) {
      let ds = s - this.lastS;
      if (ds < -L / 2) ds += L;
      if (ds > L / 2) ds -= L;
      const crossedLine = ds > 0 && this.lastS > s && this.lastS - s > L / 2;
      if (crossedLine) {
        // Interpolar el instante exacto del cruce
        const frac = (L - this.lastS) / (L - this.lastS + s);
        const tc = time - (1 - frac) * (ds > 0 ? 1 / 120 : 0);
        if (!Number.isNaN(this.lapStart)) {
          this.closeSector(tc);
          const rec: LapRecord = { time: tc - this.lapStart, sectors: this.currentSectors.slice(), valid: this.valid };
          this.laps.push(rec);
          this.last = rec;
          if (rec.valid && (!this.best || rec.time < this.best.time)) { this.best = rec; this.bestTrace = this.trace.slice(); }
          this.lap++;
          closed = true;
        }
        this.lapStart = tc;
        this.trace.fill(NaN);
        this.trace[0] = 0;
        this.sectorStart = tc;
        this.sector = 0;
        this.currentSectors = [];
        this.valid = true;
        this.sectorColors = sec.map(() => 'none');
      } else if (!Number.isNaN(this.lapStart) && ds > 0) {
        const next = this.sector + 1;
        if (next < sec.length && this.lastS < sec[next] && s >= sec[next]) this.closeSector(time);
      }
    }
    if (offTrack && !Number.isNaN(this.lapStart)) this.valid = false;
    if (!Number.isNaN(this.lapStart)) {
      // Primer instante en que se pasa por cada punto de la rejilla de TRACE_STEP metros
      const i = Math.floor(s / LapTimer.TRACE_STEP);
      if (i < this.trace.length && Number.isNaN(this.trace[i]) && s < this.track.length * 0.999) this.trace[i] = time - this.lapStart;
    }
    this.lastS = s;
    return closed;
  }

  private closeSector(t: number) {
    const dt = t - this.sectorStart;
    const k = this.sector;
    this.currentSectors[k] = dt;
    const prevBest = this.bestSectors[k];
    let color: SectorColor = 'yellow';
    if (this.valid && (prevBest === undefined || dt < prevBest)) { this.bestSectors[k] = dt; color = 'purple'; }
    else if (this.best && dt < this.best.sectors[k]) color = 'green';
    this.sectorColors[k] = color;
    this.sector = k + 1;
    this.sectorStart = t;
  }

  current(time: number): number { return Number.isNaN(this.lapStart) ? 0 : time - this.lapStart; }
}
