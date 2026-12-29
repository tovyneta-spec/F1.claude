import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import './ui/style.css';
import * as THREE from 'three';
import { Vehicle, KeyboardFilter, type VehicleInput } from '@v10/physics';
import { V3, Quat } from '@v10/shared';
import { createSierra, createTestTrack, computeSpeedProfile, computeRacingLine, cutZoneIdealTimes, LapTimer, AutoPilot, type Projection } from '@v10/track';
import { carConfig } from '../../../config/car.config';
import { Input } from './core/input';
import { DENSITY, RES_SCALE, Environment, type Quality } from './render/environment';
import { buildFacilities, nearStand } from './render/track/facilities';
import { buildScenery } from './render/track/scenery';
import { buildDecor } from './render/track/decor';
import { buildTrackMeshes, RacingLine, rubberMarks } from './render/trackMesh';
import { buildFurniture } from './render/track/furniture';
import { CarModel, type CarVisual } from './render/car/carModel';
import { CameraRig, CAMERA_NAMES } from './render/cameras';
import { Hud, fmtDelta, fmtTime } from './ui/hud';
import type { MapDot } from './ui/minimap';
import { GameAudio, type EngineSource } from './audio/gameAudio';
import { loadSettings, saveSettings } from './core/settings';
import { Ghost } from './render/ghost';
import { Benchmark, QUALITY_ORDER, RES_RANGE, ResolutionGovernor, StartupProbe, detectQuality } from './render/performance';
import { Telemetry } from './ui/telemetry';
import { PauseMenu, NAME_KEY, reloadWith } from './ui/pause';
import { NetPanel } from './ui/netPanel';
import { NetClient } from './net/netClient';
import { RemoteCars } from './net/remoteCars';
import { ROOM_CODE_RE, LIVERIES } from '@v10/shared';

const DT = 1 / 120;
const app = document.getElementById('app')!;

// ── Mundo ────────────────────────────────────────────────────────────────
// ?pista=pruebas: el óvalo de pruebas de las fases 2-4; por defecto, Sierra 125.
const params = new URLSearchParams(location.search);
const track = params.get('pista') === 'pruebas' ? createTestTrack() : createSierra();
const idealLine = computeRacingLine(track);
const profile = computeSpeedProfile(track, carConfig, 0.92, idealLine);
const settings = loadSettings();
const benchmark = params.has('bench');
/** Pruebas automáticas: sin resolución dinámica, sin detección y sin guardar récords. */
const scripted = params.has('auto') || params.has('fast') || benchmark;
// Calidad (PLAN §5): ?calidad= manda; si no, la elegida en ajustes; si no, la detectada
const qp = params.get('calidad') as Quality | null;
const autoQuality = !(qp && QUALITY_ORDER.includes(qp)) && settings.quality === 'auto';
const quality: Quality = !autoQuality ? (qp && QUALITY_ORDER.includes(qp) ? qp : (settings.quality as Quality)) : settings.autoQuality ?? detectQuality();
const env = new Environment(app, quality);
env.scene.add(buildTrackMeshes(track, env.quality === 'baja' ? 12 : 8));
env.scene.add(rubberMarks(track, idealLine.offset, profile));
env.scene.add(buildFurniture(track, profile));
const facilities = buildFacilities(track, DENSITY[env.quality]);
env.scene.add(facilities.group);
const scenery = buildScenery(track, DENSITY[env.quality]);
env.scene.add(scenery.group);
const decor = buildDecor(track);
env.scene.add(decor.group);
const racingLine = new RacingLine(track, profile, idealLine.offset);
env.scene.add(racingLine.mesh);

// ── Coche ────────────────────────────────────────────────────────────────
const car = new Vehicle(carConfig);
const grid = track.pointAt(track.meta.gridStart);
car.reset(grid.pos.x, grid.pos.z, grid.yaw, track);
car.setTyreTemp(85); // calentadores
// Decoración: la 1 sin red; en una sala, la del puesto
let carView = new CarModel(car, LIVERIES[0]);
env.scene.add(carView.root);
function setLivery(slot: number) {
  env.scene.remove(carView.root);
  carView = new CarModel(car, LIVERIES[slot % LIVERIES.length]);
  env.scene.add(carView.root);
}
let lastReset = -Infinity;
const carVisual: CarVisual = {
  wheels: car.wheels,
  get drsPos() { return car.drsPos; },
  get brake() { return car.telemetry.brake; },
  get rpm() { return car.telemetry.rpm; },
  get gear() { return car.telemetry.gear; },
  get delta() { return timer.delta(proj.s, simTime); },
  get compound() { return car.compound; },
  get resetAge() { return simTime - lastReset; },
};

