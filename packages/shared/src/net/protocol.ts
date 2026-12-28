import { LIVERIES } from '../liveries';
/**
 * Protocolo de red.
 * - Mensajes de control en JSON (texto): entrada a la sala, altas/bajas, reloj.
 * - Estado del coche en binario (73 bytes) a 30 Hz: el servidor lo reenvía tal
 *   cual al resto de la sala, cambiando solo el byte del identificador.
 */

export const PROTOCOL_VERSION = 1;
export const STATE_RATE_HZ = 30;
export const MAX_PLAYERS = 8;
export const ROOM_CODE_RE = /^[A-Z]{5}$/;

export interface PlayerInfo {
  id: number;
  name: string;
  color: number;
  /** Puesto de parrilla (0 = primero). */
  slot: number;
}

export type ClientMsg =
  | { t: 'hello'; v: number; room: string; name: string }
  | { t: 'ping'; c: number };

export type ServerMsg =
  | { t: 'welcome'; id: number; slot: number; room: string; players: PlayerInfo[]; serverTime: number }
  | { t: 'join'; player: PlayerInfo }
  | { t: 'leave'; id: number }
  | { t: 'pong'; c: number; s: number }
  | { t: 'error'; reason: 'full' | 'bad_room' | 'bad_version' };

/** Colores provisionales por puesto (las decoraciones llegan en la fase 4). */
/** Color de cada puesto: el principal de su decoración (el puesto N lleva la decoración N). */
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

/** Valida un mensaje JSON de cliente (el servidor no se fía de nada). */
export function parseClientMsg(text: string): ClientMsg | null {
  let m: unknown;
  try { m = JSON.parse(text); } catch { return null; }
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  if (o.t === 'ping' && typeof o.c === 'number' && Number.isFinite(o.c)) return { t: 'ping', c: o.c };
  if (o.t === 'hello' && typeof o.v === 'number' && typeof o.room === 'string' && typeof o.name === 'string') {
    return { t: 'hello', v: o.v, room: o.room, name: o.name.slice(0, 20) };
  }
  return null;
}

export function randomRoomCode(rnd = Math.random): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sin I ni O (se confunden con 1 y 0)
  let s = '';
  for (let i = 0; i < 5; i++) s += A[Math.floor(rnd() * A.length)];
  return s;
}
