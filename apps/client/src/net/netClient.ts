import {
  ClockSync, DelayQueue, SnapshotBuffer, decodeState, encodeState, newCarState, parseNetSim,
  PROTOCOL_VERSION, STATE_RATE_HZ, STATE_BYTES, type PlayerInfo, type ServerMsg, type CarState,
} from '@v10/shared';
import type { Vehicle } from '@v10/physics';

export type NetStatus = 'connecting' | 'online' | 'closed' | 'error';

/**
 * Cliente de red: entra en una sala, sincroniza el reloj con el servidor, envía
 * el estado del coche propio a 30 Hz y guarda los estados de los rivales en un
 * búfer de interpolación por coche.
 */
export class NetClient {
  readonly clock = new ClockSync(() => performance.timeOrigin + performance.now());
  status: NetStatus = 'connecting';
  error = '';
  myId = 0;
  slot = -1;
  readonly players = new Map<number, PlayerInfo>();
  readonly buffers = new Map<number, SnapshotBuffer>();
  onWelcome: ((slot: number) => void) | null = null;
  onJoin: ((p: PlayerInfo) => void) | null = null;
  onLeave: ((p: PlayerInfo) => void) | null = null;
  /** Bytes enviados y recibidos (para el HUD de red). */
  bytesOut = 0;
  bytesIn = 0;

  private ws: WebSocket;
  private readonly outq: DelayQueue<string | ArrayBuffer>;
  private readonly inq: DelayQueue<MessageEvent>;
  private readonly state: CarState = newCarState();
  private readonly rx: CarState = newCarState();
  private readonly txBuf = new ArrayBuffer(STATE_BYTES);
  private lastSend = -Infinity;
  private pingTimer: ReturnType<typeof setTimeout> | null = null;
  private pings = 0;

  constructor(readonly room: string, name: string, netsimSpec?: string | null) {
    const netsim = parseNetSim(netsimSpec);
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    this.ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws.binaryType = 'arraybuffer';
    this.outq = new DelayQueue(netsim, (m) => { if (this.ws.readyState === WebSocket.OPEN) this.ws.send(m); });
    this.inq = new DelayQueue(netsim, (e) => this.handle(e));
    this.ws.onopen = () => {
      this.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, room, name }));
      this.ping();
    };
    this.ws.onmessage = (e) => this.inq.push(e);
    this.ws.onclose = () => { if (this.status !== 'error') this.status = 'closed'; this.stop(); };
    this.ws.onerror = () => { this.status = 'error'; this.error = 'No se puede conectar con el servidor'; };
  }

  private send(m: string | ArrayBuffer) {
    this.bytesOut += typeof m === 'string' ? m.length : m.byteLength;
    this.outq.push(m);
  }

  private ping() {
    this.send(JSON.stringify({ t: 'ping', c: performance.timeOrigin + performance.now() }));
    this.pings++;
    // Ráfaga inicial para sincronizar rápido, luego una vez por segundo
    this.pingTimer = setTimeout(() => this.ping(), this.pings < 8 ? 100 : 1000);
  }

  private stop() {
    if (this.pingTimer) clearTimeout(this.pingTimer);
    this.pingTimer = null;
  }

  private handle(e: MessageEvent) {
    if (e.data instanceof ArrayBuffer) {
      this.bytesIn += e.data.byteLength;
      const s = decodeState(e.data, this.rx);
      if (!s || s.id === this.myId) return;
      let b = this.buffers.get(s.id);
      if (!b) { b = new SnapshotBuffer(); this.buffers.set(s.id, b); }
      b.push(s, this.clock.now());
      return;
    }
    this.bytesIn += (e.data as string).length;
    const m = JSON.parse(e.data as string) as ServerMsg;
    switch (m.t) {
      case 'pong': this.clock.onPong(m.c, m.s); break;
      case 'welcome':
        this.status = 'online';
        this.myId = m.id; this.slot = m.slot;
        this.players.set(m.id, { id: m.id, name: '', color: 0, slot: m.slot });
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
        this.ws.close();
        break;
    }
  }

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
    for (let k = 0; k < 4; k++) { const w = car.wheels[k]; s.comp[k] = w.contact ? w.compression : 0; s.disc[k] = w.discTemp; }
    this.send(encodeState(s, this.txBuf.slice(0)));
  }

  close() { this.stop(); this.ws.close(); }
}