// ── Red (fase 3): #/sala/ABCDE entra en una sala ─────────────────────────
const roomMatch = /^#\/sala\/([A-Za-z]{5})$/.exec(location.hash);
const room = roomMatch && ROOM_CODE_RE.test(roomMatch[1].toUpperCase()) ? roomMatch[1].toUpperCase() : null;
window.addEventListener('hashchange', () => location.reload());
const net = room ? new NetClient(room, params.get('nombre') ?? localStorage.getItem(NAME_KEY) ?? '', params.get('netsim')) : null;
const remotes = net ? new RemoteCars(env.scene, car, net) : null;

// ── Interfaz ─────────────────────────────────────────────────────────────
const input = new Input();
const keyboard = new KeyboardFilter(carConfig.keyboard);
const rig = new CameraRig(track);
rig.set(settings.camera);
env.attachCamera(rig.camera);
const hud = new Hud(app, track, input, !net);
const tele = new Telemetry(app, car);
if (!benchmark) Object.assign(car.aids, settings.aids); // la prueba de FPS la conduce el piloto, con todas las ayudas
car.compound = settings.compound;
const audio = new GameAudio(settings.volumes);
/** Guarda los ajustes tras cualquier cambio (menú o teclas). */
function applySettings() {
  Object.assign(settings.aids, car.aids);
  settings.compound = car.compound;
  settings.camera = rig.mode;
  audio.setVolumes(settings.volumes);
  hud.refreshHelp();
  if (!scripted) saveSettings(settings);
}
const pause = new PauseMenu(app, input, car, settings, quality, applySettings, room);
const netPanel = net && remotes ? new NetPanel(app, net, remotes) : null;
const timer = new LapTimer(track, cutZoneIdealTimes(track, profile, idealLine.ds));

// ── Contrarreloj: récord y fantasma, guardados en este navegador ─────────
const RECORD_KEY = `v10club.record.${track.meta.name}.${Math.round(track.length)}.v1`;
const ghost = net ? null : new Ghost(env.scene, car);
try {
  const saved = scripted && !params.has('record') ? null : JSON.parse(localStorage.getItem(RECORD_KEY) ?? 'null');
  if (saved && timer.importBest(saved.best)) ghost?.load(saved.ghost);
} catch { /* récord dañado: se empieza de cero */ }
function saveRecord() {
  if (scripted && !params.has('record')) return;
  try { localStorage.setItem(RECORD_KEY, JSON.stringify({ best: timer.exportBest(), ghost: ghost?.saved ?? null })); } catch { /* sin espacio o navegación privada */ }
}
/** Vuelta lanzada: a 350 m de meta y a 200 km/h, con los neumáticos en temperatura. */
function restartLap() {
  if (net) return respawn();
  const p = track.pointAt(track.length - 350);
  car.reset(p.pos.x, p.pos.z, p.yaw, track, 200 / 3.6);
  car.setTyreTemp(90);
  for (const w of car.wheels) w.wear = 0;
  timer.abort();
  ghost?.restart();
  keyboard.reset();
  drsArmed = false;
  lastReset = simTime;
  rig.set(rig.mode);
  hud.toast('Vuelta lanzada');
}

const vin: VehicleInput = { steer: 0, throttle: 0, brake: 0 };
const proj: Projection = { i: 0, s: 0, d: 0, dist: 0 };
const wproj: Projection = { i: 0, s: 0, d: 0, dist: 0 };
let acc = 0;
let last = performance.now();
let simTime = 0;
let drsArmed = false;
let simClock = NaN; // hora (servidor, ms) del último paso de física

function respawn() {
  track.project(car.pos.x, car.pos.z, proj, proj.i);
  const p = track.pointAt(proj.s);
  car.reset(p.pos.x, p.pos.z, p.yaw, track);
  net?.markTeleport();
  lastReset = simTime;
  keyboard.reset();
  hud.toast('De vuelta a la pista');
}

// ?auto=1: piloto automático (pruebas y capturas) por la trazada ideal; &line=-2.5 lo lleva por un desplazamiento fijo
// (fuera de la trazada, con el perfil de velocidad del eje, que es más lento)
const pilot = params.get('auto') || benchmark ? new AutoPilot(track, params.has('line') ? computeSpeedProfile(track, carConfig) : profile, Number(params.get('pace') ?? 0.94), params.has('line') ? Number(params.get('line')) : idealLine.offset) : null;

