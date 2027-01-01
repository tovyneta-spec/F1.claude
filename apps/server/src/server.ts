import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { WebSocketServer, type WebSocket, type RawData } from 'ws';
import { DelayQueue, type NetSimConfig, type ServerMsg, parseClientMsg, decodeState, PROTOCOL_VERSION, ROOM_CODE_RE, STATE_BYTES, MSG_STATE } from '@v10/shared';
import { computeRacingLine, computeSpeedProfile, createCircuit, cutZoneIdealTimes, TRACK_IDS, DEFAULT_TRACK, zoneTimes, type Track } from '@v10/track';
import { carConfig } from '../../../config/car.config';
import { Room, type Conn, type Member, type RoomContext, type Course } from './room';

export interface ServerOptions {
  port: number;
  /** Carpeta con la web compilada (apps/client/dist). Opcional. */
  staticDir?: string;
  /** Simulador de red aplicado a la entrada y a la salida de cada conexión. */
  netsim?: NetSimConfig | null;
  log?: (msg: string) => void;
  /** Circuito (por defecto, Sierra 125) y tiempos; los tests los acortan. */
  track?: Track;
  /** Prepara todos los circuitos poco a poco tras arrancar, sin molestar a una carrera en marcha. */
  warm?: boolean;
  reconnectMs?: number;
  gridMs?: number;
}

/** Sin respuesta a dos latidos seguidos, la conexión se da por perdida. */
const HEARTBEAT_MS = 2500;

interface Session extends Conn {
  ws: WebSocket;
  alive: boolean;
  room: Room | null;
  member: Member | null;
  out: DelayQueue<string | Buffer>;
  inq: DelayQueue<{ data: RawData; binary: boolean }>;
  /** Control de ritmo: estados y mensajes recibidos en la ventana actual. */
  states: number;
  msgs: number;
  window: number;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.map': 'application/json', '.wasm': 'application/wasm',
};

