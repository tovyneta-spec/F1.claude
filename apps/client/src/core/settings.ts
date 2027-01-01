import type { Aids } from '@v10/physics';
import type { CompoundId } from '../../../../config/car.config';
import type { Volumes } from '../audio/gameAudio';
import type { CameraMode } from '../render/cameras';
import type { Quality } from '../render/environment';

export type Level = 'principiante' | 'experto';

export interface Settings {
  quality: 'auto' | Quality;
  /** Nivel que ha elegido la detección automática (null = aún sin probar). */
  autoQuality: Quality | null;
  /** Versión de los gráficos con la que se midió `autoQuality`: si cambia, se mide otra vez. */
  autoRev: number;
  dynamicRes: boolean;
  /** Desenfoque de movimiento (calidades alta y media). */
  motionBlur: boolean;
  volumes: Volumes;
  /** Principiante: todas las ayudas, más las que frenan y corrigen. Experto: las de `aids`. */
  level: Level;
  /** Ya ha hecho la vuelta guiada. */
  guided: boolean;
  aids: Aids;
  line: boolean;
  ghost: boolean;
  compound: CompoundId;
  camera: CameraMode;
  /** En las salas, datos directos de un jugador a otro (los demás pueden ver la IP). */
  direct: boolean;
  /** Circuito elegido para el contrarreloj y las salas que crees. */
  track: string;
  /** Decoración preferida (índice de LIVERIES). */
  livery: number;
}

const KEY = 'v10club.ajustes.v1';
const GRAPHICS_REV = 13;
const DEFAULTS: Settings = {
  quality: 'auto', autoQuality: null, autoRev: GRAPHICS_REV, dynamicRes: true, motionBlur: true,
  volumes: { master: 0.7, engine: 0.8, effects: 0.8 },
  level: 'principiante', guided: false,
  aids: { abs: true, tc: true, esc: true, autoShift: true },
  line: true, ghost: true, compound: 'medium', camera: 'chase', direct: true, track: 'madrid', livery: 0,
};

export function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    if (s.autoRev !== GRAPHICS_REV) { s.autoQuality = null; s.autoRev = GRAPHICS_REV; }
    if (s.track === 'sierra') delete s.track; // ya no está en el selector
    return { ...DEFAULTS, ...s, volumes: { ...DEFAULTS.volumes, ...s.volumes }, aids: { ...DEFAULTS.aids, ...s.aids } };
  } catch { return structuredClone(DEFAULTS); }
}
export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* navegación privada: no se guarda */ }
}
