import { randomBytes } from 'node:crypto';
import {
  DEFAULT_OPTIONS, LIVERIES, MAX_PLAYERS, Quat, SLOT_COLORS, V3,
  type CarState, type ChatLine, type ClientMsg, type PlayerInfo, type RaceOptions, type ResultRow, type RoomPhase, type RoomState, type ServerMsg,
} from '@v10/shared';
import { Race, gridSpot, type Track } from '@v10/track';

/** Lo que una sala necesita de una conexión. */
export interface Conn { send(m: ServerMsg | Buffer): void; close(): void }

export interface RoomContext {
  track: Track;
  wheels: [number, number][];
  zoneIdeal: number[];
  now(): number;
  log(m: string): void;
  /** Margen para volver tras perder la conexión (ms). */
  reconnectMs: number;
  /** Espera en la parrilla antes de la primera luz (ms). */
  gridMs: number;
}

export interface Member extends PlayerInfo {
  token: string;
  conn: Conn | null;
  lostAt: number;
  last: CarState | null;
  chatAt: number[];
}

const LIGHTS = 5;

/** Una sala: jugadores, anfitrión, opciones, chat y la carrera en curso. El servidor manda en todo. */
export class Room {
  readonly members = new Map<number, Member>();
  phase: RoomPhase = 'lobby';
  hostId = 0;
  options: RaceOptions = structuredClone(DEFAULT_OPTIONS);
  private start: RoomState['start'] = null;
  private results: ResultRow[] | null = null;
  private race: Race | null = null;
  private readonly chat: ChatLine[] = [];
  private lastStandings = 0;
  private overAt = 0;
  private readonly pos = new V3();
  private readonly quat = new Quat();
  /** Nombres de quienes corren (por si se van antes del final). */
  private readonly racers = new Map<number, { name: string; livery: number }>();
  private nextId = 1;

  constructor(readonly code: string, private readonly cx: RoomContext) {}

  get connected() { return [...this.members.values()].filter((m) => m.conn); }

  state(): RoomState {
    const players = [...this.members.values()].map(({ id, name, livery, color, slot, ready, connected, racing }) => ({ id, name, livery, color, slot, ready, connected, racing }));
    return { code: this.code, phase: this.phase, hostId: this.hostId, options: this.options, players, start: this.start, results: this.results };
  }
  private broadcast(m: ServerMsg | Buffer, except?: Member) { for (const o of this.members.values()) if (o !== except) o.conn?.send(m); }
  private changed() { this.broadcast({ t: 'room', state: this.state() }); }

  /** Entra alguien nuevo, o vuelve quien trae su contraseña de sala. null: sala llena. */
  join(conn: Conn, hello: Extract<ClientMsg, { t: 'hello' }>): Member | null {
    let m = hello.token ? [...this.members.values()].find((x) => x.token === hello.token) : undefined;
    if (m) {
      const old = m.conn;
      if (old && old !== conn) { old.send({ t: 'error', reason: 'replaced' }); old.close(); }
      m.conn = conn; m.connected = true;
      this.cx.log(`sala ${this.code}: vuelve ${m.name}`);
    } else {
      if (this.members.size >= MAX_PLAYERS) return null;
      const id = this.nextId;
      do this.nextId = (this.nextId % 200) + 1; while (this.members.has(this.nextId));
      const livery = this.freeLivery(hello.livery);
      m = {
        id, name: this.uniqueName(hello.name || `Piloto ${id}`, id), livery, color: SLOT_COLORS[livery], slot: this.freeSlot(),
        ready: false, connected: true, racing: false, token: randomBytes(12).toString('hex'), conn, lostAt: 0, last: null, chatAt: [],
      };
      this.members.set(id, m);
      this.cx.log(`sala ${this.code}: entra ${m.name} (#${id}), ${this.members.size} jugadores`);
    }
    if (!this.members.get(this.hostId)?.conn) this.hostId = m.id;
    const s = m.last;
    const resume: [number, number, number] | null = this.phase === 'race' && m.racing && s
      ? [s.px, s.pz, Math.atan2(2 * (s.qx * s.qz + s.qw * s.qy), 1 - 2 * (s.qx * s.qx + s.qy * s.qy))] : null;
    conn.send({ t: 'welcome', id: m.id, token: m.token, state: this.state(), chat: this.chat, serverTime: this.cx.now(), resume });
    this.broadcast({ t: 'room', state: this.state() }, m);
    return m;
  }

  /** Se corta la conexión: conserva su sitio 30 s por si vuelve. */
  lost(m: Member, conn: Conn) {
    if (m.conn !== conn) return; // ya había vuelto con otra conexión
    m.conn = null; m.connected = false; m.ready = false; m.lostAt = this.cx.now();
    this.cx.log(`sala ${this.code}: ${m.name} pierde la conexión`);
    this.passHost();
    this.changed();
  }

  private remove(m: Member) {
    this.members.delete(m.id);
    this.race?.retire(m.id);
    this.passHost();
    this.cx.log(`sala ${this.code}: sale ${m.name}, ${this.members.size} jugadores`);
    this.changed();
  }

  /** Si falta el anfitrión, pasa al jugador conectado que lleva más tiempo. */
  private passHost() {
    if (this.members.get(this.hostId)?.conn) return;
    const next = this.connected[0];
    if (next) { this.hostId = next.id; this.cx.log(`sala ${this.code}: ${next.name} es el anfitrión`); }
  }

