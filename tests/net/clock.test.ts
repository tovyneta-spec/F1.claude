import { expect, test } from 'vitest';
import { ClockSync } from '@v10/shared';

/** Simula pings con 100 ms por sentido, ±15 ms y un 2 % retrasado 200 ms en un sentido. */
test('el reloj se sincroniza con error de pocos ms pese al retardo y los paquetes retrasados', () => {
  let local = 5000;
  const TRUE_OFFSET = 1_766_000_000_000 - 5000; // servidor = local + offset
  const clock = new ClockSync(() => local);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const errs: number[] = [];
  for (let i = 0; i < 60; i++) {
    const sent = local;
    const up = 100 + (rnd() * 2 - 1) * 15 + (rnd() < 0.02 ? 200 : 0);
    const down = 100 + (rnd() * 2 - 1) * 15 + (rnd() < 0.02 ? 200 : 0);
    const serverTime = sent + up + TRUE_OFFSET;
    local = sent + up + down;
    clock.onPong(sent, serverTime);
    if (i >= 8) errs.push(Math.abs(clock.offset - TRUE_OFFSET));
    local += 1000 - up - down; // un ping por segundo
  }
  expect(clock.synced).toBe(true);
  expect(Math.max(...errs)).toBeLessThan(15);
  expect(errs.reduce((a, b) => a + b, 0) / errs.length).toBeLessThan(8);
  expect(clock.rtt).toBeGreaterThan(170);
  expect(clock.rtt).toBeLessThan(230);
});
