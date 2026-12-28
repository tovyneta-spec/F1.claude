import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer, type WebSocket, type RawData } from 'ws';
import {
  DelayQueue, type NetSimConfig, type PlayerInfo, type ServerMsg,
  parseClientMsg, PROTOCOL_VERSION, ROOM_CODE_RE, MAX_PLAYERS, SLOT_COLORS, STATE_BYTES, MSG_STATE,
} from '@v10/shared';

export interface ServerOptions {
  port: number;
  /** Carpeta con la web compilada (apps/client/dist). Opcional. */
  staticDir?: string;
  /** Simulador de red aplicado a la entrada y a la salida de cada conexión. */
  netsim?: NetSimConfig | null;
  log?: (msg: string) => void;
}

interface Player extends PlayerInfo {
  ws: WebSocket;
  out: DelayQueue<string | Buffer>;
  inq: DelayQueue<{ data: RawData; binary: boolean }>;
  room: Room | null;
  /** Control de ritmo: estados recibidos en la ventana actual. */
  rateCount: number;
  rateWindow: number;
}

interface Room { code: string; players: Map<number, Player> }

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.map': 'application/json', '.wasm': 'application/wasm',
};

export function createGameServer(opts: ServerOptions) {
  const log = opts.log ?? (() => {});
  const rooms = new Map<string, Room>();
  const now = () => Date.now();

  const httpServer = http.createServer((req, res) => {
    if (!opts.staticDir) { res.writeHead(404).end(); return; }
    const url = new URL(req.url ?? '/', 'http://x');
    let file = path.normalize(path.join(opts.staticDir, decodeURIComponent(url.pathname)));
    if (!file.startsWith(path.normalize(opts.staticDir))) { res.writeHead(403).end(); return; }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(opts.staticDir, 'index.html');
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
      res.end(data);
    });
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  httpServer.on('upgrade', (req, socket, head) => {
    if (!req.url?.startsWith('/ws')) { socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws));
  });

  function send(p: Player, msg: ServerMsg | Buffer): void {
    p.out.push(Buffer.isBuffer(msg) ? msg : JSON.stringify(msg));
  }

  function onConnection(ws: WebSocket): void {
    const p: Player = {
      id: 0, name: '', color: 0, slot: -1, ws, room: null, rateCount: 0, rateWindow: now(),
      out: new DelayQueue<string | Buffer>(opts.netsim ?? null, (m) => { if (ws.readyState === ws.OPEN) ws.send(m); }),
      inq: new DelayQueue(opts.netsim ?? null, ({ data, binary }) => handle(p, data, binary)),
    };
    ws.on('message', (data, binary) => p.inq.push({ data, binary }));
    ws.on('close', () => { p.inq.clear(); p.out.clear(); leave(p); });
    ws.on('error', () => ws.close());
  }

  function handle(p: Player, data: RawData, binary: boolean): void {
    if (binary) {
      const buf = Buffer.isBuffer(data) ? data : Buffer.concat(data as Buffer[]);
      if (!p.room || buf.length !== STATE_BYTES || buf[0] !== MSG_STATE) return;
      // Máximo 60 estados por segundo por jugador
      const t = now();
      if (t - p.rateWindow > 1000) { p.rateWindow = t; p.rateCount = 0; }
      if (++p.rateCount > 60) return;
      const out = Buffer.from(buf); // copia: cada destinatario la recibe igual
      out[1] = p.id;
      for (const o of p.room.players.values()) if (o !== p) send(o, out);
      return;
    }
    const msg = parseClientMsg(data.toString());
    if (!msg) return;
    if (msg.t === 'ping') { send(p, { t: 'pong', c: msg.c, s: now() }); return; }
    if (msg.t === 'hello') {
      if (p.room) return;
      if (msg.v !== PROTOCOL_VERSION) { send(p, { t: 'error', reason: 'bad_version' }); return; }
      if (!ROOM_CODE_RE.test(msg.room)) { send(p, { t: 'error', reason: 'bad_room' }); return; }
      let room = rooms.get(msg.room);
      if (!room) { room = { code: msg.room, players: new Map() }; rooms.set(msg.room, room); }
      if (room.players.size >= MAX_PLAYERS) { send(p, { t: 'error', reason: 'full' }); return; }
      const used = new Set([...room.players.values()].map((o) => o.slot));
      let slot = 0; while (used.has(slot)) slot++;
      const ids = new Set(room.players.keys());
      let id = 1; while (ids.has(id)) id++;
      p.id = id; p.slot = slot; p.color = SLOT_COLORS[slot % SLOT_COLORS.length];
      p.name = msg.name.trim() || `Piloto ${id}`;
      p.room = room;
      const info = (o: Player): PlayerInfo => ({ id: o.id, name: o.name, color: o.color, slot: o.slot });
      send(p, { t: 'welcome', id, slot, room: room.code, players: [...room.players.values()].map(info), serverTime: now() });
      for (const o of room.players.values()) send(o, { t: 'join', player: info(p) });
      room.players.set(id, p);
      log(`sala ${room.code}: entra ${p.name} (#${id}, puesto ${slot + 1}), ${room.players.size} jugadores`);
    }
  }

  function leave(p: Player): void {
    const room = p.room;
    if (!room) return;
    room.players.delete(p.id);
    p.room = null;
    for (const o of room.players.values()) send(o, { t: 'leave', id: p.id });
    log(`sala ${room.code}: sale ${p.name}, ${room.players.size} jugadores`);
    if (room.players.size === 0) rooms.delete(room.code);
  }

  return {
    rooms,
    listen(): Promise<number> {
      return new Promise((resolve) => httpServer.listen(opts.port, () => {
        const a = httpServer.address();
        resolve(typeof a === 'object' && a ? a.port : opts.port);
      }));
    },
    close(): Promise<void> {
      for (const c of wss.clients) c.terminate();
      return new Promise((resolve) => { wss.close(); httpServer.close(() => resolve()); });
    },
  };
}
