import { LIVERIES } from '../liveries';
import { DIFFICULTIES, type Difficulty } from '../bots';
/**
 * Protocolo de red.
 * - Mensajes de control en JSON (texto): entrada a la sala, altas/bajas, reloj.
 * - Estado del coche en binario (73 bytes) a 60 Hz: va directo de un jugador a otro si
 *   se puede y, además, al servidor, que lo reenvía tal cual cambiando solo el
 *   byte del identificador (a quien ya lo recibe directo, 1 de cada 4).
 */

export const PROTOCOL_VERSION = 6;
export const STATE_RATE_HZ = 60;
/** De los coches que ya llegan directos, el servidor reenvía uno de cada tantos estados, como respaldo. */
export const BACKUP_EVERY = 4;
/** Tamaño máximo de una oferta o respuesta de conexión directa (caracteres). */
export const MAX_SDP = 12000;
export const MAX_PLAYERS = 8;
export const ROOM_CODE_RE = /^[A-Z]{5}$/;

export interface PlayerInfo {
  id: number;
  name: string;
  /** Decoración elegida (índice de LIVERIES); en una sala no se repite. */
  livery: number;
  color: number;
  /** Puesto de parrilla (0 = primero). */
  slot: number;
  ready: boolean;
  /** false: ha perdido la conexión y tiene 30 s para volver. */
  connected: boolean;
  /** Corre la carrera en curso (quien entra a mitad espera como espectador). */
  racing: boolean;
  /** Tiene cargado otro circuito: está recargando con el que ha elegido el anfitrión. */
  loading: boolean;
  bot: boolean;
}

/** Ayudas que el anfitrión permite; las prohibidas se apagan durante la carrera. */
export interface AidRules { abs: boolean; tc: boolean; esc: boolean; autoShift: boolean; line: boolean; /** Modo principiante: frenada automática, apoyo de dirección y vuelta sola a la pista. */ beginner: boolean }

export interface RaceOptions {
  /** Circuito: 'sierra' o el identificador de una provincia. */
  track: string;
  laps: number;
  collisions: boolean;
  aids: AidRules;
  /** Bots pedidos; con los jugadores, nunca más de 10 coches. */
  bots: number;
  difficulty: Difficulty;
}
export const MAX_BOTS = 9;
export const MAX_LAPS = 30;
export const DEFAULT_OPTIONS: RaceOptions = { track: 'madrid', laps: 5, collisions: true, aids: { abs: true, tc: true, esc: true, autoShift: true, line: true, beginner: true }, bots: 0, difficulty: 'media' };

/** Sala de espera → semáforo y carrera → resultados → sala de espera. */
export type RoomPhase = 'lobby' | 'race' | 'results';

/** Clasificación en directo (4 veces por segundo). Tiempos en segundos. */
export interface Standing {
  id: number;
  /** Vuelta en curso (1 = primera). */
  lap: number;
  /** Distancia al líder en segundos; si va doblado, `lapsDown` > 0. */
  gap: number | null;
  /** Distancia al coche de delante, en segundos. */
  interval: number | null;
  lapsDown: number;
  last: number | null;
  best: number | null;
  penalty: number;
  status: 'run' | 'finished' | 'out';
}

export interface ResultRow {
  id: number;
  name: string;
  livery: number;
  laps: number;
  /** Tiempo total con penalizaciones (null: no ha llegado a meta). */
  time: number | null;
  best: number | null;
  penalty: number;
}

/** Estado completo de la sala. Se envía entero cada vez que cambia algo. */
export interface RoomState {
  code: string;
  phase: RoomPhase;
  hostId: number;
  options: RaceOptions;
  players: PlayerInfo[];
  /** Horas (reloj del servidor, ms) de la primera luz y del apagado del semáforo. */
  start: { lightsAt: number; offAt: number } | null;
  results: ResultRow[] | null;
}

/** Coche que pasa a otras manos: su último estado visto y el interno (neumáticos, discos). */
export interface Handover { id: number; state: CarState | null; full: number[] | null }

export interface ChatLine { id: number; name: string; color: number; text: string }

export type ClientMsg =
  | { t: 'hello'; v: number; room: string; name: string; livery: number | null; token: string | null;
      /** Circuito que tiene cargado; si la sala es nueva, se corre en él. */
      track: string }
  | { t: 'ping'; c: number }
  | { t: 'profile'; name: string; livery: number }
  | { t: 'ready'; on: boolean }
  | { t: 'options'; options: RaceOptions }
  | { t: 'chat'; text: string }
  /** Una vez por segundo: estado interno de los coches que simula este equipo. */
  | { t: 'full'; cars: { id: number; data: number[] }[] }
  /** Solo el anfitrión: empezar la carrera, terminarla ya, o volver a la sala. */
  | { t: 'start' } | { t: 'finish' } | { t: 'lobby' }
  /** Presentación para conectar directamente con otro jugador de la sala. */
  | { t: 'signal'; to: number; kind: 'offer' | 'answer'; sdp: string }
  /** Jugadores cuyos datos llegan ahora mismo sin pasar por el servidor. */
  | { t: 'direct'; ids: number[] }
  /** Sale a propósito: libera su sitio sin esperar los 30 s. */
  | { t: 'bye' };

