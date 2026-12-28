import './ui/style.css';
import * as THREE from 'three';
import { Vehicle, KeyboardFilter, type VehicleInput } from '@v10/physics';
import { V3, Quat } from '@v10/shared';
import { createTestTrack, computeSpeedProfile, LapTimer, AutoPilot, type Projection } from '@v10/track';
import { carConfig } from '../../../config/car.config';
import { Input } from './core/input';
import { Environment } from './render/environment';
import { buildTrackMeshes, RacingLine } from './render/trackMesh';
import { ProvisionalCar } from './render/provisionalCar';
import { CameraRig, CAMERA_NAMES } from './render/cameras';
import { Hud } from './ui/hud';
import { Telemetry } from './ui/telemetry';
import { PauseMenu } from './ui/pause';

const DT = 1 / 120;
const app = document.getElementById('app')!;

// ── Mundo ────────────────────────────────────────────────────────────────
const track = createTestTrack();
const profile = computeSpeedProfile(track, carConfig);
const env = new Environment(app);
env.scene.add(buildTrackMeshes(track));
const racingLine = new RacingLine(track, profile);
env.scene.add(racingLine.mesh);

// ── Coche ────────────────────────────────────────────────────────────────
const car = new Vehicle(carConfig);
const grid = track.pointAt(track.meta.gridStart);
car.reset(grid.pos.x, grid.pos.z, grid.yaw, track);
car.setTyreTemp(85); // calentadores
const carView = new ProvisionalCar(car);
env.scene.add(carView.root);

// ── Interfaz ─────────────────────────────────────────────────────────────
const input = new Input();
const keyboard = new KeyboardFilter(carConfig.keyboard);
const rig = new CameraRig();
const hud = new Hud(app);
const tele = new Telemetry(app, car);
const state = { line: true };
const pause = new PauseMenu(app, input, car, state, () => {});
const timer = new LapTimer(track);

const vin: VehicleInput = { steer: 0, throttle: 0, brake: 0 };
const proj: Projection = { i: 0, s: 0, d: 0, dist: 0 };
const wproj: Projection = { i: 0, s: 0, d: 0, dist: 0 };
let acc = 0;
let last = performance.now();
let simTime = 0;
let drsArmed = false;

function respawn() {
  track.project(car.pos.x, car.pos.z, proj, proj.i);
  const p = track.pointAt(proj.s);
  car.reset(p.pos.x, p.pos.z, p.yaw, track);
  keyboard.reset();
  hud.toast('De vuelta a la pista');
}

// ?auto=1: piloto automático (pruebas y capturas)
const params = new URLSearchParams(location.search);
const pilot = params.get('auto') ? new AutoPilot(track, profile, Number(params.get('pace') ?? 0.94)) : null;

function physicsStep() {
  const shiftUp = input.consume('shiftUp'), shiftDown = input.consume('shiftDown');
  if (pilot) pilot.update(car, vin);
  else keyboard.update(DT, { left: input.held('left'), right: input.held('right'), throttle: input.held('throttle'), brake: input.held('brake') }, car.telemetry.speed, vin);
  vin.shiftUp = shiftUp; vin.shiftDown = shiftDown;
  // DRS: en la pista de pruebas, solo dentro de la zona; se cierra al frenar
  track.project(car.pos.x, car.pos.z, proj, proj.i);
  const inZone = track.inDrsZone(proj.s);
  if (!inZone) drsArmed = false;
  if (input.consume('drs') && inZone) drsArmed = !drsArmed;
  if (vin.brake > 0.05) drsArmed = false;
  car.drsAllowed = inZone;
  vin.drs = drsArmed;
  car.step(DT, vin, track);
  simTime += DT;
  // Límites de pista: las cuatro ruedas fuera de las líneas blancas
  let out = 0;
  for (const w of car.wheels) {
    track.project(w.cp.x, w.cp.z, wproj, proj.i);
    if (wproj.dist > track.halfWidth[wproj.i] + 0.1) out++;
  }
  if (timer.update(proj.s, simTime, out === 4)) {
    const l = timer.last!;
    hud.toast(`${l.valid ? 'Vuelta' : 'Vuelta anulada'} ${Math.floor(l.time / 60)}:${(l.time % 60).toFixed(3).padStart(6, '0')}`, 2500);
  }
  tele.sample();
}

const pos = new V3(), quat = new Quat();
const tPos = new THREE.Vector3(), tQuat = new THREE.Quaternion();

function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (input.consume('pause')) pause.toggle();
  if (input.consume('telemetry')) tele.toggle();
  if (input.consume('camera')) { rig.next(); hud.toast(CAMERA_NAMES[rig.mode], 900); }
  if (input.consume('reset')) respawn();
  const aidKeys: [Parameters<typeof input.consume>[0], () => void, string][] = [
    ['aidAbs', () => (car.aids.abs = !car.aids.abs), 'ABS'],
    ['aidTc', () => (car.aids.tc = !car.aids.tc), 'Control de tracción'],
    ['aidEsc', () => (car.aids.esc = !car.aids.esc), 'Estabilidad'],
    ['aidGear', () => (car.aids.autoShift = !car.aids.autoShift), 'Cambio automático'],
    ['aidLine', () => (state.line = !state.line), 'Trazada'],
  ];
  for (const [a, f, name] of aidKeys) if (input.consume(a)) { f(); hud.toast(name); }

  if (!pause.visible) {
    acc += dt;
    let n = 0;
    const maxSteps = params.get('fast') ? 80 : 12;
    while (acc >= DT && n < maxSteps) { physicsStep(); acc -= DT; n++; }
    if (n === maxSteps) acc = 0;
  }
  car.interpolate(pause.visible ? 1 : acc / DT, pos, quat);
  tPos.set(pos.x, pos.y, pos.z);
  tQuat.set(quat.x, quat.y, quat.z, quat.w);
  carView.update(tPos, tQuat);
  carView.helmet.visible = rig.mode !== 'cockpit';
  rig.update(dt, tPos, tQuat, Math.abs(car.telemetry.speed));
  env.followShadow(tPos);
  racingLine.mesh.visible = state.line;
  if (state.line) racingLine.update(proj.s, Math.abs(car.telemetry.speed));
  hud.update(car, timer, simTime, car.aids, state.line, track.inDrsZone(proj.s));
  tele.draw();
  env.renderer.render(env.scene, rig.camera);
}
requestAnimationFrame(frame);

// Ganchos para pruebas automáticas (capturas): ?auto=1 conduce con un piloto simple.
(window as unknown as Record<string, unknown>).__v10 = { car, track, input, timer, rig, tele, state, pause };
