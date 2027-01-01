/** Fase 17: el anfitrión elige circuito y nadie pierde su sitio al cargarlo. */
import { afterAll, beforeAll, expect, test } from 'vitest';
import WebSocket from 'ws';
import { createGameServer } from '../../apps/server/src/server';
import { DEFAULT_OPTIONS, PROTOCOL_VERSION, parseClientMsg, type RoomState, type ServerMsg } from '@v10/shared';

let server: ReturnType<typeof createGameServer>, port = 0;
beforeAll(async () => { server = createGameServer({ port: 0, reconnectMs: 1500, gridMs: 200 }); port = await server.listen(); });
afterAll(() => server.close());
const until = async (ok: () => unknown) => { const t = Date.now(); while (!ok()) { if (Date.now() - t > 4000) throw new Error('no llega'); await new Promise((r) => setTimeout(r, 5)); } };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function join(room: string, track: string, token: string | null = null) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`), c = { ws, id: 0, token: '', state: null as unknown as RoomState, send: (o: unknown) => ws.send(JSON.stringify(o)), me: () => c.state.players.find((p) => p.id === c.id)! };
  ws.on('message', (d, bin) => { if (bin) return; const m = JSON.parse(d.toString()) as ServerMsg; if (m.t === 'welcome') { c.id = m.id; c.token = m.token; c.state = m.state; } if (m.t === 'room') c.state = m.state; });
  await new Promise((r) => ws.once('open', r));
  c.send({ t: 'hello', v: PROTOCOL_VERSION, room, name: 'X', livery: null, token, track });
  await until(() => c.id);
  return c;
}
const asked = async (room: string) => ((await (await fetch(`http://localhost:${port}/api/sala/${room}`)).json()) as { track: string | null }).track;

test('sala con circuito: se crea con el del primero, se cambia y todos vuelven a su sitio', async () => {
  expect(await asked('CIRCU')).toBeNull();
  let a = await join('CIRCU', 'madrid');
  expect(a.state.options.track).toBe('madrid');
  expect(await asked('CIRCU')).toBe('madrid');
  let b = await join('CIRCU', 'sierra'); // entró con otro cargado: tiene que recargar
  expect(b.me().loading).toBe(true);
  b.ws.close();
  b = await join('CIRCU', 'madrid', b.token);
  expect(b.me().loading).toBe(false);
  b.send({ t: 'ready', on: true });
  await until(() => a.state.players[1].ready);

  // Uno que no existe o que pide quien no es anfitrión no cambia nada
  a.send({ t: 'options', options: { ...DEFAULT_OPTIONS, track: 'narnia' } });
  b.send({ t: 'options', options: { ...DEFAULT_OPTIONS, track: 'ceuta' } });
  await pause(60);
  expect(a.state.options.track).toBe('madrid');

  a.send({ t: 'options', options: { ...DEFAULT_OPTIONS, track: 'asturias' } });
  await until(() => b.state.options.track === 'asturias');
  expect(b.state.players.every((p) => p.loading && !p.ready)).toBe(true);
  // El anfitrión recarga: sigue siéndolo, y nadie puede empezar mientras falte alguien por cargar
  a.ws.close();
  await until(() => !b.state.players[0].connected);
  expect(b.state.hostId).toBe(a.id);
  const host = a.id;
  // Bea vuelve antes que el anfitrión: no le quita el puesto
  b.ws.close();
  b = await join('CIRCU', 'asturias', b.token);
  expect(b.state.hostId).toBe(host);
  b.send({ t: 'ready', on: true });
  a = await join('CIRCU', 'sierra', a.token); // y él, a la primera, con el circuito que no es
  expect([a.id, a.state.hostId]).toEqual([host, host]);
  a.send({ t: 'start' });
  await pause(60);
  expect(a.state.phase).toBe('lobby');
  a.ws.close();
  a = await join('CIRCU', 'asturias', a.token);
  expect(a.state.hostId).toBe(host);
  await until(() => a.state.players.every((p) => !p.loading) && a.state.players[1].ready);
  a.send({ t: 'start' });
  await until(() => b.state.phase === 'race');
  a.ws.close(); b.ws.close();
});

test('un anfitrión que no vuelve de la recarga acaba cediendo el puesto', async () => {
  const a = await join('CEDEX', 'sierra'), b = await join('CEDEX', 'sierra');
  a.send({ t: 'options', options: { ...DEFAULT_OPTIONS, track: 'ceuta' } });
  await until(() => b.state.options.track === 'ceuta');
  a.ws.close();
  await until(() => b.state.hostId === b.id);
  expect(b.state.players.length).toBe(1);
  b.ws.close();
});

test('opciones sin circuito válido, fuera', () => {
  expect(parseClientMsg(JSON.stringify({ t: 'options', options: DEFAULT_OPTIONS }))).not.toBeNull();
  for (const track of [undefined, 5, '../x', 'A', '']) expect(parseClientMsg(JSON.stringify({ t: 'options', options: { ...DEFAULT_OPTIONS, track } }))).toBeNull();
});