/** Puesto de parrilla: 8 m entre puestos, al tresbolillo. */
function placeOnGrid(slot: number) {
  const p = track.pointAt(track.meta.gridStart - slot * 8, slot % 2 === 0 ? -2.2 : 2.2);
  car.reset(p.pos.x, p.pos.z, p.yaw, track);
  net?.markTeleport();
  car.setTyreTemp(85);
  keyboard.reset();
}

// ?wait=1: el piloto automático espera a la señal de salida (prueba E2E con dos navegadores)
let go = !params.has('wait');
if (!go) car.allowReverse = false; // esperando con el freno pisado: sin marcha atrás automática
function startTest() { if (net && net.slot >= 0) placeOnGrid(net.slot); go = true; car.allowReverse = true; }

// Registro para la prueba E2E de red (?rec=1)
const rec = params.get('rec') ? { own: [] as number[][], seen: [] as number[][] } : null;

if (net && remotes) {
  net.onWelcome = (slot) => { setLivery(slot); placeOnGrid(slot); hud.toast(`Sala ${net.room} · puesto ${slot + 1}`, 2000); };
  net.onJoin = (p) => { remotes.add(p); if (p.id !== net.myId) hud.toast(`${p.name} ha entrado`, 1800); };
  net.onLeave = (p) => { remotes.remove(p.id); hud.toast(`${p.name} ha salido`, 1800); };
}

function physicsStep(stepServerTime: number) {
  const shiftUp = input.consume('shiftUp'), shiftDown = input.consume('shiftDown');
  if (pilot && !go) { vin.steer = 0; vin.throttle = 0; vin.brake = 1; }
  else if (pilot) pilot.update(car, vin);
  else keyboard.update(DT, { left: input.held('left'), right: input.held('right'), throttle: input.held('throttle'), brake: input.held('brake') }, car.telemetry.speed, vin);
  vin.shiftUp = shiftUp; vin.shiftDown = shiftDown;
  // DRS: libre dentro de las zonas (contrarreloj; la regla de 1 s llega con las carreras); se cierra al frenar
  track.project(car.pos.x, car.pos.z, proj, proj.i);
  const inZone = track.inDrsZone(proj.s);
  if (!inZone) drsArmed = false;
  if (input.consume('drs') && inZone) drsArmed = !drsArmed;
  if (vin.brake > 0.05) drsArmed = false;
  car.drsAllowed = inZone;
  vin.drs = drsArmed;
  remotes?.applyContacts(car, DT, stepServerTime);
  car.step(DT, vin, track);
  if (net) {
    net.maybeSendState(car, stepServerTime);
    if (rec && net.clock.synced) rec.own.push([stepServerTime, car.pos.x, car.pos.y, car.pos.z]);
  }
  simTime += DT;
  // Límites de pista: las cuatro ruedas fuera de las líneas blancas
  let out = 0;
  for (const w of car.wheels) {
    track.project(w.cp.x, w.cp.z, wproj, proj.i);
    if (wproj.dist > track.width(wproj.i, wproj.d) + 0.1) out++;
  }
  audio.impact = Math.max(audio.impact, car.barrierImpact);
  const prev = timer.best, start = timer.lapStart;
  if (timer.update(proj.s, simTime, out === 4)) {
    const l = timer.last!, gap = prev ? `  ${fmtDelta(l.time - prev.time)}` : '';
    if (l === timer.best) { ghost?.keep(); saveRecord(); hud.toast(`${prev ? 'Nuevo récord' : 'Primera referencia'}  ${fmtTime(l.time)}${gap}`, 4000, 'record'); }
    else hud.toast(`${l.valid ? 'Vuelta' : 'Vuelta anulada'}  ${fmtTime(l.time)}${l.penalty ? ` (incl. +${l.penalty} s)` : ''}${l.valid ? gap : ''}`, 3200, l.valid ? 'info' : 'warn');
  }
  if (timer.lapStart !== start) ghost?.restart();
  if (!Number.isNaN(timer.lapStart)) ghost?.record(simTime - timer.lapStart, car);
  while (timer.events.length) hud.toast(timer.events.shift()!, 2400, 'warn');
  tele.sample();
}

const pos = new V3(), quat = new Quat();
/** Cámara libre para capturas: posición y punto al que mira (mundo). */
const freeCam: { pos?: number[]; target?: number[]; fov?: number } = {};
let framesSincePrepare = 0;

// ── Rendimiento ──────────────────────────────────────────────────────────
const [resMin, resMax] = RES_RANGE[quality];
const governor = scripted ? null : new ResolutionGovernor(RES_SCALE[quality], resMin, resMax);
let probe = autoQuality && !settings.autoQuality && !scripted ? new StartupProbe() : null;
let probeEl: HTMLElement | null = null;
if (probe) { probeEl = document.createElement('div'); probeEl.className = 'probe'; probeEl.textContent = 'Ajustando gráficos a tu equipo…'; app.appendChild(probeEl); }
let bench = benchmark ? new Benchmark(env) : null;

