import { describe, expect, test } from 'vitest';
import { encodeState, decodeState, newCarState, parseClientMsg, randomRoomCode, ROOM_CODE_RE, STATE_BYTES } from '@v10/shared';

describe('protocolo binario', () => {
  test('ida y vuelta conserva el estado con la precisión prevista', () => {
    const s = newCarState();
    Object.assign(s, { id: 3, seq: 65535, time: 1_766_000_000_123.25, px: 1234.5, py: -6.25, pz: -987.75, vx: 88.1, vy: -0.3, vz: 12.2, wx: 0.01, wy: -0.8, wz: 0.02, steer: -0.0731, rpm: 18_765, gear: 7, throttle: 0.6, brake: 0.25, drs: 1, flags: 5 });
    const q = { x: 0.1, y: 0.7, z: -0.05, w: 0.7 }; const l = Math.hypot(q.x, q.y, q.z, q.w);
    s.qx = q.x / l; s.qy = q.y / l; s.qz = q.z / l; s.qw = q.w / l;
    s.comp = [0.012, 0.03, 0.07, 0.001]; s.disc = [300, 650, 900, 1200];
    const buf = encodeState(s);
    expect(buf.byteLength).toBe(STATE_BYTES);
    const d = decodeState(buf)!;
    expect(d.time).toBe(s.time); // f64: exacto
    expect(d.px).toBeCloseTo(s.px, 2); expect(d.pz).toBeCloseTo(s.pz, 2);
    expect(Math.abs(d.qx * s.qx + d.qy * s.qy + d.qz * s.qz + d.qw * s.qw)).toBeGreaterThan(0.99999);
    expect(d.steer).toBeCloseTo(s.steer, 3); expect(d.rpm).toBe(18_765); expect(d.gear).toBe(7);
    expect(d.throttle).toBeCloseTo(0.6, 2); expect(d.comp[2]).toBeCloseTo(0.07, 3); expect(d.disc[3]).toBe(1200);
    expect(d.seq).toBe(65535); expect(d.id).toBe(3);
  });
  test('rechaza tamaños, tipos o números inválidos', () => {
    expect(decodeState(new ArrayBuffer(10))).toBeNull();
    const bad = encodeState(newCarState()); new DataView(bad).setUint8(0, 9);
    expect(decodeState(bad)).toBeNull();
    const nan = encodeState(newCarState()); new DataView(nan).setFloat32(12, NaN, true);
    expect(decodeState(nan)).toBeNull();
  });
  test('los mensajes de cliente se validan', () => {
    expect(parseClientMsg('no json')).toBeNull();
    expect(parseClientMsg('{"t":"hack"}')).toBeNull();
    expect(parseClientMsg('{"t":"ping","c":"x"}')).toBeNull();
    expect(parseClientMsg('{"t":"hello","v":1,"room":"ABCDE","name":"' + 'x'.repeat(50) + '"}')).toMatchObject({ t: 'hello', name: 'x'.repeat(20) });
  });
  test('códigos de sala de 5 letras sin I ni O', () => {
    for (let i = 0; i < 200; i++) { const c = randomRoomCode(); expect(c).toMatch(ROOM_CODE_RE); expect(c).not.toMatch(/[IO]/); }
  });
});
