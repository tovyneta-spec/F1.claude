import { randomBytes } from 'node:crypto';
import {
  BACKUP_EVERY, BOT_ID, BOTS, DEFAULT_OPTIONS, LIVERIES, MAX_CARS, MAX_PLAYERS, Quat, SLOT_COLORS, V3,
  type CarState, type Handover, type ChatLine, type ClientMsg, type PlayerInfo, type RaceOptions, type ResultRow, type RoomPhase, type RoomState, type ServerMsg,
} from '@v10/shared';
import { Race, gridSpot, type Track } from '@v10/track';

/** Circuito y tiempo ideal de sus atajos vigilados. */
export interface Course { track: Track; zoneIdeal: number[] }

/** Lo que una sala necesita de una conexión. */
export interface Conn { send(m: ServerMsg | Buffer): void; close(): void }

export interface RoomContext {
  /** Circuito por su identificador (se construye la primera vez); null si no existe. */
  course(id: string): Course | null;
  wheels: [number, number][];
  now(): number;
  log(m: string): void;
  /** Margen para volver tras perder la conexión (ms). */
  reconnectMs: number;
  /** Espera en la parrilla antes de la primera luz (ms). */
  gridMs: number;
  random(): number;
}

export interface Member extends PlayerInfo {
  token: string;
  conn: Conn | null;
  lostAt: number;
  /** Un bot ha llevado su coche desde que perdió la conexión. */
  driven: boolean;
  /** Circuito que tiene cargado. */
  track: string;
  /** Jugadores de los que ya recibe directamente. */
  direct: Set<number>;
  chatAt: number[];
}

const LIGHTS = 5;

interface Car { last: CarState | null; full: number[] | null }

/** Una sala: jugadores, anfitrión, opciones, chat y la carrera en curso. El servidor manda en todo. */
export class Room {
  readonly members = new Map<number, Member>();
  /** Los bots de la próxima carrera (o de la que está en marcha). */
  private bots: PlayerInfo[] = [];
  /** Último estado de cada coche en carrera, para los relevos. */
  private readonly cars = new Map<number, Car>();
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

  constructor(readonly code: string, private readonly cx: RoomContext, track = DEFAULT_OPTIONS.track) { if (cx.course(track)) this.options.track = track; }

  get connected() { return [...this.members.values()].filter((m) => m.conn); }

  state(): RoomState {
    const players = [...this.members.values()].map(({ id, name, livery, color, slot, ready, connected, racing }) => ({ id, name, livery, color, slot, ready, connected, racing, loading: this.loading(this.members.get(id)!), bot: false }));
    players.push(...this.bots);
    return { code: this.code, phase: this.phase, hostId: this.hostId, options: this.options, players, start: this.start, results: this.results };
  }
  /** Le falta cargar el circuito elegido (su página se está recargando). */
  private loading(m: Member) { return m.track !== this.options.track; }
  private broadcast(m: ServerMsg | Buffer, except?: Member) { for (const o of this.members.values()) if (o !== except) o.conn?.send(m); }
  private changed() { this.syncBots(); this.broadcast({ t: 'room', state: this.state() }); }

  /** Entra alguien nuevo, o vuelve quien trae su contraseña de sala. null: sala llena. */
  join(conn: Conn, hello: Extract<ClientMsg, { t: 'hello' }>): Member | null {
    let m = hello.token ? [...this.members.values()].find((x) => x.token === hello.token) : undefined;
    if (m) {
      const old = m.conn;
      if (old && old !== conn) { old.send({ t: 'error', reason: 'replaced' }); old.close(); }
      m.conn = conn; m.connected = true; m.direct.clear(); m.track = hello.track;
      this.cx.log(`sala ${this.code}: vuelve ${m.name}`);
    } else {
      if (this.members.size >= MAX_PLAYERS) return null;
      const id = this.nextId;
      do this.nextId = (this.nextId % 200) + 1; while (this.members.has(this.nextId));
      const livery = this.freeLivery(hello.livery);
      m = {
        id, name: this.uniqueName(hello.name || `Piloto ${id}`, id), livery, color: SLOT_COLORS[livery], slot: this.freeSlot(),
        ready: false, connected: true, racing: false, token: randomBytes(12).toString('hex'), conn, lostAt: 0, driven: false, bot: false, loading: false, track: hello.track, direct: new Set(), chatAt: [],
      };
      this.members.set(id, m);
      this.cx.log(`sala ${this.code}: entra ${m.name} (#${id}), ${this.members.size} jugadores`);
    }
    this.passHost();
    this.syncBots();
    const car = this.phase === 'race' && m.racing ? this.cars.get(m.id) : undefined;
    // Si en su ausencia ha llegado algún estado, lo conducía un bot en el equipo del anfitrión
    const resume = car?.last ? { id: m.id, state: car.last, full: car.full, driven: m.lostAt > 0 && m.driven } : null;
    conn.send({ t: 'welcome', id: m.id, token: m.token, state: this.state(), chat: this.chat, serverTime: this.cx.now(), resume });
    this.broadcast({ t: 'room', state: this.state() }, m);
    if (m.id === this.hostId) this.handover(this.orphans());
    return m;
  }