/** Fin de la prueba de arranque: si este nivel no llega a ~45 FPS, prueba el siguiente. */
function probeDone(ms: number) {
  probe = null;
  probeEl?.remove();
  const k = QUALITY_ORDER.indexOf(quality);
  if (ms > 22 && k > 0) { settings.autoQuality = QUALITY_ORDER[k - 1]; saveSettings(settings); location.reload(); return; }
  settings.autoQuality = quality;
  saveSettings(settings);
}
function showReport(rep: Record<string, string>) {
  const text = Object.entries(rep).map(([k, v]) => `${k}: ${v}`).join('\n');
  const o = document.createElement('div');
  o.className = 'overlay show';
  o.innerHTML = '<div class="panel"><h2>Prueba de rendimiento</h2><div class="report"></div><div style="margin-top:14px;text-align:right"><button class="btn copy">Copiar informe</button> <button class="btn back">Volver al juego</button></div></div>';
  o.querySelector('.report')!.textContent = text;
  o.querySelector('.copy')!.addEventListener('click', (e) => void navigator.clipboard?.writeText(text).then(() => { (e.target as HTMLElement).textContent = 'Copiado'; }));
  o.querySelector('.back')!.addEventListener('click', () => reloadWith({ bench: null }));
  app.appendChild(o);
}

/** Lo que suena de cada rival. */
function* rivalSources(): Generator<[number, EngineSource]> {
  if (remotes) for (const [id, { sample: s, valid }] of remotes.remotes) if (valid) yield [id, { x: s.pos.x, y: s.pos.y, z: s.pos.z, vx: s.vel.x, vy: s.vel.y, vz: s.vel.z, rpm: s.rpm, load: s.throttle }];
}
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
const me: MapDot = { x: 0, z: 0, color: hex(LIVERIES[0].base), me: true };
function mapDots(): MapDot[] {
  me.x = tPos.x; me.z = tPos.z;
  const dots: MapDot[] = [];
  if (net && remotes) {
    for (const r of remotes.remotes.values()) if (r.valid) dots.push({ x: r.sample.pos.x, z: r.sample.pos.z, color: hex(r.info.color) });
    if (net.slot >= 0) me.color = hex(LIVERIES[net.slot % LIVERIES.length].base);
  }
  dots.push(me);
  return dots;
}
const tPos = new THREE.Vector3(), tQuat = new THREE.Quaternion();