export function createGameServer(opts: ServerOptions) {
  const log = opts.log ?? (() => {});
  const rooms = new Map<string, Room>();
  const now = () => Date.now();
  // Los circuitos se construyen la primera vez que alguien los elige y se quedan en memoria
  const courses = new Map<string, Course>();
  function course(id: string): Course | null {
    let c = courses.get(id);
    if (!c && TRACK_IDS.includes(id)) {
      const track = (id === 'sierra' && opts.track) || createCircuit(id);
      const line = zoneTimes(id) ? null : computeRacingLine(track);
      c = { track, zoneIdeal: line ? cutZoneIdealTimes(track, computeSpeedProfile(track, carConfig, 0.92, line), line.ds) : zoneTimes(id)! };
      courses.set(id, c);
    }
    return c ?? null;
  }
  course(opts.track ? 'sierra' : DEFAULT_TRACK);
  const a = carConfig.wheelbase * (1 - carConfig.frontWeight), b = carConfig.wheelbase * carConfig.frontWeight;
  const cx: RoomContext = {
    course, log, now,
    wheels: [[carConfig.trackFront / 2, a], [-carConfig.trackFront / 2, a], [carConfig.trackRear / 2, -b], [-carConfig.trackRear / 2, -b]],
    reconnectMs: opts.reconnectMs ?? 30000,
    gridMs: opts.gridMs ?? 4000,
    random: Math.random,
  };

  // La web compilada se lee una vez y se sirve de memoria, comprimida
  const files = new Map<string, { type: string; raw: Buffer; br: Buffer | null; gz: Buffer | null }>();
  const root = opts.staticDir;
  if (root) for (const name of fs.readdirSync(root, { recursive: true }) as string[]) {
    const full = path.join(root, name);
    if (!fs.statSync(full).isFile()) continue;
    const raw = fs.readFileSync(full), ext = path.extname(name), text = /\.(html|js|css|json|svg)$/.test(ext);
    files.set('/' + name.split(path.sep).join('/'), {
      type: MIME[ext] ?? 'application/octet-stream', raw,
      br: text ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }) : null,
      gz: text ? zlib.gzipSync(raw) : null,
    });
  }
  const httpServer = http.createServer((req, res) => {
    let name = '/';
    try { name = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { /* dirección rota: la portada */ }
    // El circuito de una sala, para que el navegador cargue directamente el suyo
    const ask = /^\/api\/sala\/([A-Z]{5})$/.exec(name);
    if (ask) { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ track: rooms.get(ask[1])?.options.track ?? null })); return; }
    const asset = name.startsWith('/assets/');
    // Una ruta que no existe es la aplicación; un archivo con huella que falta, un 404
    const f = files.get(name) ?? (asset ? undefined : files.get('/index.html'));
    if (!f || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(404).end(); return; }
    const accept = String(req.headers['accept-encoding'] ?? ''), enc = f.br && /\bbr\b/.test(accept) ? 'br' : f.gz && /\bgzip\b/.test(accept) ? 'gzip' : null;
    const body = enc === 'br' ? f.br! : enc === 'gzip' ? f.gz! : f.raw;
    res.writeHead(200, {
      'Content-Type': f.type, 'Content-Length': body.length, Vary: 'Accept-Encoding', 'X-Content-Type-Options': 'nosniff',
      // Los archivos de assets/ llevan una huella en el nombre: no cambian nunca
      'Cache-Control': asset ? 'public, max-age=31536000, immutable' : 'no-cache',
      ...(enc ? { 'Content-Encoding': enc } : {}),
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 16384 });
  httpServer.on('upgrade', (req, socket, head) => {
    if (!req.url?.startsWith('/ws')) { socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws));
  });

  const sessions = new Set<Session>();

  function onConnection(ws: WebSocket): void {
    const p: Session = {
      ws, alive: true, room: null, member: null, states: 0, msgs: 0, window: now(),
      out: new DelayQueue<string | Buffer>(opts.netsim ?? null, (m) => { if (ws.readyState === ws.OPEN) ws.send(m); }),
      inq: new DelayQueue(opts.netsim ?? null, ({ data, binary }) => handle(p, data, binary)),
      send(m: ServerMsg | Buffer) { p.out.push(Buffer.isBuffer(m) ? m : JSON.stringify(m)); },
      // Con margen para que salga lo que quede en la cola
      close() { p.room = p.member = null; setTimeout(() => ws.close(), 500); },
    };
    sessions.add(p);
    ws.on('message', (data, binary) => { p.alive = true; p.inq.push({ data, binary }); });
    ws.on('pong', () => { p.alive = true; });
    ws.on('close', () => { p.inq.clear(); p.out.clear(); sessions.delete(p); if (p.room && p.member) p.room.lost(p.member, p); p.room = p.member = null; });
    ws.on('error', () => ws.close());
  }

  function handle(p: Session, data: RawData, binary: boolean): void {
    // Máximo por segundo y jugador: 60 estados por coche (el anfitrión lleva hasta 10 más) y 30 mensajes
    const t = now();
    if (t - p.window > 1000) { p.window = t; p.states = p.msgs = 0; }
    if (binary) {
      const buf = Buffer.isBuffer(data) ? data : Buffer.concat(data as Buffer[]);
      if (!p.room || !p.member || buf.length !== STATE_BYTES || buf[0] !== MSG_STATE || ++p.states > 60 * 11) return;
      const out = Buffer.from(buf);
      const s = decodeState(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer);
      if (s) p.room.carState(p.member, s, out);
      return;
    }
    if (++p.msgs > 30) return;
    const msg = parseClientMsg(data.toString());
    if (!msg) return;
    if (msg.t === 'ping') { p.send({ t: 'pong', c: msg.c, s: now() }); return; }
    if (msg.t === 'hello') {
      if (p.room) return;
      if (msg.v !== PROTOCOL_VERSION) { p.send({ t: 'error', reason: 'bad_version' }); return; }
      if (!ROOM_CODE_RE.test(msg.room)) { p.send({ t: 'error', reason: 'bad_room' }); return; }
      let room = rooms.get(msg.room);
      if (!room) { room = new Room(msg.room, cx, msg.track); rooms.set(msg.room, room); }
      const m = room.join(p, msg);
      if (!m) { p.send({ t: 'error', reason: 'full' }); return; }
      p.room = room; p.member = m;
      return;
    }
    if (p.room && p.member) p.room.handle(p.member, msg);
  }

  const ticker = setInterval(() => { for (const [code, r] of rooms) if (!r.tick()) rooms.delete(code); }, 100);
  const heart = setInterval(() => { for (const p of sessions) { if (!p.alive) p.ws.terminate(); else { p.alive = false; p.ws.ping(); } } }, HEARTBEAT_MS);

  // Construir un circuito ocupa al servidor unas décimas: mejor hecho antes de que alguien lo elija
  const pending = opts.warm ? TRACK_IDS.filter((id) => id !== DEFAULT_TRACK) : [];
  const warmer = pending.length ? setInterval(() => {
    if ([...rooms.values()].some((r) => r.phase === 'race')) return;
    course(pending.pop()!);
    if (!pending.length) clearInterval(warmer!);
  }, 2000) : null;

  return {
    rooms,
    listen(): Promise<number> {
      return new Promise((resolve) => httpServer.listen(opts.port, () => {
        const a = httpServer.address();
        resolve(typeof a === 'object' && a ? a.port : opts.port);
      }));
    },
    close(): Promise<void> {
      if (warmer) clearInterval(warmer);
      clearInterval(ticker); clearInterval(heart);
      for (const c of wss.clients) c.terminate();
      return new Promise((resolve) => { wss.close(); httpServer.close(() => resolve()); });
    },
  };
}
