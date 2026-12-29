/**
 * Servidor real (WebSocket) con el simulador de red: 50 ms por sentido en el
 * servidor, ±10 ms y un 2 % de paquetes retrasados 200 ms → 100 ms de un
 * cliente a otro y 100 ms de ping.
 */
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import WebSocket from 'ws';
import { createGameServer } from '../../apps/server/src/server';
import { encodeState, decodeState, newCarState, PROTOCOL_VERSION, MAX_PLAYERS, type ServerMsg } from '@v10/shared';

let server: ReturnType<typeof createGameServer>;
let port = 0;
beforeAll(async () => {
  server = createGameServer({ port: 0, netsim: { latencyMs: 50, jitterMs: 10, delayedPct: 2, delayedExtraMs: 200 } });
  port = await server.listen();
});
afterAll(() => server.close());

class Client {
  ws: WebSocket;
  msgs: ServerMsg[] = [];
  states: { id: number; seq: number; time: number; arrived: number }[] = [];
  constructor() {
    this.ws = new WebSocket(`ws://localhost:${port}/ws`);
    this.ws.on('message', (data, binary) => {
      if (binary) {
        const b = data as Buffer;
        const s = decodeState(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
        if (s) this.states.push({ id: s.id, seq: s.seq, time: s.time, arrived: Date.now() });
      } else this.msgs.push(JSON.parse(data.toString()));
    });
  }
  open() { return new Promise<void>((r) => this.ws.once('open', () => r())); }
  send(o: unknown) { this.ws.send(JSON.stringify(o)); }
  async waitFor<T extends ServerMsg['t']>(t: T, ms = 3000): Promise<Extract<ServerMsg, { t: T }>> {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const m = this.msgs.find((x) => x.t === t);
      if (m) { this.msgs.splice(this.msgs.indexOf(m), 1); return m as Extract<ServerMsg, { t: T }>; }
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error(`sin mensaje ${t}`);
  }
  close() { this.ws.close(); }
}

describe('servidor de juego', () => {
  test('dos jugadores: entrada, reloj, reenvío ordenado de estados y salida', async () => {
    const a = new Client(), b = new Client();
    await Promise.all([a.open(), b.open()]);
    a.send({ t: 'hello', v: PROTOCOL_VERSION, room: 'PRUEB', name: 'Ana', livery: null, token: null });
    const wa = await a.waitFor('welcome');
    b.send({ t: 'hello', v: PROTOCOL_VERSION, room: 'PRUEB', name: 'Bea' });
    const wb = await b.waitFor('welcome');
    expect(wa.state.hostId).toBe(wa.id);
    expect(wb.state.players.map((p) => [p.name, p.slot])).toEqual([['Ana', 0], ['Bea', 1]]);
    expect((await a.waitFor('room')).state.players[1]).toMatchObject({ id: wb.id, name: 'Bea', slot: 1, connected: true });

    // Ping: ~100 ms de ida y vuelta
    const rtts: number[] = [];
    for (let i = 0; i < 10; i++) {
      const c = Date.now(); a.send({ t: 'ping', c });
      const p = await a.waitFor('pong');
      rtts.push(Date.now() - p.c);
      expect(p.s).toBeGreaterThanOrEqual(c);
    }
    rtts.sort((x, y) => x - y);
    expect(rtts[5]).toBeGreaterThan(85);
    expect(rtts[5]).toBeLessThan(160);

    // A envía 90 estados a 30 Hz; B los recibe todos, en orden y con el id de A
    const s = newCarState();
    s.id = 99; s.time = Date.now();
    a.ws.send(Buffer.from(encodeState(s))); // mover un coche ajeno: se descarta
    s.id = 0; // el propio: el id lo pone el servidor
    for (let i = 0; i < 90; i++) {
      s.seq = i; s.time = Date.now();
      a.ws.send(Buffer.from(encodeState(s)));
      await new Promise((r) => setTimeout(r, 1000 / 30));
    }
    await new Promise((r) => setTimeout(r, 700));
    expect(b.states.length).toBe(90);
    expect(b.states.every((x, k) => x.seq === k && x.id === wa.id)).toBe(true);
    expect(a.states.length).toBe(0); // no se reenvía a uno mismo
    const lat = b.states.map((x) => x.arrived - x.time).sort((x, y) => x - y);
    console.log(`Servidor: ping mediano ${rtts[5]} ms · latencia de estados A→B mediana ${lat[45]} ms, máx ${lat[89]} ms`);
    expect(lat[45]).toBeGreaterThan(85);
    expect(lat[45]).toBeLessThan(170);

    a.send({ t: 'bye' });
    expect((await b.waitFor('room')).state.players.map((p) => p.id)).toEqual([wb.id]);
    a.close();
    b.close();
  });

  test('rechaza salas inválidas, versiones distintas y la sala llena', async () => {
    const bad = new Client(); await bad.open();
    bad.send({ t: 'hello', v: PROTOCOL_VERSION, room: 'abc', name: 'x' });
    expect((await bad.waitFor('error')).reason).toBe('bad_room');
    bad.send({ t: 'hello', v: 999, room: 'ABCDE', name: 'x' });
    expect((await bad.waitFor('error')).reason).toBe('bad_version');
    bad.close();
    const cs = Array.from({ length: MAX_PLAYERS + 1 }, () => new Client());
    await Promise.all(cs.map((c) => c.open()));
    for (const c of cs.slice(0, MAX_PLAYERS)) { c.send({ t: 'hello', v: PROTOCOL_VERSION, room: 'LLENA', name: '' }); await c.waitFor('welcome'); }
    cs[MAX_PLAYERS].send({ t: 'hello', v: PROTOCOL_VERSION, room: 'LLENA', name: '' });
    expect((await cs[MAX_PLAYERS].waitFor('error')).reason).toBe('full');
    for (const c of cs) c.send({ t: 'bye' });
    await new Promise((r) => setTimeout(r, 400));
    for (const c of cs) c.close();
    await new Promise((r) => setTimeout(r, 400));
    expect(server.rooms.has('LLENA')).toBe(false); // sala vacía: se borra
  });
});
