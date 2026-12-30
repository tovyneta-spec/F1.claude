/** Fase 15: presentación entre jugadores, respaldo del servidor y estados repetidos o desordenados. */
import { describe, expect, test } from 'vitest';
import WebSocket from 'ws';
import { createGameServer } from '../../apps/server/src/server';
import { BACKUP_EVERY, MAX_SDP, PROTOCOL_VERSION, SnapshotBuffer, encodeState, newCarState, parseClientMsg, type ServerMsg } from '@v10/shared';

const wait = async (ok: () => unknown) => { const t = Date.now(); while (!ok()) { if (Date.now() - t > 3000) throw new Error('no llega'); await new Promise((r) => setTimeout(r, 5)); } };

describe('conexión directa', () => {
  test('el servidor presenta a los de la sala y reduce el reenvío a quien ya recibe directo', async () => {
    const server = createGameServer({ port: 0 }), port = await server.listen();
    const join = async (room: string) => {
      const ws = new WebSocket(`ws://localhost:${port}/ws`), msgs: ServerMsg[] = [], c = { ws, msgs, states: 0, id: 0, send: (o: unknown) => ws.send(JSON.stringify(o)) };
      ws.on('message', (d, bin) => { if (bin) c.states++; else msgs.push(JSON.parse(d.toString())); });
      await new Promise((r) => ws.once('open', r));
      c.send({ t: 'hello', v: PROTOCOL_VERSION, room, name: 'X', livery: null, token: null });
      await wait(() => msgs.some((m) => m.t === 'welcome'));
      c.id = (msgs.find((m) => m.t === 'welcome') as { id: number }).id;
      return c;
    };
    const a = await join('UNOAB'), b = await join('UNOAB'), c = await join('UNOAB'), far = await join('OTRAB');
    b.send({ t: 'signal', to: a.id, kind: 'offer', sdp: 'v=0' });
    await wait(() => a.msgs.some((m) => m.t === 'signal'));
    expect(a.msgs.find((m) => m.t === 'signal')).toEqual({ t: 'signal', from: b.id, kind: 'offer', sdp: 'v=0' });
    b.send({ t: 'direct', ids: [a.id] });
    await new Promise((r) => setTimeout(r, 50));
    const N = 40;
    for (let i = 1; i <= N; i++) { const s = newCarState(); s.seq = i; s.time = Date.now() + i; a.ws.send(Buffer.from(encodeState(s))); }
    await wait(() => c.states === N);
    expect(b.states).toBe(N / BACKUP_EVERY);
    // Se corta la vía directa: vuelve todo por el servidor
    b.send({ t: 'direct', ids: [] });
    await new Promise((r) => setTimeout(r, 50));
    for (let i = 1; i <= N; i++) { const s = newCarState(); s.seq = i; s.time = Date.now() + i; a.ws.send(Buffer.from(encodeState(s))); }
    await wait(() => b.states === N / BACKUP_EVERY + N);
    expect(far.msgs.some((m) => m.t === 'signal')).toBe(false);
    expect(far.states).toBe(0);
    await server.close();
  });

  test('presentaciones mal formadas, fuera', () => {
    const ok = { t: 'signal', to: 2, kind: 'offer', sdp: 'v=0' };
    expect(parseClientMsg(JSON.stringify(ok))).toEqual(ok);
    for (const bad of [{ ...ok, to: 'a' }, { ...ok, kind: 'x' }, { ...ok, sdp: 5 }, { ...ok, sdp: 'x'.repeat(MAX_SDP + 1) }, { t: 'direct', ids: ['a'] }, { t: 'direct' }]) expect(parseClientMsg(JSON.stringify(bad))).toBeNull();
  });

  test('estados repetidos, desordenados o anteriores a una recolocación', () => {
    const b = new SnapshotBuffer();
    const push = (time: number, flags = 0) => { const s = newCarState(); s.time = time; s.pz = time; s.flags = flags; b.push(s, time + 20); };
    for (const t of [100, 116, 150, 133, 116, 150, 133, 50]) push(t);
    expect(b.snaps.map((s) => s.time)).toEqual([100, 116, 133, 150]);
    push(200, 1);
    push(183, 0); // salió antes del salto y llega después: no debe devolver el coche atrás
    push(216, 1);
    expect(b.snaps.map((s) => s.time)).toEqual([200, 216]);
    expect(b.teleports).toBe(1);
  });
});
