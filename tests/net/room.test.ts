/** Sala completa contra el servidor real: opciones, chat, semáforo, carrera, reconexión y relevo de anfitrión. */
import { afterAll, beforeAll, expect, test } from 'vitest';
import WebSocket from 'ws';
import { createTestTrack, gridSpot } from '@v10/track';
import { DEFAULT_OPTIONS, encodeState, newCarState, PROTOCOL_VERSION, type RoomState, type ServerMsg, type Standing } from '@v10/shared';
import { createGameServer } from '../../apps/server/src/server';

const track = createTestTrack();
let server: ReturnType<typeof createGameServer>, port = 0;
beforeAll(async () => { server = createGameServer({ port: 0, track, reconnectMs: 1500, gridMs: 200 }); port = await server.listen(); });
afterAll(() => server.close());
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Client {
  ws!: WebSocket; id = 0; token = ''; state!: RoomState; rows: Standing[] = []; chat: string[] = []; resume: any = null; takeover: number[] = []; cars: any[] = []; error = '';
  private timer: ReturnType<typeof setInterval> | null = null;
  constructor(readonly name: string) {}
  async join(token: string | null = null) {
    this.id = 0;
    this.ws = new WebSocket(`ws://localhost:${port}/ws`);
    this.ws.on('message', (d, bin) => {
      if (bin) return;
      const m = JSON.parse(d.toString()) as ServerMsg;
      if (m.t === 'welcome') { this.id = m.id; this.token = m.token; this.state = m.state; this.resume = m.resume; }
      if (m.t === 'takeover') { this.cars = m.cars; this.takeover = m.cars.map((c) => c.id); }
      if (m.t === 'room') this.state = m.state;
      if (m.t === 'standings') this.rows = m.rows;
      if (m.t === 'chat') this.chat.push(`${m.line.name}: ${m.line.text}`);
      if (m.t === 'error') this.error = m.reason;
    });
    await new Promise<void>((r) => this.ws.once('open', () => r()));
    this.send({ t: 'hello', v: PROTOCOL_VERSION, room: 'CARRE', name: this.name, livery: 3, token, track: 'sierra' });
    await until(() => this.id > 0);
  }
  send(o: unknown) { this.ws.send(JSON.stringify(o)); }
  /** Avanza por el eje de la pista a velocidad constante desde el apagado. */
  drive(v: number) {
    const s0 = gridSpot(track, this.state.players.find((p) => p.id === this.id)!.slot).s, s = newCarState();
    this.timer = setInterval(() => {
      const t = Date.now(), off = this.state.start?.offAt ?? Infinity;
      const p = track.pointAt((s0 + Math.max(0, ((t - off) / 1000) * v)) % track.length);
      s.time = t; s.px = p.pos.x; s.py = p.pos.y; s.pz = p.pos.z; s.qy = Math.sin(p.yaw / 2); s.qw = Math.cos(p.yaw / 2);
      if (this.ws.readyState === WebSocket.OPEN) this.ws.send(Buffer.from(encodeState(s)));
    }, 33);
  }
  stop() { if (this.timer) clearInterval(this.timer); }
}
async function until(f: () => boolean, ms = 40000) { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error('no llega: ' + f); await sleep(10); } }