  private freeSlot() { const used = new Set([...this.members.values()].map((o) => o.slot)); let s = 0; while (used.has(s)) s++; return s; }
  private freeLivery(want: number | null, self?: Member) {
    const used = new Set([...this.members.values()].filter((o) => o !== self).map((o) => o.livery));
    if (want !== null && !used.has(want)) return want;
    return LIVERIES.findIndex((_, i) => !used.has(i));
  }
  private uniqueName(name: string, id: number) {
    const used = new Set([...this.members.values()].filter((o) => o.id !== id).map((o) => o.name.toLowerCase()));
    if (!used.has(name.toLowerCase())) return name;
    let k = 2; while (used.has(`${name} ${k}`.toLowerCase())) k++;
    return `${name.slice(0, 17)} ${k}`;
  }

  handle(m: Member, msg: ClientMsg) {
    const host = m.id === this.hostId;
    switch (msg.t) {
      case 'profile':
        if (this.phase === 'race') return;
        m.name = this.uniqueName(msg.name || m.name, m.id);
        m.livery = this.freeLivery(msg.livery, m) === msg.livery ? msg.livery : m.livery;
        m.color = SLOT_COLORS[m.livery];
        break;
      case 'ready': if (this.phase !== 'lobby') return; m.ready = msg.on; break;
      case 'options': if (!host || this.phase !== 'lobby') return; this.options = msg.options; break;
      case 'chat': {
        const t = this.cx.now();
        m.chatAt = m.chatAt.filter((x) => t - x < 5000);
        if (m.chatAt.length >= 6) return; // 6 mensajes cada 5 s
        m.chatAt.push(t);
        const line = { id: m.id, name: m.name, color: m.color, text: msg.text };
        this.chat.push(line);
        if (this.chat.length > 50) this.chat.shift();
        this.broadcast({ t: 'chat', line });
        return;
      }
      case 'start': if (!host || this.phase !== 'lobby' || this.connected.some((o) => o !== m && !o.ready)) return; this.begin(); break;
      case 'finish': if (!host || this.phase !== 'race') return; this.finish(); break;
      case 'lobby': if (!host || this.phase !== 'results') return; this.toLobby(); break;
      case 'bye': m.conn = null; this.remove(m); return;
      default: return;
    }
    this.changed();
  }

  /** Forma la parrilla (el orden de la carrera anterior, si la hubo) y programa el semáforo. */
  private begin() {
    const t = this.cx.now(), order = new Map((this.results ?? []).map((r, i) => [r.id, i]));
    const list = this.connected.sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99) || a.slot - b.slot);
    this.racers.clear();
    list.forEach((o, i) => { o.slot = i; o.racing = true; o.last = null; this.racers.set(o.id, { name: o.name, livery: o.livery }); });
    let s = list.length;
    for (const o of this.members.values()) if (!list.includes(o)) { o.racing = false; o.slot = s++; }
    const lightsAt = t + this.cx.gridMs, offAt = lightsAt + LIGHTS * 1000 + 400 + Math.random() * 2200;
    this.start = { lightsAt, offAt };
    this.race = new Race(this.cx.track, list.map((o) => ({ id: o.id, s: gridSpot(this.cx.track, o.slot).s })), this.options.laps, offAt / 1000, this.cx.wheels, this.cx.zoneIdeal);
    this.results = null;
    this.overAt = 0;
    this.phase = 'race';
    this.cx.log(`sala ${this.code}: carrera a ${this.options.laps} vueltas con ${list.length} pilotos`);
  }

  private finish() {
    this.results = this.race!.results((id) => this.racers.get(id)!);
    this.race = null; this.start = null;
    this.phase = 'results';
    this.cx.log(`sala ${this.code}: resultado ${this.results.map((r, i) => `${i + 1}. ${r.name}`).join(', ')}`);
  }

  private toLobby() {
    this.phase = 'lobby';
    for (const o of this.members.values()) { o.ready = false; o.racing = false; }
  }

  /** Estado de un coche: se reenvía a los demás y alimenta la carrera. */
  carState(m: Member, s: CarState, raw: Buffer) {
    m.last = s;
    this.broadcast(raw, m);
    if (!this.race || !m.racing || Math.abs(s.time - this.cx.now()) > 3000) return;
    this.pos.set(s.px, s.py, s.pz); this.quat.set(s.qx, s.qy, s.qz, s.qw);
    this.race.update(m.id, this.pos, this.quat, s.time / 1000);
  }

  /** Latido (10 veces por segundo). Devuelve false si la sala se ha quedado vacía. */
  tick(): boolean {
    const t = this.cx.now();
    for (const m of [...this.members.values()]) if (!m.conn && t - m.lostAt > this.cx.reconnectMs) this.remove(m);
    if (this.members.size === 0) return false;
    if (this.race) {
      if (t - this.lastStandings >= 250) { this.lastStandings = t; this.broadcast({ t: 'standings', rows: this.race.standings() }); }
      if (this.race.over(t / 1000)) {
        // Un momento para saborear la llegada antes de la tabla
        this.overAt ||= t;
        if (t - this.overAt > 2500) { this.finish(); this.changed(); }
      }
    }
    return true;
  }
}
