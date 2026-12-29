import type { Track } from './track';

export type SectorColor = 'purple' | 'green' | 'yellow' | 'none';

export interface LapRecord {
  /** Tiempo de vuelta, con las penalizaciones incluidas. */
  time: number;
  sectors: number[];
  valid: boolean;
  /** Segundos de penalización de la vuelta (atajos). */
  penalty: number;
}

export interface SavedBest { lap: LapRecord; sectors: number[]; trace: (number | null)[] }

/** Penalización por atajar en una zona marcada. */
export const CUT_PENALTY = 3;
/** Sin paso limpio previo, se compara con el tiempo ideal de la zona más este margen. */
const CUT_IDEAL_MARGIN = 1.05;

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
  private lastTime = NaN;
  /** Color del último sector cerrado de cada índice en la vuelta en curso. */
  sectorColors: SectorColor[] = [];
  /** Tiempo de vuelta cada TRACE_STEP metros: vuelta en curso y mejor vuelta (para el delta). */
  private trace: Float64Array;
  private bestTrace: Float64Array | null = null;
  private static readonly TRACE_STEP = 5;

  /** Penalización acumulada en la vuelta en curso (s). */
  penalty = 0;
  /** Avisos pendientes para el HUD (límites de pista, penalizaciones). */
  readonly events: string[] = [];
  private zone = -1;
  private zoneEntry = 0;
  private zoneCut = false;
  private readonly zoneBest: number[];
  private warnedLimits = false;

  /** `zoneIdeal`: tiempo ideal (s) de cada zona de atajo, en el orden de `meta.cutZones`. */
  constructor(private track: Track, private zoneIdeal: number[] = []) {
    this.zoneBest = (track.meta.cutZones ?? []).map(() => Infinity);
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

  /** Abandona la vuelta en curso: el crono vuelve a empezar en el próximo paso por meta. */
  abort() {
    this.lapStart = this.sectorStart = this.lastS = NaN;
    this.sector = 0;
    this.currentSectors = [];
    this.valid = true;
    this.penalty = 0;
    this.warnedLimits = false;
    this.zone = -1;
    this.zoneCut = false;
    this.sectorColors = this.track.meta.sectors.map(() => 'none');
    this.trace.fill(NaN);
  }

  /** Récord para guardar entre sesiones (mejor vuelta, sectores y tiempos de paso). */
  exportBest(): SavedBest | null {
    if (!this.best || !this.bestTrace) return null;
    return { lap: this.best, sectors: this.bestSectors.slice(), trace: Array.from(this.bestTrace, (t) => (Number.isNaN(t) ? null : Math.round(t * 1000) / 1000)) };
  }

  /** Recupera un récord guardado; lo ignora si no corresponde a esta pista. */
  importBest(b: SavedBest): boolean {
    if (!b || !Array.isArray(b.trace) || b.trace.length !== this.trace.length || !(b.lap?.time > 0) || !Array.isArray(b.lap.sectors) || !Array.isArray(b.sectors)) return false;
    this.best = b.lap;
    this.bestSectors = b.sectors.slice();
    this.bestTrace = Float64Array.from(b.trace, (t) => t ?? NaN);
    return true;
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
        const tc = time - (1 - frac) * (time - this.lastTime);
        if (!Number.isNaN(this.lapStart)) {
          this.closeSector(tc);
          const rec: LapRecord = { time: tc - this.lapStart + this.penalty, sectors: this.currentSectors.slice(), valid: this.valid, penalty: this.penalty };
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
        this.penalty = 0;
        this.warnedLimits = false;
        this.sectorColors = sec.map(() => 'none');
      } else if (!Number.isNaN(this.lapStart) && ds > 0) {
        const next = this.sector + 1;
        if (next < sec.length && this.lastS < sec[next] && s >= sec[next]) this.closeSector(time);
      }
    }
    if (offTrack && !Number.isNaN(this.lapStart)) {
      this.valid = false;
      if (!this.warnedLimits) { this.warnedLimits = true; this.events.push('Límites de pista: vuelta anulada'); }
    }
    this.updateCutZones(s, time, offTrack);
    if (!Number.isNaN(this.lapStart)) {
      // Primer instante en que se pasa por cada punto de la rejilla de TRACE_STEP metros
      const i = Math.floor(s / LapTimer.TRACE_STEP);
      if (i < this.trace.length && Number.isNaN(this.trace[i]) && s < this.track.length * 0.999) this.trace[i] = time - this.lapStart;
    }
    this.lastS = s;
    this.lastTime = time;
    return closed;
  }

  /** Atajos: cuatro ruedas fuera dentro de una zona marcada y paso más rápido que la referencia → +3 s. */
  private updateCutZones(s: number, time: number, offTrack: boolean) {
    const zones = this.track.meta.cutZones ?? [];
    const z = this.track.cutZoneAt(s);
    const k = z ? zones.indexOf(z) : -1;
    if (k !== this.zone) {
      if (this.zone >= 0) {
        const zp = zones[this.zone];
        const len = zp.to >= zp.from ? zp.to - zp.from : this.track.length - zp.from + zp.to;
        // Se cierra solo si se ha salido por el final (no marcha atrás ni recolocado).
        const exitDist = ((s - zp.to) % this.track.length + this.track.length) % this.track.length;
        if (exitDist < Math.min(50, len)) {
          const dt = time - this.zoneEntry;
          const ideal = this.zoneIdeal[this.zone];
          const ref = Number.isFinite(this.zoneBest[this.zone]) ? this.zoneBest[this.zone] : ideal !== undefined ? ideal * CUT_IDEAL_MARGIN : Infinity;
          if (this.zoneCut) {
            if (dt < ref && !Number.isNaN(this.lapStart)) {
              this.penalty += CUT_PENALTY;
              this.events.push(`Atajo en ${zp.name}: +${CUT_PENALTY} s`);
            }
          } else this.zoneBest[this.zone] = Math.min(this.zoneBest[this.zone], dt);
        }
      }
      this.zone = k;
      this.zoneEntry = time;
      this.zoneCut = false;
    }
    if (k >= 0 && offTrack) this.zoneCut = true;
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

  current(time: number): number { return Number.isNaN(this.lapStart) ? 0 : time - this.lapStart + this.penalty; }
}

/** Tiempo ideal de cada zona de atajo sobre un perfil de velocidad (y su trazada, si se da). */
export function cutZoneIdealTimes(track: Track, profile: Float64Array, ds?: Float64Array): number[] {
  return (track.meta.cutZones ?? []).map((z) => {
    let t = 0;
    const a = track.indexAt(z.from), b = track.indexAt(z.to);
    for (let i = a; i !== b; i = (i + 1) % track.n) {
      const j = (i + 1) % track.n;
      const step = ds ? ds[i] : ((track.s[j] - track.s[i]) + track.length) % track.length || 1;
      t += step / Math.max(profile[i], 1);
    }
    return t;
  });
}