test('de la sala a los resultados, con reconexión y relevo de anfitrión', async () => {
  const [ana, bea, caro] = ['Ana', 'Bea', 'Caro'].map((n) => new Client(n));
  await ana.join(); await bea.join(); await caro.join();
  await until(() => ana.state.players.length === 3);
  expect(new Set(ana.state.players.map((p) => p.livery)).size).toBe(3); // todas pedían la 3: no se repite

  // Solo manda el anfitrión, y no empieza hasta que todos están listos
  bea.send({ t: 'options', options: { ...DEFAULT_OPTIONS, track: 'sierra', laps: 9 } });
  ana.send({ t: 'options', options: { ...DEFAULT_OPTIONS, track: 'sierra', laps: 1 } });
  await until(() => caro.state.options.laps === 1);
  ana.send({ t: 'start' }); await sleep(100);
  expect(ana.state.phase).toBe('lobby');
  bea.send({ t: 'chat', text: '¡Hola! <b>' }); await until(() => caro.chat.length === 1);
  expect(caro.chat[0]).toBe('Bea: ¡Hola! <b>');
  bea.send({ t: 'ready', on: true }); caro.send({ t: 'ready', on: true });
  await until(() => ana.state.players.filter((p) => p.ready).length === 2);
  ana.send({ t: 'start' });
  await until(() => caro.state.phase === 'race');
  expect(caro.state.start!.offAt - caro.state.start!.lightsAt).toBeGreaterThan(5000);

  // Bea va más rápida que Ana; Caro pierde la conexión y vuelve
  ana.drive(92); bea.drive(98); caro.drive(88);
  await until(() => Date.now() > ana.state.start!.offAt + 2500);
  caro.ws.terminate();
  await until(() => !ana.state.players[2].connected);
  await caro.join(caro.token);
  expect(caro.resume).not.toBeNull();
  await until(() => ana.state.players[2].connected && ana.state.players[2].racing);
  await until(() => ana.rows[0]?.id === bea.id);
  expect(ana.rows.map((r) => r.id)).toEqual([bea.id, ana.id, caro.id]);
  expect(ana.rows[1].gap!).toBeGreaterThan(0);

  // Quien llega a mitad de carrera mira
  const dani = new Client('Dani'); await dani.join();
  expect(dani.state.players.find((p) => p.id === dani.id)!.racing).toBe(false);

  // La anfitriona se va del todo: releva Bea y Ana queda como retirada
  await until(() => ana.rows.every((r) => r.gap === null || r.gap > 0.05));
  ana.stop(); ana.send({ t: 'bye' });
  await until(() => bea.state.hostId === bea.id);
  await until(() => bea.state.phase === 'results', 60000);
  const res = bea.state.results!;
  expect(res.map((r) => r.name)).toEqual(['Bea', 'Caro', 'Ana']);
  const s0 = gridSpot(track, 1).s, dist = s0 > track.length / 2 ? 2 * track.length - s0 : track.length - s0;
  expect(res[0].time!).toBeCloseTo(dist / 98, 1);
  expect(res[2].time).toBeNull();

  bea.send({ t: 'lobby' });
  await until(() => dani.state.phase === 'lobby');
  for (const c of [bea, caro, dani]) { c.stop(); c.ws.close(); }
  await sleep(2200);
  expect(server.rooms.size).toBe(0);
}, 120000);

test('bots: relleno hasta 10 coches, solo los mueve el anfitrión, y relevo con el coche del ausente', async () => {
  const [ana, bea] = ['Ana', 'Bea'].map((n) => new Client(n));
  await ana.join(); await bea.join();
  ana.send({ t: 'options', options: { ...DEFAULT_OPTIONS, track: 'sierra', laps: 1, bots: 9, difficulty: 'dificil' } });
  await until(() => bea.state.options.bots === 9);
  const bots = bea.state.players.filter((p) => p.bot);
  expect(bots.length).toBe(8); // 2 jugadores + 8 bots = 10
  expect(new Set(bea.state.players.map((p) => p.livery)).size).toBe(10);
  bea.send({ t: 'ready', on: true }); await until(() => ana.state.players.some((p) => p.ready && !p.bot));
  ana.send({ t: 'start' }); await until(() => bea.state.phase === 'race');
  expect(new Set(bea.state.players.map((p) => p.slot)).size).toBe(10);
  const move = (c: Client, id: number, x: number) => { const s = newCarState(); s.id = id; s.time = Date.now(); s.px = x; c.ws.send(Buffer.from(encodeState(s))); };
  const full = Array.from({ length: 13 }, (_, i) => i);
  ana.send({ t: 'full', cars: [{ id: bots[0].id, data: full }, { id: bea.id, data: full }] });
  move(ana, bots[0].id, 111); move(ana, 0, 222); await sleep(80);
  move(bea, bots[0].id, 999); move(bea, ana.id, 999); await sleep(80); // no es la anfitriona: se ignora
  ana.ws.terminate();
  await until(() => bea.takeover.length === 9);
  expect(bea.state.hostId).toBe(bea.id);
  expect([...bea.takeover].sort()).toEqual([...bots.map((b) => b.id), ana.id].sort());
  const car = (id: number) => bea.cars.find((c) => c.id === id);
  expect(car(bots[0].id).state.px).toBe(111); expect(car(bots[0].id).full).toEqual(full);
  expect(car(ana.id).state.px).toBe(222); expect(car(ana.id).full).toBeNull();
  // Bea conduce el coche de Ana; al volver, Ana lo recupera donde está
  move(bea, ana.id, 333); await sleep(80);
  await ana.join(ana.token);
  expect(ana.resume).toMatchObject({ driven: true, state: { px: 333 } });
  expect(ana.takeover).toEqual([]); // la anfitriona sigue siendo Bea
  for (const c of [ana, bea]) { c.send({ t: 'bye' }); await sleep(50); c.ws.close(); }
}, 40000);
