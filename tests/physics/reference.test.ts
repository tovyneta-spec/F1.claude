/**
 * Valores de referencia del documento (tolerancia ±10 %).
 * Condiciones: asfalto llano, compuesto medio a temperatura óptima, sin viento
 * ni rebufo; piloto ideal automático con TC y ABS. Velocidad punta sin DRS.
 */
import { describe, expect, test } from 'vitest';
import { launch, topSpeed, braking, skidpad } from './harness';
import { ALL_AIDS } from '@v10/physics';

const within = (value: number, target: number, tol = 0.1) => {
  expect(value).toBeGreaterThanOrEqual(target * (1 - tol));
  expect(value).toBeLessThanOrEqual(target * (1 + tol));
};
const results: string[] = [];
const report = (name: string, value: number, target: string, unit: string) =>
  results.push(`${name.padEnd(30)} ${value.toFixed(2).padStart(8)} ${unit.padEnd(5)} objetivo ${target}`);

describe('valores de referencia', () => {
  const l = launch();
  test('0-100 km/h ≈ 2,5 s', () => { report('0-100 km/h', l.t100, '2,5 s ±10 %', 's'); within(l.t100, 2.5); });
  test('0-200 km/h ≈ 4,8 s', () => { report('0-200 km/h', l.t200, '4,8 s ±10 %', 's'); within(l.t200, 4.8); });
  test('velocidad punta ≈ 340 km/h (sin DRS)', () => {
    const v = topSpeed(false);
    report('Velocidad punta (sin DRS)', v, '340 km/h ±10 %', 'km/h');
    report('Velocidad punta (con DRS)', topSpeed(true), 'informativo', 'km/h');
    within(v, 340);
  });
  test('frenada 200-0 km/h ≈ 65 m', () => {
    const b = braking(200);
    report('Frenada 200-0 km/h', b.distance, '65 m ±10 %', 'm');
    within(b.distance, 65);
  });
  test('curva lenta (R 25 m) ≈ 2 g', () => {
    const s = skidpad(25);
    report(`Curva lenta R25 (${s.speedKmh.toFixed(0)} km/h)`, s.latG, '2 g ±10 %', 'g');
    within(s.latG, 2);
  });
  test('curva rápida (R 130-160 m) entre 4 y 5 g', () => {
    for (const R of [130, 160]) {
      const s = skidpad(R);
      report(`Curva rápida R${R} (${s.speedKmh.toFixed(0)} km/h)`, s.latG, '4-5 g (±10 %)', 'g');
      expect(s.latG).toBeGreaterThanOrEqual(4 * 0.9);
      expect(s.latG).toBeLessThanOrEqual(5 * 1.1);
    }
  });
  test('el ESC no recorta un paso por curva limpio', () => {
    const a = skidpad(130), b = skidpad(130, ALL_AIDS);
    expect(b.latG).toBeGreaterThan(a.latG * 0.95);
    console.log('\n' + results.join('\n'));
  });
});