  /** Se corta la conexión: conserva su sitio 30 s por si vuelve. */
  lost(m: Member, conn: Conn) {
    if (m.conn !== conn) return; // ya había vuelto con otra conexión
    m.conn = null; m.connected = false; m.ready = false; m.lostAt = this.cx.now();
    this.cx.log(`sala ${this.code}: ${m.name} pierde la conexión`);
    m.driven = false;
    const before = this.hostId;
    this.passHost();
    this.changed();
    this.handover(this.hostId !== before ? this.orphans() : this.phase === 'race' && m.racing ? [m.id] : []);
  }

  /** Coches en carrera que no lleva nadie en su propio equipo: bots y ausentes. */
  private orphans(): number[] {
    if (this.phase !== 'race') return [];
    return [...this.bots.map((b) => b.id), ...[...this.members.values()].filter((m) => m.racing && !m.conn).map((m) => m.id)];
  }
  /** El anfitrión pasa a conducir estos coches desde su último estado. */
  private handover(ids: number[]) {
    if (!ids.length) return;
    const cars: Handover[] = ids.map((id) => ({ id, state: this.cars.get(id)?.last ?? null, full: this.cars.get(id)?.full ?? null }));
    this.members.get(this.hostId)?.conn?.send({ t: 'takeover', cars });
  }

  /** En la sala de espera, los bots se ajustan a los jugadores: 10 coches como mucho y decoraciones libres. */
  private syncBots() {
    if (this.phase !== 'lobby') return;
    const humans = [...this.members.values()], used = new Set(humans.map((m) => m.livery));
    const n = Math.min(this.options.bots, MAX_CARS - humans.length);
    const free = LIVERIES.map((_, i) => i).filter((i) => !used.has(i)).slice(0, n);
    this.bots = free.map((livery, k) => ({ id: BOT_ID + livery, name: BOTS[livery].name, livery, color: SLOT_COLORS[livery], slot: humans.length + k, ready: true, connected: true, racing: false, loading: false, bot: true }));
  }

  private remove(m: Member) {
    const before = this.hostId;
    this.members.delete(m.id);
    this.race?.retire(m.id);
    this.passHost();
    this.cx.log(`sala ${this.code}: sale ${m.name}, ${this.members.size} jugadores`);
    this.changed();
    if (this.hostId !== before) this.handover(this.orphans());
  }

