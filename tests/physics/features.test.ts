import { describe, expect, test } from 'vitest';
import { computeAeroEnv, FlatSurface, Vehicle, ALL_AIDS, type VehicleInput } from '@v10/physics';
import { V3 } from '@v10/shared';
import { carConfig } from '../../config/car.config';
import { DT, newCar, skidpad } from './harness';

describe('rebufo y aire sucio', () => {
  const cfg = carConfig.aero.slipstream;
  const ahead = { pos: new V3(0, 0, 20), fwd: new V3(0, 0, 1), speed: 80 };
  test('detrás y alineado: menos resistencia y menos carga', () => {
    const env = computeAeroEnv({ pos: new V3(0, 0, 0), fwd: new V3(0, 0, 1), speed: 80 }, [ahead], cfg, { dragMul: 1, downforceMul: 1 });
    expect(env.dragMul).toBeLessThan(0.85);
    expect(env.downforceMul).toBeLessThan(0.9);
  });
  test('al lado o lejos: sin efecto', () => {
    const side = computeAeroEnv({ pos: new V3(6, 0, 10), fwd: new V3(0, 0, 1), speed: 80 }, [ahead], cfg, { dragMul: 1, downforceMul: 1 });
    const far = computeAeroEnv({ pos: new V3(0, 0, -80), fwd: new V3(0, 0, 1), speed: 80 }, [ahead], cfg, { dragMul: 1, downforceMul: 1 });
    expect(side.dragMul).toBe(1);
    expect(far.dragMul).toBe(1);
  });
  test('el rebufo acelera más en recta (ayuda a adelantar)', () => {
    // De 250 a ~320 km/h durante 6 s; la punta absoluta la limita el corte de 8.ª
    const run = (dragMul: number) => {
      const car = newCar(ALL_AIDS, 250 / 3.6);
      const inp: VehicleInput = { steer: 0, throttle: 1, brake: 0 };
      for (let i = 0; i < 120 * 6; i++) car.step(DT, inp, new FlatSurface(), { dragMul, downforceMul: 1 });
      return car.telemetry.speed * 3.6;
    };
    expect(run(0.75)).toBeGreaterThan(run(1) + 5);
  });
});

describe('superficies', () => {
  // Distancia hasta pararse desde 100 km/h, soltando todo o frenando a fondo
  const stop = (material: 'asphalt' | 'grass' | 'gravel', brake: number) => {
    const surf = new FlatSurface(0, material);
    const car = new Vehicle(carConfig);
    car.reset(0, 0, 0, surf, 100 / 3.6);
    car.setTyreTemp(100);
    const p0 = car.pos.clone();
    const inp: VehicleInput = { steer: 0, throttle: 0, brake };
    for (let i = 0; i < 120 * 30 && (i < 5 || car.telemetry.speed > 0.3); i++) car.step(DT, inp, surf);
    return car.pos.clone().sub(p0).len();
  };
  test('sin frenar, la grava para el coche mucho antes que la hierba, y la hierba antes que el asfalto', () => {
    const a = stop('asphalt', 0), g = stop('grass', 0), r = stop('gravel', 0);
    expect(g).toBeLessThan(a * 0.8);
    expect(r).toBeLessThan(g * 0.7);
  });
  test('frenando, en hierba o grava se necesita mucha más distancia que en asfalto', () => {
    const a = stop('asphalt', 1);
    expect(stop('grass', 1)).toBeGreaterThan(a * 1.5);
    expect(stop('gravel', 1)).toBeGreaterThan(a * 1.5);
  });
});

describe('neumáticos: compuestos, temperatura y desgaste', () => {
  test('el blando agarra más que el duro', () => {
    const grip = (c: 'soft' | 'hard') => {
      // skidpad usa el compuesto medio por defecto; cambiar temporalmente
      const orig = carConfig.compounds.medium;
      (carConfig.compounds as Record<string, typeof orig>).medium = carConfig.compounds[c];
      const r = skidpad(25).latG;
      (carConfig.compounds as Record<string, typeof orig>).medium = orig;
      return r;
    };
    expect(grip('soft')).toBeGreaterThan(grip('hard'));
  });
  test('derrapar calienta y desgasta; rodar despacio enfría', () => {
    const car = newCar(ALL_AIDS, 120 / 3.6);
    car.aids = { abs: false, tc: false, esc: false, autoShift: true };
    car.setTyreTemp(60);
    const inp: VehicleInput = { steer: 1, throttle: 1, brake: 0 };
    for (let i = 0; i < 600; i++) car.step(DT, inp, new FlatSurface());
    const hot = car.wheels[2].temp, worn = car.wheels[2].wear;
    expect(hot).toBeGreaterThan(63);
    expect(worn).toBeGreaterThan(0);
    // Rodando despacio (vuelta de enfriamiento) se enfría
    const cool = newCar(ALL_AIDS, 80 / 3.6);
    cool.setTyreTemp(110);
    const straight: VehicleInput = { steer: 0, throttle: 0.1, brake: 0 };
    for (let i = 0; i < 120 * 30; i++) cool.step(DT, straight, new FlatSurface());
    expect(cool.wheels[0].temp).toBeLessThan(105);
  });
  test('el blando se desgasta más rápido que el duro', () => {
    const wear = (c: 'soft' | 'hard') => {
      const car = newCar(ALL_AIDS, 120 / 3.6);
      car.compound = c;
      car.aids = { abs: false, tc: false, esc: false, autoShift: true };
      const inp: VehicleInput = { steer: 1, throttle: 1, brake: 0 };
      for (let i = 0; i < 360; i++) car.step(DT, inp, new FlatSurface());
      return car.wheels[2].wear;
    };
    expect(wear('soft')).toBeGreaterThan(wear('hard') * 2);
  });
});