function frame() {
  requestAnimationFrame(frame);
  // Un solo reloj (performance.now) para la física y su hora de servidor; la marca
  // de requestAnimationFrame puede ir muy por detrás en un fotograma lento.
  const now = performance.now();
  // Tras un tirón, la física se pone al día hasta 250 ms (en online el tiempo no se para)
  const frameMs = now - last;
  const dt = Math.min(params.get('fast') ? 5 : 0.25, frameMs / 1000);
  last = now;
  if (input.consume('pause')) pause.toggle();
  if (input.consume('telemetry')) tele.toggle();
  if (input.consume('camera')) { rig.next(); applySettings(); hud.toast(CAMERA_NAMES[rig.mode], 900); }
  if (input.consume('reset')) respawn();
  if (input.consume('restart')) restartLap();
  const aidKeys: [Parameters<typeof input.consume>[0], () => void, string][] = [
    ['aidAbs', () => (car.aids.abs = !car.aids.abs), 'ABS'],
    ['aidTc', () => (car.aids.tc = !car.aids.tc), 'Control de tracción'],
    ['aidEsc', () => (car.aids.esc = !car.aids.esc), 'Estabilidad'],
    ['aidGear', () => (car.aids.autoShift = !car.aids.autoShift), 'Cambio automático'],
    ['aidLine', () => (settings.line = !settings.line), 'Trazada'],
  ];
  for (const [a, f, name] of aidKeys) if (input.consume(a)) {
    f();
    applySettings();
    const on = a === 'aidLine' ? settings.line : { aidAbs: car.aids.abs, aidTc: car.aids.tc, aidEsc: car.aids.esc, aidGear: car.aids.autoShift }[a as string];
    hud.toast(`${name}: ${on ? 'sí' : 'no'}`);
  }

  const t0 = performance.now();
  if (!pause.visible) {
    acc += dt;
    const maxSteps = params.get('fast') ? 600 : 30;
    const n = Math.min(maxSteps, Math.floor(acc / DT));
    // Hora (servidor) de cada paso: los pasos de este fotograma acaban "ahora" menos lo que sobra
    // Reloj de simulación en hora del servidor: avanza 1/120 s exactos por paso
    // (así posiciones, velocidades y tiempos cuadran) y se alinea suavemente con
    // el reloj del servidor; si se desvía más de 250 ms, se reengancha de golpe.
    const target = (net ? net.clock.now() : performance.timeOrigin + performance.now()) - (acc - n * DT) * 1000;
    const startT = simClock + n * DT * 1000;
    const drift = target - startT;
    let steps = n;
    if (!Number.isFinite(simClock) || drift > 250) simClock = target - n * DT * 1000; // atrasado: salta adelante
    else if (drift < -250) steps = 0; // adelantado: espera (el tiempo nunca va hacia atrás)
    else simClock += Math.max(-2, Math.min(2, drift * 0.1));
    for (let k = 0; k < steps; k++) { simClock += DT * 1000; physicsStep(simClock); }
    acc = n === maxSteps || steps === 0 ? 0 : acc - n * DT;
  }
  const physMs = performance.now() - t0;
  car.interpolate(pause.visible ? 1 : acc / DT, pos, quat);
  tPos.set(pos.x, pos.y, pos.z);
  tQuat.set(quat.x, quat.y, quat.z, quat.w);
  carView.update(tPos, tQuat, carVisual, dt);
  if (remotes && net) {
    remotes.update(dt * 1000);
    if (rec && net.clock.synced) for (const [id, r] of remotes.remotes) if (r.valid) rec.seen.push([r.renderTime, id, r.sample.pos.x, r.sample.pos.y, r.sample.pos.z, r.sample.extrapolating ? 1 : 0, net.clock.now() - (performance.timeOrigin + performance.now())]);
    netPanel!.update(now);
  }
  carView.helmet.visible = rig.mode !== 'cockpit';
  if (freeCam.pos && freeCam.target) {
    // Cámara libre (capturas del recorrido y depuración)
    rig.camera.position.fromArray(freeCam.pos);
    rig.camera.lookAt(new THREE.Vector3().fromArray(freeCam.target));
    rig.camera.near = 0.5;
    if (freeCam.fov) rig.camera.fov = freeCam.fov;
    rig.camera.updateProjectionMatrix();
  } else {
    const rough = car.wheels.reduce((a, w) => a + (w.contact && w.material !== 'asphalt' ? 0.25 : 0), 0);
    rig.update(dt, tPos, tQuat, { speed: Math.abs(car.telemetry.speed), gLong: car.telemetry.gLong, gLat: car.telemetry.gLat, rough, impact: audio.impact });
  }
  const lapT = simTime - timer.lapStart;
  ghost?.update(lapT, settings.ghost, tPos);
  const crowd = nearStand(track, proj.s, 1) || nearStand(track, proj.s, -1) ? 1 : 0.12;
  audio.update(dt, rig.camera, rig.mode, car, rivalSources(), track.meta.name === 'Sierra 125' ? crowd : 0, pause.visible || !!bench);
  scenery.update(rig.camera);
  decor.update(now / 1000);
  const lt = timer.current(simTime);
  facilities.update(now / 1000, !Number.isNaN(timer.lapStart) ? `${Math.floor(lt / 60)}:${(lt % 60).toFixed(0).padStart(2, '0')}` : 'CONTRARRELOJ');
  if (++framesSincePrepare > 120) { framesSincePrepare = 0; env.prepare(env.scene); }
  racingLine.mesh.visible = settings.line;
  if (settings.line) racingLine.update(proj.s, Math.abs(car.telemetry.speed));
  hud.update(dt, car, timer, simTime, car.aids, track.inDrsZone(proj.s), timer.delta(proj.s, simTime), mapDots());
  tele.draw();
  const t1 = performance.now();
  env.render(rig.camera);
  if (settings.dynamicRes && !pause.visible && !probe && governor?.frame(frameMs)) env.setResolution(governor.scale);
  const probed = probe?.frame(frameMs);
  if (typeof probed === 'number') probeDone(probed);
  const rep = bench?.frame(frameMs, physMs, performance.now() - t1);
  if (rep) { bench = null; showReport(rep); }
}
requestAnimationFrame(frame);

// Ganchos para pruebas automáticas (capturas): ?auto=1 conduce con un piloto simple.
(window as unknown as Record<string, unknown>).__v10 = { car, track, freeCam, idealLine, facilities, input, timer, rig, tele, settings, pause, audio, ghost, hud, governor, restartLap, net, remotes, rec, startTest, get carView() { return carView; }, env };