  /** Si falta el anfitrión, pasa al jugador conectado que lleva más tiempo. */
  private passHost() {
    const host = this.members.get(this.hostId);
    // Recargar por un cambio de circuito no le quita el puesto al anfitrión
    if (host?.conn || (host && this.phase === 'lobby' && this.loading(host))) return;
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
      case 'options':
        if (!host || this.phase !== 'lobby' || !this.cx.course(msg.options.track)) return;
        if (msg.options.track !== this.options.track) { this.cx.log(`sala ${this.code}: circuito ${msg.options.track}`); for (const o of this.members.values()) o.ready = false; }
        this.options = msg.options;
        break;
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
      case 'start': if (!host || this.phase !== 'lobby' || this.connected.some((o) => o !== m && !o.ready) || [...this.members.values()].some((o) => this.loading(o))) return; this.begin(); break;
      case 'finish': if (!host || this.phase !== 'race') return; this.finish(); break;
      case 'lobby': if (!host || this.phase !== 'results') return; this.toLobby(); break;
      case 'full': for (const c of msg.cars) if (this.controls(m, c.id)) { const k = this.cars.get(c.id); if (k) k.full = c.data; } return;
      case 'signal': { const o = this.members.get(msg.to); if (o !== m) o?.conn?.send({ t: 'signal', from: m.id, kind: msg.kind, sdp: msg.sdp }); return; }
      case 'direct': m.direct = new Set(msg.ids); return;
      case 'bye': m.conn = null; this.remove(m); return;
      default: return;
    }
    this.changed();
  }

  /** Forma la parrilla (el orden de la carrera anterior, si la hubo) y programa el semáforo. */
  private begin() {
    const t = this.cx.now(), order = new Map((this.results ?? []).map((r, i) => [r.id, i]));
    this.syncBots();
    // Parrilla: orden de la carrera anterior; la primera vez, por llegada, o por sorteo si hay bots
    const luck = new Map([...this.members.keys(), ...this.bots.map((b) => b.id)].map((id) => [id, this.bots.length ? this.cx.random() : 0]));
    const list = [...this.connected, ...this.bots].sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99) || luck.get(a.id)! - luck.get(b.id)! || a.slot - b.slot);
    this.racers.clear(); this.cars.clear();
    list.forEach((o, i) => { o.slot = i; o.racing = true; this.cars.set(o.id, { last: null, full: null }); this.racers.set(o.id, { name: o.name, livery: o.livery }); });
    let s = list.length;
    for (const o of this.members.values()) if (!list.includes(o as PlayerInfo)) { o.racing = false; o.slot = s++; }
    const lightsAt = t + this.cx.gridMs, offAt = lightsAt + LIGHTS * 1000 + 400 + Math.random() * 2200;
    this.start = { lightsAt, offAt };
    const { track, zoneIdeal } = this.cx.course(this.options.track)!;
    this.race = new Race(track, list.map((o) => ({ id: o.id, s: gridSpot(track, o.slot).s })), this.options.laps, offAt / 1000, this.cx.wheels, zoneIdeal);
    this.results = null;
    this.overAt = 0;
    this.phase = 'race';
    this.cx.log(`sala ${this.code}: carrera a ${this.options.laps} vueltas con ${list.length} pilotos (${this.bots.length} bots)`);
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
    this.syncBots();
  }

  /** ¿Puede este jugador mover el coche `id`? */
  private controls(m: Member, id: number): boolean {
    if (id === m.id) return true;
    if (m.id !== this.hostId || this.phase !== 'race') return false;
    if (this.bots.some((b) => b.id === id)) return true;
    const o = this.members.get(id);
    return !!o && o.racing && !o.conn;
  }

  /** Estado de un coche: se reenvía a los demás y alimenta la carrera. */
  carState(m: Member, s: CarState, raw: Buffer) {
    // 0: el coche propio. El anfitrión envía además los de los bots y los ausentes
    const id = s.id || m.id;
    if (!this.controls(m, id)) return;
    raw[1] = s.id = id;
    const absent = id !== m.id ? this.members.get(id) : undefined;
    if (absent) absent.driven = true;
    const car = this.cars.get(id);
    if (car) car.last = s;
    // A quien ya lo recibe directo del otro jugador le basta con un respaldo
    for (const o of this.members.values()) if (o !== m && !(o.direct.has(m.id) && s.seq % BACKUP_EVERY)) o.conn?.send(raw);
    if (!this.race?.has(id) || Math.abs(s.time - this.cx.now()) > 3000) return;
    this.pos.set(s.px, s.py, s.pz); this.quat.set(s.qx, s.qy, s.qz, s.qw);
    this.race.update(id, this.pos, this.quat, s.time / 1000);
  }

  /** Latido (10 veces por segundo). Devuelve false si la sala se ha quedado vacía. */
  tick(): boolean {
    const t = this.cx.now();
    for (const m of [...this.members.values()]) if (!m.conn && t - m.lostAt > this.cx.reconnectMs * (this.loading(m) ? 2 : 1)) this.remove(m);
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
