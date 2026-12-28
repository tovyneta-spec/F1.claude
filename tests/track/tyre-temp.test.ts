/**
 * Temperatura de los neumáticos en uso real: tres vueltas con el piloto
 * automático, saliendo con calentadores (85 °C). A ritmo de carrera el
 * compuesto medio debe quedarse en su ventana de trabajo; a ritmo lento, más frío.
 */
import { expect, test } from 'vitest';
import { Vehicle, ALL_AIDS, FlatSurface, type VehicleInput } from '@v10/physics';
import { createTestTrack, computeSpeedProfile, AutoPilot } from '@v10/track';
import { carConfig } from '../../config/car.config';

function threeLaps(pace: number) {
  const track = createTestTrack();
  const car = new Vehicle(carConfig);
  car.aids = { ...ALL_AIDS };
  const st = track.pointAt(track.meta.gridStart);
  car.reset(st.pos.x, st.pos.z, st.yaw, track);
  car.setTyreTemp(85);
  const pilot = new AutoPilot(track, computeSpeedProfile(track, carConfig), pace);
  const inp: VehicleInput = { steer: 0, throttle: 0, brake: 0 };
  let sum = 0, n = 0;
  for (let i = 0; i < 120 * 270; i++) {
    pilot.update(car, inp);
    car.step(1 / 120, inp, track);
    if (i > 120 * 180) { sum += car.wheels.reduce((a, w) => a + w.temp, 0) / 4; n++; }
  }
  return sum / n;
}

test('a ritmo de carrera el medio trabaja en su ventana; a ritmo lento, más frío', () => {
  const { optimalTemp, window } = carConfig.compounds.medium;
  const race = threeLaps(0.94), slow = threeLaps(0.8);
  console.log(`Neumáticos (media 3.ª vuelta): ritmo carrera ${race.toFixed(0)} °C · ritmo lento ${slow.toFixed(0)} °C · ventana ${optimalTemp}±${window}`);
  expect(Math.abs(race - optimalTemp)).toBeLessThan(window);
  expect(slow).toBeLessThan(race - 5);
  expect(slow).toBeGreaterThan(70);
});

test('en una recta larga a fondo la temperatura apenas cambia (±8 °C en 20 s)', () => {
  const s = new FlatSurface();
  const car = new Vehicle(carConfig);
  car.reset(0, 0, 0, s, 300 / 3.6);
  car.setTyreTemp(100);
  const inp: VehicleInput = { steer: 0, throttle: 0.75, brake: 0 };
  for (let i = 0; i < 120 * 20; i++) car.step(1 / 120, inp, s);
  for (const w of car.wheels) expect(Math.abs(w.temp - 100)).toBeLessThan(8);
});
