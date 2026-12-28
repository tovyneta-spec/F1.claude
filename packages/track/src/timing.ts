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

  constructor(private track: Track) {
    this.sectorColors = track.meta.sectors.map(() => 'none');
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
          if (rec.valid && (!this.best || rec.time < this.best.time)) this.best = rec;
          this.lap++;
          closed = true;
        }
        this.lapStart = tc;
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
