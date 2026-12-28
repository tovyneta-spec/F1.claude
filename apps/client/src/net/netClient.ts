import {
  SnapshotBuffer, decodeState, encodeState, newCarState, FLAG_TELEPORT_MASK, FLAG_COMPOUND_SHIFT, COMPOUNDS,
  PROTOCOL_VERSION, STATE_RATE_HZ, STATE_BYTES, SLOT_COLORS, type PlayerInfo, type ServerMsg, type CarState,
} from '@v10/shared';
import type { Vehicle } from '@v10/physics';
import type { WorkerIn, WorkerOut } from './workerProtocol';

/** Copia del reloj que mantiene el hilo de red: servidor = local + offset. */
export class ClockMirror {
  offset = 0;
  rtt = 0;
  synced = false;
  now(): number { return performance.timeOrigin + performance.now() + this.offset; }
}

export type NetStatus = 'connecting' | 'online' | 'closed' | 'error';

/**
 * Cliente de red: entra en una sala, envía el estado del coche propio a 30 Hz y
 * guarda los estados de los rivales en un búfer por coche. El socket y el reloj
 * viven en un hilo de red aparte (net.worker.ts).
 */
export class NetClient {
  readonly clock = new ClockMirror();
  status: NetStatus = 'connecting';
  error = '';
  myId = 0;
  slot = -1;
  readonly players = new Map<number, PlayerInfo>();
  readonly buffers = new Map<number, SnapshotBuffer>();
  onWelcome: ((slot: number) => void) | null = null;
  onJoin: ((p: PlayerInfo) => void) | null = null;
  onLeave: ((p: PlayerInfo) => void) | null = null;
  /** Retraso medio entre la llegada de un mensaje y su proceso en el hilo principal (ms). */
  handleLagMs = 0;
  /** Bytes enviados y recibidos (para el HUD de red). */
  bytesOut = 0;
  bytesIn = 0;

  private readonly worker: Worker;
  private readonly state: CarState = newCarState();
  private readonly rx: CarState = newCarState();
  private readonly txBuf = new ArrayBuffer(STATE_BYTES);
  private lastSend = -Infinity;
  private teleports = 0;

  constructor(readonly room: string, private name: string, netsimSpec?: string | null) {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    this.worker = new Worker(new URL('./net.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (ev: MessageEvent<WorkerOut>) => this.fromWorker(ev.data);
    this.post({ type: 'connect', url: `${proto}://${location.host}/ws`, netsim: netsimSpec ?? null });
  }

  private post(m: WorkerIn, transfer: Transferable[] = []) { this.worker.postMessage(m, transfer); }

  private send(m: string | ArrayBuffer) {
    this.bytesOut += typeof m === 'string' ? m.length : m.byteLength;
    this.post({ type: 'send', data: m }, typeof m === 'string' ? [] : [m]);
  }

  private fromWorker(m: WorkerOut) {
    switch (m.type) {
      case 'open': this.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, room: this.room, name: this.name })); break;
      case 'close': if (this.status !== 'error') this.status = 'closed'; break;
      case 'error': this.status = 'error'; this.error = 'No se puede conectar con el servidor'; break;
      case 'clock': this.clock.offset = m.offset; this.clock.rtt = m.rtt; this.clock.synced = m.synced; break;
      case 'msg': this.handle(m.data, m.at); break;
      case 'state': this.handle(m.data, m.at); break;
    }
  }

  private handle(data: string | ArrayBuffer, at: number) {
    this.handleLagMs += (performance.timeOrigin + performance.now() - at - this.handleLagMs) * 0.05;
    if (data instanceof ArrayBuffer) {
      this.bytesIn += data.byteLength;
      const s = decodeState(data, this.rx);
      if (!s || s.id === this.myId) return;
      let b = this.buffers.get(s.id);
      if (!b) { b = new SnapshotBuffer(); this.buffers.set(s.id, b); }
      b.push(s, at + this.clock.offset);
      return;
    }
    this.bytesIn += data.length;
    const m = JSON.parse(data) as ServerMsg;
    switch (m.t) {
      case 'welcome':
        this.status = 'online';
        this.myId = m.id; this.slot = m.slot;
        this.players.set(m.id, { id: m.id, name: '', color: SLOT_COLORS[m.slot % SLOT_COLORS.length], slot: m.slot });
        for (const p of m.players) this.players.set(p.id, p);
        this.onWelcome?.(m.slot);
        for (const p of m.players) this.onJoin?.(p);
        break;
      case 'join': this.players.set(m.player.id, m.player); this.onJoin?.(m.player); break;
      case 'leave': {
        const p = this.players.get(m.id);
        this.players.delete(m.id); this.buffers.delete(m.id);
        if (p) this.onLeave?.(p);
        break;
      }
      case 'error':
        this.status = 'error';
        this.error = { full: 'La sala está llena (8 jugadores)', bad_room: 'Código de sala no válido', bad_version: 'Versión distinta: recarga la página' }[m.reason];
        this.post({ type: 'close' });
        break;
    }
  }

  /** El coche se ha recolocado (volver a pista, parrilla): los rivales deben saltar, no deslizarse. */
  markTeleport() { this.teleports = (this.teleports + 1) & FLAG_TELEPORT_MASK; this.lastSend = -Infinity; }

  /** Envía el estado del coche (como mucho a 30 Hz). `time` en reloj del servidor. */
  maybeSendState(car: Vehicle, time: number): void {
    if (this.status !== 'online' || !this.clock.synced) return;
    if (time - this.lastSend < 1000 / STATE_RATE_HZ - 0.5) return;
    this.lastSend = time;
    const s = this.state;
    s.seq = (s.seq + 1) & 0xffff;
    s.time = time;
    s.px = car.pos.x; s.py = car.pos.y; s.pz = car.pos.z;
    s.qx = car.quat.x; s.qy = car.quat.y; s.qz = car.quat.z; s.qw = car.quat.w;
    s.vx = car.vel.x; s.vy = car.vel.y; s.vz = car.vel.z;
    s.wx = car.angVel.x; s.wy = car.angVel.y; s.wz = car.angVel.z;
    s.steer = car.telemetry.steer; s.rpm = car.telemetry.rpm; s.gear = car.gear;
    s.throttle = car.telemetry.throttleEff; s.brake = car.telemetry.brake; s.drs = car.drsPos;
    s.flags = this.teleports | (Math.max(0, COMPOUNDS.indexOf(car.compound)) << FLAG_COMPOUND_SHIFT);
    for (let k = 0; k < 4; k++) { const w = car.wheels[k]; s.comp[k] = w.contact ? w.compression : 0; s.disc[k] = w.discTemp; }
    this.send(encodeState(s, this.txBuf.slice(0)));
  }

  close() { this.post({ type: 'close' }); }
}