export type ErrorReason = 'full' | 'bad_room' | 'bad_version' | 'replaced';

export type ServerMsg =
  /** `resume`: el coche con el que se vuelve a la carrera; `driven`: lo ha llevado un bot mientras tanto. */
  | { t: 'welcome'; id: number; token: string; state: RoomState; chat: ChatLine[]; serverTime: number; resume: (Handover & { driven: boolean }) | null }
  /** Para el anfitrión: coches que tiene que conducir desde ahora. */
  | { t: 'takeover'; cars: Handover[] }
  | { t: 'room'; state: RoomState }
  | { t: 'chat'; line: ChatLine }
  | { t: 'standings'; rows: Standing[] }
  | { t: 'signal'; from: number; kind: 'offer' | 'answer'; sdp: string }
  | { t: 'pong'; c: number; s: number }
  | { t: 'error'; reason: ErrorReason };

/** Color de cada decoración. */
export const SLOT_COLORS = LIVERIES.map((l) => l.base);

/** Estado de un coche en un instante (reloj del servidor). */
export interface CarState {
  id: number;
  seq: number;
  /** Tiempo en reloj del servidor (ms). */
  time: number;
  px: number; py: number; pz: number;
  qx: number; qy: number; qz: number; qw: number;
  vx: number; vy: number; vz: number;
  wx: number; wy: number; wz: number;
  steer: number; // rad (ángulo de ruedas)
  rpm: number;
  gear: number;
  throttle: number; // 0..1
  brake: number; // 0..1
  drs: number; // 0..1
  flags: number;
  /** Compresión de suspensión por rueda (m). */
  comp: [number, number, number, number];
  /** Temperatura de discos por rueda (°C). */
  disc: [number, number, number, number];
}

export const MSG_STATE = 1;
/** Bits 0-1 de `flags`: contador de recolocaciones (cambia → el rival salta). */
export const FLAG_TELEPORT_MASK = 0b11;
/** Bits 2-3 de `flags`: compuesto del neumático (0 blando, 1 medio, 2 duro). */
export const FLAG_COMPOUND_SHIFT = 2;
export const COMPOUNDS = ['soft', 'medium', 'hard'] as const;
export const STATE_BYTES = 73;

export function newCarState(): CarState {
  return {
    id: 0, seq: 0, time: 0, px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1,
    vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, steer: 0, rpm: 0, gear: 0,
    throttle: 0, brake: 0, drs: 0, flags: 0, comp: [0, 0, 0, 0], disc: [0, 0, 0, 0],
  };
}

const c8 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const c16 = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v)));

export function encodeState(s: CarState, buf = new ArrayBuffer(STATE_BYTES)): ArrayBuffer {
  const d = new DataView(buf);
  d.setUint8(0, MSG_STATE);
  d.setUint8(1, s.id);
  d.setUint16(2, s.seq & 0xffff, true);
  d.setFloat64(4, s.time, true);
  d.setFloat32(12, s.px, true); d.setFloat32(16, s.py, true); d.setFloat32(20, s.pz, true);
  const qs = s.qw < 0 ? -1 : 1; // hemisferio canónico
  d.setInt16(24, c16(s.qx * qs * 32767), true); d.setInt16(26, c16(s.qy * qs * 32767), true);
  d.setInt16(28, c16(s.qz * qs * 32767), true); d.setInt16(30, c16(s.qw * qs * 32767), true);
  d.setFloat32(32, s.vx, true); d.setFloat32(36, s.vy, true); d.setFloat32(40, s.vz, true);
  d.setFloat32(44, s.wx, true); d.setFloat32(48, s.wy, true); d.setFloat32(52, s.wz, true);
  d.setInt16(56, c16(s.steer * 10000), true);
  d.setUint16(58, Math.max(0, Math.min(65535, Math.round(s.rpm))), true);
  d.setInt8(60, Math.max(-1, Math.min(8, s.gear)));
  d.setUint8(61, c8(s.throttle * 255));
  d.setUint8(62, c8(s.brake * 255));
  d.setUint8(63, c8(s.drs * 255));
  d.setUint8(64, s.flags & 0xff);
  for (let k = 0; k < 4; k++) d.setUint8(65 + k, c8(s.comp[k] * 1000));
  for (let k = 0; k < 4; k++) d.setUint8(69 + k, c8(s.disc[k] / 5));
  return buf;
}

