import {
  SnapshotBuffer, decodeState, encodeState, newCarState, FLAG_TELEPORT_MASK, FLAG_COMPOUND_SHIFT, COMPOUNDS,
  PROTOCOL_VERSION, STATE_RATE_HZ, STATE_BYTES, type PlayerInfo, type ServerMsg, type CarState,
  type ChatLine, type ClientMsg, type Handover, type RoomState, type Standing,
  DEFAULT_OPTIONS,
} from '@v10/shared';
import type { Vehicle } from '@v10/physics';
import { DirectLinks } from './directLinks';
import type { WorkerIn, WorkerOut } from './workerProtocol';

/** Copia del reloj que mantiene el hilo de red: servidor = local + offset. */
export class ClockMirror {
  offset = 0;
  rtt = 0;
  synced = false;
  now(): number { return performance.timeOrigin + performance.now() + this.offset; }
}

export type NetStatus = 'connecting' | 'online' | 'reconnecting' | 'closed' | 'error';

/** Intentos de reconexión: cada 1,5 s durante 35 s (el servidor guarda el sitio 30 s). */
const RETRY_MS = 1500, GIVE_UP_MS = 35000;

/**
 * Cliente de red: entra en una sala, envía el estado del coche propio a 60 Hz y
 * guarda los estados de los rivales en un búfer por coche. El socket y el reloj
 * viven en un hilo de red aparte (net.worker.ts); las conexiones directas con los
 * demás jugadores, en DirectLinks.
 */
export class NetClient {
  readonly clock = new ClockMirror();
  status: NetStatus = 'connecting';
  error = '';
  myId = 0;
  state: RoomState | null = null;
  chat: ChatLine[] = [];
  standings: Standing[] = [];
  readonly players = new Map<number, PlayerInfo>();
  readonly buffers = new Map<number, SnapshotBuffer>();
  /** Entrada en la sala. `again`: es una reconexión sin haber recargado la página. */
  onWelcome: ((resume: Extract<ServerMsg, { t: 'welcome' }>['resume'], again: boolean) => void) | null = null;
  /** Este equipo pasa a conducir estos coches (bots y ausentes). */
  onTakeover: ((cars: Handover[]) => void) | null = null;
  onTick: (() => void) | null = null;
  onJoin: ((p: PlayerInfo) => void) | null = null;
  onLeave: ((p: PlayerInfo) => void) | null = null;
  /** Ha cambiado la sala (jugadores, opciones, fase). */
  onState: ((s: RoomState, prev: RoomState | null) => void) | null = null;
  onChat: ((l: ChatLine) => void) | null = null;
  onStatus: (() => void) | null = null;
  /** Retraso medio entre la llegada de un mensaje y su proceso en el hilo principal (ms). */
  handleLagMs = 0;
  /** Bytes enviados y recibidos (para el HUD de red). */
  bytesOut = 0;
  bytesIn = 0;

  private readonly worker: Worker;
  private readonly rx: CarState = newCarState();
  private readonly txBuf = new ArrayBuffer(STATE_BYTES);
  private teleports = 0;
  /** Conexiones directas (null: desactivadas o sin soporte en el navegador). */
  links: DirectLinks | null = null;

  private readonly url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  private readonly tokenKey: string;
  private lostAt = 0;