export function decodeState(buf: ArrayBuffer, out: CarState = newCarState()): CarState | null {
  if (buf.byteLength !== STATE_BYTES) return null;
  const d = new DataView(buf);
  if (d.getUint8(0) !== MSG_STATE) return null;
  out.id = d.getUint8(1);
  out.seq = d.getUint16(2, true);
  out.time = d.getFloat64(4, true);
  out.px = d.getFloat32(12, true); out.py = d.getFloat32(16, true); out.pz = d.getFloat32(20, true);
  let qx = d.getInt16(24, true) / 32767, qy = d.getInt16(26, true) / 32767, qz = d.getInt16(28, true) / 32767, qw = d.getInt16(30, true) / 32767;
  const l = Math.hypot(qx, qy, qz, qw) || 1;
  out.qx = qx / l; out.qy = qy / l; out.qz = qz / l; out.qw = qw / l;
  out.vx = d.getFloat32(32, true); out.vy = d.getFloat32(36, true); out.vz = d.getFloat32(40, true);
  out.wx = d.getFloat32(44, true); out.wy = d.getFloat32(48, true); out.wz = d.getFloat32(52, true);
  out.steer = d.getInt16(56, true) / 10000;
  out.rpm = d.getUint16(58, true);
  out.gear = d.getInt8(60);
  out.throttle = d.getUint8(61) / 255;
  out.brake = d.getUint8(62) / 255;
  out.drs = d.getUint8(63) / 255;
  out.flags = d.getUint8(64);
  for (let k = 0; k < 4; k++) out.comp[k] = d.getUint8(65 + k) / 1000;
  for (let k = 0; k < 4; k++) out.disc[k] = d.getUint8(69 + k) * 5;
  if (![out.time, out.px, out.py, out.pz, out.vx, out.vy, out.vz, out.wx, out.wy, out.wz].every(Number.isFinite)) return null;
  return out;
}

const cleanName = (v: string) => v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, '').trim().slice(0, 20);
const isLivery = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < LIVERIES.length;

/** Solo la forma: si el circuito existe, lo comprueba el servidor. */
export const isTrackId = (v: unknown): v is string => typeof v === 'string' && /^[a-z-]{2,24}$/.test(v);

function parseOptions(v: unknown): RaceOptions | null {
  const o = v as RaceOptions | null;
  if (!o || typeof o !== 'object' || !Number.isInteger(o.laps) || o.laps < 1 || o.laps > MAX_LAPS || typeof o.collisions !== 'boolean') return null;
  const a = o.aids;
  if (!a || typeof a !== 'object') return null;
  const aids = {} as AidRules;
  for (const k of ['abs', 'tc', 'esc', 'autoShift', 'line', 'beginner'] as const) { if (typeof a[k] !== 'boolean') return null; aids[k] = a[k]; }
  if (!Number.isInteger(o.bots) || o.bots < 0 || o.bots > MAX_BOTS || !Object.hasOwn(DIFFICULTIES, String(o.difficulty))) return null;
  if (!isTrackId(o.track)) return null;
  return { track: o.track, laps: o.laps, collisions: o.collisions, aids, bots: o.bots, difficulty: o.difficulty };
}

/** Valida un mensaje JSON de cliente (el servidor no se fía de nada). */
export function parseClientMsg(text: string): ClientMsg | null {
  let m: unknown;
  try { m = JSON.parse(text); } catch { return null; }
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  switch (o.t) {
    case 'ping': return typeof o.c === 'number' && Number.isFinite(o.c) ? { t: 'ping', c: o.c } : null;
    case 'hello':
      if (typeof o.v !== 'number' || typeof o.room !== 'string' || typeof o.name !== 'string') return null;
      return { t: 'hello', v: o.v, room: o.room, name: cleanName(o.name), livery: isLivery(o.livery) ? o.livery : null, token: typeof o.token === 'string' ? o.token.slice(0, 64) : null, track: isTrackId(o.track) ? o.track : DEFAULT_OPTIONS.track };
    case 'profile': return typeof o.name === 'string' && isLivery(o.livery) ? { t: 'profile', name: cleanName(o.name), livery: o.livery } : null;
    case 'ready': return typeof o.on === 'boolean' ? { t: 'ready', on: o.on } : null;
    case 'options': { const options = parseOptions(o.options); return options ? { t: 'options', options } : null; }
    case 'chat': {
      const c = typeof o.text === 'string' ? o.text.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200) : '';
      return c ? { t: 'chat', text: c } : null;
    }
    case 'full': {
      if (!Array.isArray(o.cars) || o.cars.length > 10) return null;
      const cars = o.cars as { id: number; data: number[] }[];
      return cars.every((c) => c && Number.isInteger(c.id) && Array.isArray(c.data) && c.data.length === 13 && c.data.every((x) => typeof x === 'number' && Number.isFinite(x))) ? { t: 'full', cars } : null;
    }
    case 'signal': return Number.isInteger(o.to) && (o.kind === 'offer' || o.kind === 'answer') && typeof o.sdp === 'string' && o.sdp.length <= MAX_SDP ? { t: 'signal', to: o.to as number, kind: o.kind, sdp: o.sdp } : null;
    case 'direct': return Array.isArray(o.ids) && o.ids.length <= MAX_PLAYERS && o.ids.every((x) => Number.isInteger(x)) ? { t: 'direct', ids: o.ids as number[] } : null;
    case 'start': case 'finish': case 'lobby': case 'bye': return { t: o.t };
  }
  return null;
}

export function randomRoomCode(rnd = Math.random): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sin I ni O (se confunden con 1 y 0)
  let s = '';
  for (let i = 0; i < 5; i++) s += A[Math.floor(rnd() * A.length)];
  return s;
}