  constructor(readonly room: string, private name: string, private livery: number | null, private netsimSpec: string | null = null, direct = true, private readonly track = DEFAULT_OPTIONS.track) {
    this.tokenKey = `v10club.sala.${room}`;
    this.worker = new Worker(new URL('./net.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (ev: MessageEvent<WorkerOut>) => this.fromWorker(ev.data);
    this.setDirect(direct);
    this.connect();
    // Al cerrar la pestaña no se despide: así una recarga recupera el sitio
  }

  private connect() { this.post({ type: 'connect', url: this.url, netsim: this.netsimSpec }); }

  /** Activa o corta la conexión directa con los demás (el servidor sigue siendo el respaldo). */
  setDirect(on: boolean) {
    if (on === !!this.links || (on && !DirectLinks.available)) return;
    if (!on) { this.links!.close(); this.links = null; this.command({ t: 'direct', ids: [] }); return; }
    this.links = new DirectLinks(() => this.myId, (to, s) => this.command({ t: 'signal', to, ...s }), (from, data) => this.fromPeer(from, data));
    this.links.onChange = (ids) => this.command({ t: 'direct', ids });
    if (this.status === 'online') this.callAll();
  }
  private callAll() { for (const p of this.players.values()) if (!p.bot && p.connected && p.id !== this.myId) void this.links?.call(p.id); }

  /** Estado recibido directamente de otro jugador: solo puede mover su coche y, si es el anfitrión, los que nadie conduce. */
  private fromPeer(from: number, data: ArrayBuffer) {
    this.bytesIn += data.byteLength;
    const s = decodeState(data, this.rx);
    if (!s) return;
    const id = s.id || from, p = this.players.get(id);
    if (id === this.myId || !p || (id !== from && (from !== this.state?.hostId || (!p.bot && p.connected)))) return;
    s.id = id;
    this.bufferOf(id).push(s, this.clock.now());
  }

  private setStatus(s: NetStatus) { this.status = s; this.onStatus?.(); }
  get me(): PlayerInfo | undefined { return this.players.get(this.myId); }
  get isHost() { return !!this.state && this.state.hostId === this.myId; }

  command(m: Exclude<ClientMsg, { t: 'hello' | 'ping' }>) { if (this.status === 'online') this.send(JSON.stringify(m)); }
  /** Sale de la sala a propósito. */
  leave() { this.command({ t: 'bye' }); sessionStorage.removeItem(this.tokenKey); this.setStatus('closed'); this.close(); }

  private post(m: WorkerIn, transfer: Transferable[] = []) { this.worker.postMessage(m, transfer); }

  private send(m: string | ArrayBuffer) {
    this.bytesOut += typeof m === 'string' ? m.length : m.byteLength;
    this.post({ type: 'send', data: m }, typeof m === 'string' ? [] : [m]);
  }

  private fromWorker(m: WorkerOut) {
    switch (m.type) {
      case 'open': this.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, room: this.room, name: this.name, livery: this.livery, token: sessionStorage.getItem(this.tokenKey), track: this.track } satisfies ClientMsg)); break;
      case 'close': {
        if (this.status === 'error' || this.status === 'closed') break;
        const now = performance.now();
        if (this.status !== 'reconnecting') { this.lostAt = now; this.setStatus('reconnecting'); }
        if (now - this.lostAt < GIVE_UP_MS) setTimeout(() => this.connect(), RETRY_MS);
        else { this.error = 'Se ha perdido la conexión con el servidor'; this.setStatus('error'); }
        break;
      }
      case 'clock': this.clock.offset = m.offset; this.clock.rtt = m.rtt; this.clock.synced = m.synced; break;
      case 'tick': this.onTick?.(); break;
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
      this.bufferOf(s.id).push(s, at + this.clock.offset);
      return;
    }
    this.bytesIn += data.length;
    const m = JSON.parse(data) as ServerMsg;
    switch (m.t) {
      case 'welcome': {
        const again = this.myId === m.id;
        // Vuelve pasados los 30 s: entra como alguien nuevo
        if (!again) { for (const p of this.players.values()) this.onLeave?.(p); this.players.clear(); this.buffers.clear(); this.state = null; }
        this.myId = m.id;
        sessionStorage.setItem(this.tokenKey, m.token);
        this.chat = m.chat;
        this.setStatus('online');
        this.apply(m.state);
        if (this.links) { this.command({ t: 'direct', ids: this.links.direct }); this.callAll(); }
        this.onWelcome?.(m.resume, again);
        break;
      }
      case 'room': this.apply(m.state); break;
      case 'chat': this.chat.push(m.line); if (this.chat.length > 50) this.chat.shift(); this.onChat?.(m.line); break;
      case 'signal': void this.links?.onSignal(m.from, m); break;
      case 'takeover': this.onTakeover?.(m.cars); break;
      case 'standings': this.standings = m.rows; break;
      case 'error':
        this.error = { replaced: 'Has abierto esta sala en otra pestaña', full: 'La sala está llena (8 jugadores)', bad_room: 'Código de sala no válido', bad_version: 'Versión distinta: recarga la página' }[m.reason];
        this.setStatus('error');
        this.post({ type: 'close' });
        break;
    }
  }

  /** Sustituye el estado de la sala y avisa de altas y bajas. */
  private apply(st: RoomState) {
    const prev = this.state;
    this.state = st;
    if (prev?.phase !== st.phase) this.standings = [];
    const now = new Set(st.players.map((p) => p.id));
    for (const [id, p] of this.players) if (!now.has(id)) { this.players.delete(id); this.buffers.delete(id); this.onLeave?.(p); }
    for (const p of st.players) {
      const fresh = !this.players.has(p.id);
      this.players.set(p.id, p);
      if (fresh) this.onJoin?.(p);
      if (p.id === this.myId) { this.name = p.name; this.livery = p.livery; }
    }
    this.links?.keep(now);
    this.onState?.(st, prev);
  }

  /** El coche se ha recolocado (volver a pista, parrilla): los rivales deben saltar, no deslizarse. */
  markTeleport() { this.teleports = (this.teleports + 1) & FLAG_TELEPORT_MASK; const x = this.tx.get(0); if (x) x.lastSend = -Infinity; }

  private readonly tx = new Map<number, { s: CarState; lastSend: number }>();

  /**
   * Envía el estado de un coche (como mucho a 60 Hz). `time` en reloj del servidor.
   * `id` 0: el propio. Los que conduce este equipo como anfitrión (bots y ausentes)
   * llevan el suyo, y se dibujan aquí por el mismo camino que los de los demás.
   */
  sendCar(car: Vehicle, time: number, id = 0, teleports = this.teleports): void {
    if (!this.clock.synced) return;
    let x = this.tx.get(id);
    if (!x) this.tx.set(id, (x = { s: newCarState(), lastSend: -Infinity }));
    if (time > x.lastSend && time - x.lastSend < 1000 / STATE_RATE_HZ - 0.5) return;
    x.lastSend = time;
    const s = x.s;
    s.id = id;
    s.seq = (s.seq + 1) & 0xffff;
    s.time = time;
    s.px = car.pos.x; s.py = car.pos.y; s.pz = car.pos.z;
    s.qx = car.quat.x; s.qy = car.quat.y; s.qz = car.quat.z; s.qw = car.quat.w;
    s.vx = car.vel.x; s.vy = car.vel.y; s.vz = car.vel.z;
    s.wx = car.angVel.x; s.wy = car.angVel.y; s.wz = car.angVel.z;
    s.steer = car.telemetry.steer; s.rpm = car.telemetry.rpm; s.gear = car.gear;
    s.throttle = car.telemetry.throttleEff; s.brake = car.telemetry.brake; s.drs = car.drsPos;
    s.flags = (teleports & FLAG_TELEPORT_MASK) | (Math.max(0, COMPOUNDS.indexOf(car.compound)) << FLAG_COMPOUND_SHIFT);
    for (let k = 0; k < 4; k++) { const w = car.wheels[k]; s.comp[k] = w.contact ? w.compression : 0; s.disc[k] = w.discTemp; }
    if (id) this.bufferOf(id).push(s, this.clock.now());
    const data = encodeState(s, this.txBuf.slice(0));
    this.links?.send(data); // aunque se caiga el servidor un momento, los demás siguen viendo el coche
    if (this.status === 'online') this.send(data);
  }

  private bufferOf(id: number) {
    let b = this.buffers.get(id);
    if (!b) { b = new SnapshotBuffer(); this.buffers.set(id, b); }
    return b;
  }

  /** Con la pestaña oculta el navegador deja de dibujar: el hilo de red marca el paso para que la carrera siga. */
  background(on: boolean) { this.post({ type: 'tick', on }); }

  close() { this.links?.close(); this.links = null; this.post({ type: 'close' }); }
}
