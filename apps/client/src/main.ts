import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import './ui/style.css';
import * as THREE from 'three';
import { Vehicle, KeyboardFilter, type VehicleInput } from '@v10/physics';
import { V3, Quat } from '@v10/shared';
import { createCircuit, createTestTrack, provinceOf, trackName, TRACK_IDS, DEFAULT_TRACK, computeSpeedProfile, computeRacingLine, cutZoneIdealTimes, LapTimer, AutoPilot, Coach, gridSpot, type Projection } from '@v10/track';
import { BotField, botProfile, STAND_IN, type Outsider } from '@v10/ai';
import { beginnerConfig, carConfig } from '../../../config/car.config';
import { Input } from './core/input';
import { DENSITY, RES_SCALE, Environment, type Quality } from './render/environment';
import { buildFacilities, nearStand } from './render/track/facilities';
import { buildScenery } from './render/track/scenery';
import { buildDecor } from './render/track/decor';
import { buildPark } from './render/track/park';
import { buildTrackMeshes, RacingLine, rubberMarks } from './render/trackMesh';
import { buildFurniture } from './render/track/furniture';
import { CarModel, OWN_LOD, type CarVisual } from './render/car/carModel';
import { CameraRig, CAMERA_NAMES } from './render/cameras';
import { detail, ground } from './render/pbr';
import { decorate, landscapeOf } from './render/landscape';
import { buildLandmarks } from './render/track/landmarks';
import { Guide } from './ui/guide';
import { Hud, fmtDelta, fmtTime } from './ui/hud';
import type { MapDot } from './ui/minimap';
import { GameAudio, type EngineSource } from './audio/gameAudio';
import { loadSettings, saveSettings } from './core/settings';
import { Ghost } from './render/ghost';
import { Benchmark, QUALITY_ORDER, RES_RANGE, ResolutionGovernor, StartupProbe, detectQuality } from './render/performance';
import { Telemetry } from './ui/telemetry';
import { PauseMenu, NAME_KEY, goToRoom, reloadWith } from './ui/pause';
import { MainMenu } from './ui/menu';
import { Studio } from './render/studio';
import { Podium, parked, type Winner } from './render/podium';
import { Lobby, hex } from './ui/lobby';
import { TrackPicker, RECORD_PREFIX } from './ui/trackPicker';
import { RaceHud } from './ui/raceHud';
import { NetClient } from './net/netClient';
import { RemoteCars } from './net/remoteCars';
import { ROOM_CODE_RE, LIVERIES, type RoomState } from '@v10/shared';

const DT = 1 / 120;
const app = document.getElementById('app')!;

// ── Mundo ────────────────────────────────────────────────────────────────
// En una sala, el circuito que ha elegido el anfitrión; fuera, ?pista=madrid o el último elegido. ?pista=pruebas: el óvalo de pruebas de las fases 2-4.
const params = new URLSearchParams(location.search);
const settings = loadSettings();
// #/sala/ABCDE entra en una sala
const roomMatch = /^#\/sala\/([A-Za-z]{5})$/.exec(location.hash);
const room = roomMatch && ROOM_CODE_RE.test(roomMatch[1].toUpperCase()) ? roomMatch[1].toUpperCase() : null;
const known = (id: unknown): id is string => typeof id === 'string' && TRACK_IDS.includes(id);
const ROOM_TRACK = `v10club.pista.${room}`;
/** El circuito de la sala según el servidor; si no contesta, el último que se supo. Nulo: la sala es nueva. */
async function roomTrack(): Promise<string | null> {
  const last = sessionStorage.getItem(ROOM_TRACK);
  try {
    const r = await fetch(`/api/sala/${room}`, { signal: AbortSignal.timeout(4000) }), id = ((await r.json()) as { track: string | null }).track;
    return known(id) ? id : null;
  } catch { return last; }
}
const pista = params.get('pista'), trackId = [room && (await roomTrack()), pista, settings.track].find(known) ?? DEFAULT_TRACK, province = pista === 'pruebas' ? undefined : provinceOf(trackId);
const track = pista === 'pruebas' ? createTestTrack() : createCircuit(trackId);
const idealLine = computeRacingLine(track);
const profile = computeSpeedProfile(track, carConfig, 0.92, idealLine);
const benchmark = params.has('bench');
/** Pruebas automáticas: sin resolución dinámica, sin detección y sin guardar récords. */
const scripted = params.has('auto') || params.has('fast') || benchmark;
if (scripted) settings.level = params.get('nivel') === 'principiante' ? 'principiante' : 'experto';
// Calidad (PLAN §5): ?calidad= manda; si no, la elegida en ajustes; si no, la detectada
const qp = params.get('calidad') as Quality | null;
const autoQuality = !(qp && QUALITY_ORDER.includes(qp)) && settings.quality === 'auto';
const quality: Quality = !autoQuality ? (qp && QUALITY_ORDER.includes(qp) ? qp : (settings.quality as Quality)) : settings.autoQuality ?? detectQuality();
const look = landscapeOf(track);
const env = new Environment(app, quality, look);
ground.grass.set(...look.grass); ground.field.set(...look.field); ground.crops = look.crops; ground.forest = look.forest; if (look.sea !== null) ground.sea = look.sea;
if (province) decorate(track, nearStand);
detail.relief = quality !== 'baja'; detail.fine = quality === 'alta';
env.scene.add(buildTrackMeshes(track, env.quality === 'baja' ? 12 : 8));
env.scene.add(rubberMarks(track, idealLine.offset, profile));
env.scene.add(buildFurniture(track, profile));
const facilities = buildFacilities(track, DENSITY[env.quality], env.quality);
env.scene.add(facilities.group);
const park = buildPark(track, DENSITY[env.quality], env.quality, facilities.crowd);
env.scene.add(park.group);
const scenery = buildScenery(track, DENSITY[env.quality], park.blocked);
env.scene.add(scenery.group);
const landmarks = buildLandmarks(track, DENSITY[env.quality]);
env.scene.add(landmarks.group);
const decor = buildDecor(track);
env.scene.add(decor.group);
const racingLine = new RacingLine(track, profile, idealLine.offset);
env.scene.add(racingLine.mesh);
/** El circuito entero, para ocultarlo en el garaje. */
const circuit = env.scene.children.filter((o) => o instanceof THREE.Group || (o instanceof THREE.Mesh && o.scale.x === 1));

// ── Coche ────────────────────────────────────────────────────────────────
const car = new Vehicle(carConfig);
const grid = track.pointAt(track.meta.gridStart);
car.reset(grid.pos.x, grid.pos.z, grid.yaw, track);
car.setTyreTemp(85); // calentadores
let livery = settings.livery < LIVERIES.length ? settings.livery : 0;
let carView = new CarModel(car, LIVERIES[livery], { distances: OWN_LOD[quality] });
env.scene.add(carView.root);
function setLivery(i: number) {
  if (i === livery) return;
  livery = i;
  env.scene.remove(carView.root);
  carView = new CarModel(car, LIVERIES[i], { distances: OWN_LOD[quality] });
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

// ── Red ──────────────────────────────────────────────────────────────────
window.addEventListener('hashchange', () => location.reload());
const net = room ? new NetClient(room, params.get('nombre') ?? localStorage.getItem(NAME_KEY) ?? '', settings.livery, params.get('netsim'), settings.direct && params.get('directo') !== '0', trackId) : null;
const remotes = net ? new RemoteCars(env.scene, car, net, quality) : null;

// ── Interfaz ─────────────────────────────────────────────────────────────
const input = new Input();
const keyboard = new KeyboardFilter(carConfig.keyboard);
const rig = new CameraRig(track);
rig.set(settings.camera);
env.attachCamera(rig.camera);
const hud = new Hud(app, track, input, !net);
const tele = new Telemetry(app, car);
/** Ayudas del coche: las tuyas, menos las que la sala no permite. */
function syncAids() {
  if (benchmark) return; // la prueba de FPS la conduce el piloto, con todas las ayudas
  easy = settings.level === 'principiante' && !coolDown && (net?.state?.options.aids.beginner ?? true);
  car.cfg = easy ? beginnerConfig : carConfig;
  keyboard.cfg = car.cfg.keyboard;
  racingLine.profile = easy ? coach.profile : profile;
  const r = net?.state?.options.aids;
  for (const k of ['abs', 'tc', 'esc', 'autoShift'] as const) car.aids[k] = coolDown || ((easy || settings.aids[k]) && (r?.[k] ?? true));
}
const lineAllowed = () => (easy || settings.line) && (net?.state?.options.aids.line ?? true);
/** Ya ha cruzado la meta: el piloto automático lleva el coche despacio y tú miras. */
let coolDown = false;
/** Modo principiante activo: elegido y permitido por la sala. */
let easy = false;
const coach = new Coach(track, beginnerConfig, idealLine);
syncAids();
car.compound = settings.compound;
const audio = new GameAudio(settings.volumes);
/** Guarda los ajustes tras cualquier cambio (menú o teclas). */
function applySettings() {
  syncAids();
  settings.compound = car.compound;
  if (!watching) settings.camera = rig.mode;
  audio.setVolumes(settings.volumes);
  if (params.get('directo') !== '0') net?.setDirect(settings.direct);
  hud.refreshHelp();
  if (!scripted) saveSettings(settings);
}
const leaveRoom = () => { net!.leave(); setTimeout(() => goToRoom(null), 150); };
/** Otro circuito es otro mundo entero: se recarga la página con él. */
function loadCircuit(id: string) {
  const s = document.createElement('div');
  s.id = 'splash'; s.innerHTML = `<b>${trackName(id).toUpperCase()}</b><span>Preparando el circuito…</span>`;
  document.body.append(s);
  setTimeout(() => location.reload(), 60); // lo justo para que se pinte y salga lo pendiente
}
const picker = new TrackPicker(app, (id) => {
  settings.track = id;
  if (!scripted) saveSettings(settings);
  if (net) { if (net.state && id !== net.state.options.track) net.command({ t: 'options', options: { ...net.state.options, track: id } }); }
  else if (id !== trackId) loadCircuit(id);
});
const lobby = net ? new Lobby(app, net, { leave: leaveRoom, settings: () => pause.toggle(), circuit: () => picker.open(net.state?.options.track ?? trackId, 'Correr aquí') }) : null;
const raceHud = net ? new RaceHud(app, net) : null;
const timer = new LapTimer(track, cutZoneIdealTimes(track, profile, idealLine.ds));

// ── Contrarreloj: récord y fantasma, guardados en este navegador ─────────
const RECORD_KEY = `${RECORD_PREFIX}${track.meta.name}.${Math.round(track.length)}.v1`;
const ghost = net ? null : new Ghost(env.scene, car);
try {
  const saved = scripted && !params.has('record') ? null : JSON.parse(localStorage.getItem(RECORD_KEY) ?? 'null');
  if (saved && timer.importBest(saved.best)) ghost?.load(saved.ghost);
} catch { /* récord dañado: se empieza de cero */ }
function saveRecord() {
  // En una sala no se guarda: el rebufo da ventaja, y no hay fantasma que guardar
  if (net || (scripted && !params.has('record'))) return;
  try { localStorage.setItem(RECORD_KEY, JSON.stringify({ best: timer.exportBest(), ghost: ghost?.saved ?? null })); } catch { /* sin espacio o navegación privada */ }
}
const guide = net || scripted && !params.has('guia') ? null : new Guide(app, track, input, () => { settings.guided = true; applySettings(); });
// ── Menú principal y garaje (solo fuera de una sala) ─────────────────────
const studio = net || scripted ? null : new Studio(env.scene);
const menu = !studio || params.get('pista') ? null : new MainMenu(app, settings, {
  drive: () => { menu!.open(null); restartLap(); },
  guide: () => {
    menu!.open(null);
    toPlace(grid.pos.x, grid.pos.z, grid.yaw);
    track.project(car.pos.x, car.pos.z, proj, 0);
    ghost?.restart();
    guide!.start(proj.s);
  },
  level: (l) => { settings.level = l; applySettings(); },
  settings: () => pause.toggle(),
  track: trackId,
  circuit: () => picker.open(trackId, 'Elegir circuito'),
  livery: (i) => { setLivery(i); settings.livery = i; applySettings(); },
  compound: (c) => { car.compound = c; settings.compound = c; applySettings(); },
  record: () => (timer.best ? fmtTime(timer.best.time) : null),
});
const inMenu = () => menu?.screen ?? null;
const pause: PauseMenu = new PauseMenu(app, input, car, settings, quality, applySettings, room, {
  online: net && {
    leave: leaveRoom,
    get finishRace() { return net.isHost && net.state?.phase === 'race' ? () => net.command({ t: 'finish' }) : null; },
    rules: () => net.state?.options.aids ?? null,
  },
  restart: () => restartLap(),
  toMenu: menu && (() => { car.reset(grid.pos.x, grid.pos.z, grid.yaw, track); timer.abort(); ghost?.restart(); guide?.stop(); menu.open('main'); }),
  fromMenu: () => !!inMenu(),
});
if (province) pause.credit = `${province.name} · borde © Instituto Geográfico Nacional, CC BY 4.0, adaptado`;
const still = parked(car);
let podium: Podium | null = null;

/** Vuelta lanzada: a 350 m de meta y a 200 km/h, con los neumáticos en temperatura. */
function restartLap() {
  if (net) return respawn();
  guide?.stop();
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

function respawn(text = 'De vuelta a la pista') {
  if (held()) return;
  track.project(car.pos.x, car.pos.z, proj, proj.i);
  const p = track.pointAt(proj.s);
  car.reset(p.pos.x, p.pos.z, p.yaw, track);
  net?.markTeleport();
  lastReset = simTime;
  keyboard.reset();
  hud.toast(text);
}

// ?auto=1: piloto automático (pruebas y capturas) por la trazada ideal; &line=-2.5 lo lleva por un desplazamiento fijo
// (fuera de la trazada, con el perfil de velocidad del eje, que es más lento)
const pilot = params.get('auto') || benchmark ? new AutoPilot(track, params.has('line') ? computeSpeedProfile(track, carConfig) : profile, Number(params.get('pace') ?? 0.94), params.has('line') ? Number(params.get('line')) : idealLine.offset) : null;

/** Coche en su puesto, parado y listo para salir. */
function placeOnGrid(slot: number) {
  const p = gridSpot(track, slot);
  toPlace(p.pos.x, p.pos.z, p.yaw);
  for (const w of car.wheels) w.wear = 0;
}
function toPlace(x: number, z: number, yaw: number) {
  car.reset(x, z, yaw, track);
  net?.markTeleport();
  car.setTyreTemp(85);
  keyboard.reset();
  timer.abort();
  rig.set(rig.mode);
}

// ── Carrera online ───────────────────────────────────────────────────────
const serverNow = () => net!.clock.now();
const racing = () => net?.state?.phase === 'race' && !!net.me?.racing;
/** Coche retenido: en una sala solo se conduce desde que se apaga el semáforo (no hay salidas en falso). */
const held = () => !!net && !coolDown && !(racing() && serverNow() >= net.state!.start!.offAt);
/** Bots (y coches de quien ha perdido la conexión): los simula el equipo del anfitrión. */
const field = net ? new BotField(track, idealLine, carConfig) : null;
const cooler = net ? new AutoPilot(track, profile, 0.6, idealLine.offset) : null;
let watching = false;
let lapSeen = 0;
/** DRS en carrera: a menos de 1 s del coche de delante en el punto de detección, y no en la primera vuelta. */
let drsGranted = false;

function setWatching(on: boolean) {
  if (on === watching) return;
  watching = on;
  watchId = 0;
  hud.root.classList.toggle('watching', on);
  rig.set(on ? 'tv' : settings.camera);
}

let reloading = false;
if (net && remotes && lobby && field) {
  net.onJoin = (p) => { remotes.add(p); if (p.id !== net.myId && net.state?.phase === 'race') hud.toast(`${p.name} ha entrado`, 1800); };
  net.onLeave = (p) => { remotes.remove(p.id); field.remove(p.id); if (p.id !== net.myId && !p.bot) hud.toast(`${p.name} ha salido`, 1800); };
  net.onChat = () => lobby.chat(net.chat);
  net.onState = (st: RoomState, prev) => {
    // El anfitrión ha elegido otro circuito: a cargarlo. El servidor nos guarda el sitio mientras tanto
    if (st.options.track !== trackId) {
      if (reloading || !known(st.options.track)) return;
      reloading = true;
      sessionStorage.setItem(ROOM_TRACK, st.options.track);
      loadCircuit(st.options.track);
      return;
    }
    // Sala recién creada por un principiante: bots que esperan (una vez; luego decide el anfitrión)
    if (st.phase === 'lobby' && net.isHost && st.players.length === 1 && settings.level === 'principiante' && !sessionStorage.getItem(`v10club.bots.${room}`)) {
      sessionStorage.setItem(`v10club.bots.${room}`, '1');
      net.command({ t: 'options', options: { ...st.options, difficulty: 'muyfacil' } });
    }
    for (const p of st.players) {
      const old = prev?.players.find((x) => x.id === p.id);
      if (old && old.connected !== p.connected && p.id !== net.myId) hud.toast(p.connected ? `${p.name} ha vuelto` : `${p.name} ha perdido la conexión`, 1800);
      remotes.refresh(p);
    }
    if (prev && prev.hostId !== st.hostId && st.hostId === net.myId) hud.toast('Ahora eres el anfitrión', 2600);
    const me = net.me;
    if (me) setLivery(me.livery);
    // Carrera nueva, o vuelta a la sala: a la parrilla
    const newRace = st.phase === 'race' && prev?.start?.offAt !== st.start!.offAt;
    if (st.phase !== 'race' || !net.isHost) field.clear();
    for (const id of field.bots.keys()) { const p = net.players.get(id); if (p && !p.bot && p.connected) field.remove(id); } // ha vuelto
    if (newRace || (st.phase === 'lobby' && (prev?.phase !== 'lobby' || prev.players.find((x) => x.id === net.myId)?.slot !== me?.slot))) {
      coolDown = false; lapSeen = 0; drsGranted = false; drsArmed = false;
      if (me) placeOnGrid(me.slot);
      remotes.clearAll();
      if (newRace && pause.visible) pause.toggle();
      // Con `prev` nulo acabo de entrar: si me tocan los bots, el servidor me los pasa
      if (newRace && prev && net.isHost) for (const p of st.players) if (p.bot) { const g = gridSpot(track, p.slot); field.add(p.id, botProfile(p.livery), st.options.difficulty, { x: g.pos.x, z: g.pos.z, yaw: g.yaw }); }
    }
    // Podio con los que han llegado
    if (st.phase !== 'results') { podium?.dispose(rig.camera); podium = null; }
    else if (!podium) {
      const first = (st.results ?? []).filter((r) => r.time !== null).slice(0, 3);
      if (first.length) { podium = new Podium(env.scene, track, car, first); env.prepare(env.scene); }
    }
    setWatching(st.phase === 'race' && !me?.racing);
    carView.root.visible = !watching && !podium;
    syncAids();
    if (st.phase !== 'lobby' || !net.isHost) picker.close();
    lobby.update(st);
    if (pause.visible) pause.render();
  };
  net.onWelcome = (resume, again) => {
    lobby.chat(net.chat);
    // El coche está donde lo ha dejado el bot (o la página recargada); si nadie lo llevó, ya está en su sitio
    if (resume?.state && (resume.driven || !again)) {
      const s = resume.state, dt = Math.max(0, Math.min(0.3, (serverNow() - s.time) / 1000)), vel = new V3(s.vx, s.vy, s.vz);
      car.adopt({ pos: new V3(s.px, s.py, s.pz).addScaled(vel, dt), quat: new Quat(s.qx, s.qy, s.qz, s.qw), vel, angVel: new V3(s.wx, s.wy, s.wz) }, track, resume.full);
      net.markTeleport();
      keyboard.reset(); timer.abort(); rig.set(rig.mode);
      hud.toast('De vuelta: el coche es tuyo', 2400);
    }
  };
  net.onTakeover = (cars) => {
    for (const c of cars) {
      const p = net.players.get(c.id);
      if (!p || field.bots.has(c.id)) continue;
      const who = p.bot ? botProfile(p.livery) : STAND_IN, diff = p.bot ? net.state!.options.difficulty : 'media';
      const lap = net.standings.find((r) => r.id === c.id)?.lap ?? 0, seen = remotes.remotes.get(c.id), s = c.state;
      // Mejor lo que se está viendo (ya predicho hasta ahora) que el último estado recibido
      const pose = seen?.valid ? { pos: seen.sample.pos.clone(), quat: seen.sample.quat.clone(), vel: seen.sample.vel.clone(), angVel: seen.sample.angVel.clone() }
        : s && { pos: new V3(s.px, s.py, s.pz), quat: new Quat(s.qx, s.qy, s.qz, s.qw), vel: new V3(s.vx, s.vy, s.vz), angVel: new V3(s.wx, s.wy, s.wz) };
      const g = gridSpot(track, p.slot);
      const b = field.add(c.id, who, diff, pose ? { pose, internals: c.full } : { x: g.pos.x, z: g.pos.z, yaw: g.yaw }, lap);
      b.teleports = (s?.flags ?? 0) & 3;
    }
  };
  // Con la pestaña oculta la carrera sigue: el hilo de red marca el paso
  net.onTick = () => { if (document.hidden) advance(false); };
  document.addEventListener('visibilitychange', () => net.background(document.hidden));
}

/** Una vez por fotograma: semáforo, avisos, bandera amarilla y llegada. */
function raceFrame(now: number) {
  if (!net || !remotes || !raceHud) return;
  raceHud.update(now);
  const st = net.state;
  if (st?.phase !== 'race') { raceHud.lights(null); raceHud.yellow(false); facilities.setStartLights(0); return; }
  const t = serverNow(), { lightsAt, offAt } = st.start!;
  const lit = t < lightsAt || t >= offAt ? 0 : Math.min(5, Math.floor((t - lightsAt) / 1000) + 1);
  raceHud.lights(t < offAt + 900 ? lit : null);
  facilities.setStartLights(lit);
  for (const r of net.standings) if (r.status === 'finished') field!.bots.get(r.id)?.driver.coolDown();
  const mine = net.standings.find((r) => r.id === net.myId);
  if (mine && mine.lap !== lapSeen && mine.status === 'run') {
    if (mine.lap === st.options.laps && st.options.laps > 1) hud.toast('Última vuelta', 3500, 'record');
    lapSeen = mine.lap;
  }
  if (mine?.status === 'finished' && !coolDown) {
    coolDown = true;
    syncAids();
    setWatching(true);
    hud.toast(`Meta: ${net.standings.indexOf(mine) + 1}.º`, 5000, 'record');
  }
  // Bandera amarilla: coche casi parado en los próximos 450 m
  let slow = false;
  if (t > offAt + 12000 && !watching) for (const [id, r] of remotes.remotes) if (r.valid && net.standings.find((x) => x.id === id)?.status === 'run' && Math.hypot(r.sample.vel.x, r.sample.vel.z) < 14 && ahead(r.sample.pos) < 450) slow = true;
  raceHud.yellow(slow);
}
/** Metros por delante de tu coche, siguiendo la pista. */
function ahead(p: V3) { track.project(p.x, p.z, wproj); return (wproj.s - proj.s + track.length) % track.length; }
/** En el punto de detección: ¿hay un coche a menos de 1 s por delante? */
function detectDrs(prevS: number) {
  for (const d of track.meta.drsDetection) {
    if (!(prevS < d && proj.s >= d && proj.s - prevS < 50)) continue;
    drsGranted = false;
    if (lapSeen >= 2) for (const r of remotes!.remotes.values()) if (r.valid && ahead(r.sample.pos) < Math.max(20, car.telemetry.speed)) drsGranted = true;
  }
}

// Espectador: el coche con la pelea más apretada (mejor cuanto más adelante); cambia como mucho cada 9 s
let watchId = 0, watchAt = 0;
function watched(now: number) {
  if (!watching || !net || !remotes) return null;
  const cur = remotes.remotes.get(watchId);
  if (!cur?.valid || now - watchAt > 9000) {
    let best = Infinity, id = 0;
    net.standings.forEach((r, i) => {
      if (r.status !== 'run' || !remotes.remotes.get(r.id)?.valid) return;
      const score = Math.min(r.interval ?? 6, net.standings[i + 1]?.interval ?? 6, 6) + i * 0.4;
      if (score < best) { best = score; id = r.id; }
    });
    if (!id) for (const [k, r] of remotes.remotes) if (r.valid) { id = k; break; }
    if (id !== watchId) rig.set(rig.mode);
    watchId = id; watchAt = now;
  }
  return remotes.remotes.get(watchId) ?? null;
}

// Registro para la prueba E2E de red (?rec=1)
const rec = params.get('rec') ? { own: [] as number[][], seen: [] as number[][] } : null;

let lastFull = 0;
/** Un paso de los coches que lleva este equipo como anfitrión. */
function stepBots(t: number) {
  const others: Outsider[] = [];
  if (racing()) others.push({ id: net!.myId, pos: car.pos, quat: car.quat, vel: car.vel, latencyMs: 0, human: !coolDown });
  for (const [id, r] of remotes!.remotes) if (r.valid && !field!.bots.has(id)) others.push({ id, ...remotes!.poseAt(r, t), latencyMs: Math.max(1, remotes!.latency(id)), human: net!.players.get(id)?.bot === false && net!.standings.find((x) => x.id === id)?.status === 'run' });
  field!.step(DT, (t - net!.state!.start!.offAt) / 1000, t, others, net!.state!.options.collisions);
  for (const b of field!.bots.values()) net!.sendCar(b.car, t, b.id, b.teleports);
}

let aero: ReturnType<RemoteCars['aero']> | undefined;
/** Espectador sin coche en pista (ha entrado con la carrera empezada). */
const watchingOnly = () => watching && !coolDown;

/** ¿Hay sitio para reaparecer sin caerle encima a otro? */
function clearHere() {
  const p = track.pointAt(proj.s).pos;
  if (remotes) for (const r of remotes.remotes.values()) if (r.valid && Math.hypot(r.sample.pos.x - p.x, r.sample.pos.z - p.z) < 14) return false;
  return true;
}

function physicsStep(stepServerTime: number) {
  const shiftUp = input.consume('shiftUp'), shiftDown = input.consume('shiftDown');
  const hold = held();
  car.allowReverse = !hold; // con el freno pisado en la parrilla, sin marcha atrás automática
  if (hold) {
    // El pedal ya cuenta: al apagarse las luces, el gas que lleves pisado entra de golpe
    keyboard.update(DT, { left: false, right: false, throttle: input.held('throttle'), brake: false }, 0, vin);
    vin.steer = 0; vin.throttle = 0; vin.brake = 1;
  } else if (coolDown) cooler!.update(car, vin);
  else if (pilot) pilot.update(car, vin);
  else keyboard.update(DT, { left: input.held('left'), right: input.held('right'), throttle: input.held('throttle'), brake: input.held('brake') }, car.telemetry.speed, vin);
  coach.braking = false;
  if (easy && !hold && !coolDown && !pilot) coach.assist(car, proj, vin);
  vin.shiftUp = shiftUp; vin.shiftDown = shiftDown;
  // DRS: libre en las zonas en contrarreloj; en carrera, solo a menos de 1 s del de delante. Se cierra al frenar
  const prevS = proj.s;
  track.project(car.pos.x, car.pos.z, proj, proj.i);
  // Rescate: del principiante, y del piloto automático de las pruebas (que no sabe pulsar R)
  if ((easy || pilot) && !hold && !coolDown && !watchingOnly() && coach.needsRescue(car, proj, pilot ? vin.throttle > 0.1 : input.held('throttle'), DT) && clearHere()) respawn('Te hemos devuelto a la pista');
  if (net) detectDrs(prevS);
  const inZone = track.inDrsZone(proj.s) && (!net || drsGranted);
  if (!inZone) drsArmed = false;
  if (input.consume('drs') && inZone) drsArmed = !drsArmed;
  if (vin.brake > 0.05) drsArmed = false;
  car.drsAllowed = inZone;
  vin.drs = drsArmed;
  remotes?.applyContacts(car, DT, stepServerTime);
  car.step(DT, vin, track, aero);
  if (net && !watchingOnly()) {
    net.sendCar(car, stepServerTime);
    if (rec && net.clock.synced) rec.own.push([stepServerTime, car.pos.x, car.pos.y, car.pos.z]);
  }
  if (field?.bots.size) stepBots(stepServerTime);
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
    if (l === timer.best) { ghost?.keep(); saveRecord(); hud.toast(`${net ? 'Tu mejor vuelta' : prev ? 'Nuevo récord' : 'Primera referencia'}  ${fmtTime(l.time)}${gap}`, 4000, 'record'); }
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
let framesSincePrepare = 0, menuWas = false;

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
const me: MapDot = { x: 0, z: 0, color: hex(LIVERIES[0].base), me: true };
function mapDots(): MapDot[] {
  me.x = tPos.x; me.z = tPos.z;
  const dots: MapDot[] = [];
  if (net && remotes) {
    for (const r of remotes.remotes.values()) if (r.valid) dots.push({ x: r.sample.pos.x, z: r.sample.pos.z, color: hex(r.info.color) });
  }
  me.color = hex(LIVERIES[livery].base);
  if (!watchingOnly()) dots.push(me);
  return dots;
}
/** Dónde hay coches (a ras de suelo): el desenfoque los deja nítidos. */
function* carSpots() {
  const h = car.cfg.cgHeight;
  if (!watchingOnly()) yield { x: tPos.x, y: tPos.y - h, z: tPos.z };
  if (remotes) for (const r of remotes.remotes.values()) if (r.valid) yield { x: r.sample.pos.x, y: r.sample.pos.y - h, z: r.sample.pos.z };
}
const tPos = new THREE.Vector3(), tQuat = new THREE.Quaternion();
const wPos = new THREE.Vector3(), wQuat = new THREE.Quaternion(), NOWHERE = new THREE.Vector3(0, -1e6, 0);
if (lobby) lobby.onProfile = (name, l) => { if (scripted) return; localStorage.setItem(NAME_KEY, name); settings.livery = l; saveSettings(settings); };

/** Cámara de los menús: rodea el coche, en la parrilla o en el plató, y lo deja a la derecha del menú. */
function menuCamera(screen: 'main' | 'garage', t: number) {
  const cam = rig.camera, w = innerWidth, h = innerHeight, garage = screen === 'garage';
  const c = wPos.copy(garage ? studio!.center : tPos);
  if (garage) {
    c.y += studio!.top + carConfig.cgHeight;
    carView.update(c, wQuat.setFromAxisAngle(UP, t * 0.3), carVisualStill);
  }
  const a = garage ? 2.6 : grid.yaw + 0.75 + Math.sin(t * 0.07) * 0.5, d = garage ? 7.6 : 9;
  cam.position.set(c.x + Math.sin(a) * d, c.y + (garage ? 1.5 : 1.05), c.z + Math.cos(a) * d);
  cam.up.copy(UP);
  cam.near = 0.3; cam.fov = garage ? 44 : 46;
  cam.lookAt(c.x, c.y + (garage ? 0.1 : 0.35), c.z);
  if (w > 900) cam.setViewOffset(w, h, -w * 0.2, 0, w, h); else cam.clearViewOffset();
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
}
const UP = new THREE.Vector3(0, 1, 0);
const carVisualStill: CarVisual = { ...still, get compound() { return car.compound; } };

function frame() {
  requestAnimationFrame(frame);
  advance(true);
}

/** Un avance del juego; `draw` falso: solo la simulación (pestaña oculta). */
function advance(draw: boolean) {
  // Un solo reloj (performance.now) para la física y su hora de servidor; la marca
  // de requestAnimationFrame puede ir muy por detrás en un fotograma lento.
  const now = performance.now();
  // Tras un tirón, la física se pone al día hasta 250 ms (en online el tiempo no se para)
  const frameMs = now - last;
  const dt = Math.min(params.get('fast') ? 5 : 0.25, frameMs / 1000);
  last = now;
  const screen = inMenu();
  if (input.consume('pause')) { if (screen === 'garage' && !pause.visible) menu!.open('main'); else if (!screen || pause.visible) pause.toggle(); }
  if (screen) input.clear();
  if (input.consume('telemetry')) tele.toggle();
  if (input.consume('camera') && watching) watchAt = -Infinity;
  else if (input.consume('camera')) { rig.next(); applySettings(); hud.toast(CAMERA_NAMES[rig.mode], 900); }
  if (input.consume('reset')) respawn();
  if (input.consume('restart')) restartLap();
  const aidKeys: [Parameters<typeof input.consume>[0], () => void, string][] = [
    ['aidAbs', () => (settings.aids.abs = !settings.aids.abs), 'ABS'],
    ['aidTc', () => (settings.aids.tc = !settings.aids.tc), 'Control de tracción'],
    ['aidEsc', () => (settings.aids.esc = !settings.aids.esc), 'Estabilidad'],
    ['aidGear', () => (settings.aids.autoShift = !settings.aids.autoShift), 'Cambio automático'],
    ['aidLine', () => (settings.line = !settings.line), 'Trazada'],
  ];
  for (const [a, f, name] of aidKeys) if (input.consume(a)) {
    if (easy) { hud.toast('En modo Principiante las ayudas van siempre puestas', 2000); continue; }
    f();
    applySettings();
    const rule = net?.state?.options.aids, key = ({ aidAbs: 'abs', aidTc: 'tc', aidEsc: 'esc', aidGear: 'autoShift', aidLine: 'line' } as const)[a as 'aidAbs'];
    if (rule && !rule[key]) { hud.toast(`${name}: no permitida en esta sala`); continue; }
    const on = a === 'aidLine' ? settings.line : { aidAbs: car.aids.abs, aidTc: car.aids.tc, aidEsc: car.aids.esc, aidGear: car.aids.autoShift }[a as string];
    hud.toast(`${name}: ${on ? 'sí' : 'no'}`);
  }

  const t0 = performance.now();
  // En una sala la carrera no se para
  const paused = (pause.visible || !!screen) && !net;
  if (!paused) {
    acc += dt;
    aero = remotes?.aero(car);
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
  car.interpolate(paused ? 1 : acc / DT, pos, quat);
  tPos.set(pos.x, pos.y, pos.z);
  tQuat.set(quat.x, quat.y, quat.z, quat.w);
  carView.update(tPos, tQuat, carVisual, dt);
  if (remotes && net) {
    remotes.update(dt * 1000, watching ? NOWHERE : tPos);
    if (rec && net.clock.synced) for (const [id, r] of remotes.remotes) if (r.valid) rec.seen.push([r.renderTime, id, r.sample.pos.x, r.sample.pos.y, r.sample.pos.z, r.sample.extrapolating ? 1 : 0, net.clock.now() - (performance.timeOrigin + performance.now())]);
  }
  raceFrame(now);
  // Estado interno de mis coches, por si otro tiene que tomarlos
  if (net && net.state?.phase === 'race' && (racing() || field!.bots.size) && now - lastFull > 1000) {
    lastFull = now;
    net.command({ t: 'full', cars: [...(racing() ? [{ id: net.myId, data: car.internals() }] : []), ...[...field!.bots.values()].map((b) => ({ id: b.id, data: b.car.internals() }))] });
  }
  if (!draw) return;
  hud.root.classList.toggle('hidden', !!screen || !!podium);
  raceHud?.root.classList.toggle('hidden', !!podium);
  if (podium && remotes) for (const r of remotes.remotes.values()) r.view.root.visible = false;
  if (studio) { studio.root.visible = screen === 'garage'; for (const o of circuit) o.visible = screen !== 'garage'; }
  const seen = watched(now);
  carView.helmet.visible = rig.mode !== 'cockpit';
  if (podium) podium.update(dt, rig.camera);
  else if (screen) menuCamera(screen, now / 1000);
  else if (freeCam.pos && freeCam.target) {
    // Cámara libre (capturas del recorrido y depuración)
    rig.camera.position.fromArray(freeCam.pos);
    rig.camera.lookAt(new THREE.Vector3().fromArray(freeCam.target));
    rig.camera.near = 0.5;
    if (freeCam.fov) rig.camera.fov = freeCam.fov;
    rig.camera.updateProjectionMatrix();
  } else if (seen) {
    const { pos: p, quat: q, vel: v } = seen.sample;
    rig.update(dt, wPos.set(p.x, p.y, p.z), wQuat.set(q.x, q.y, q.z, q.w), { speed: Math.hypot(v.x, v.z), gLong: 0, gLat: 0, rough: 0, impact: 0 });
  } else {
    const rough = car.wheels.reduce((a, w) => a + (w.contact && w.material !== 'asphalt' ? 0.25 : 0), 0);
    rig.update(dt, tPos, tQuat, { speed: Math.abs(car.telemetry.speed), gLong: car.telemetry.gLong, gLat: car.telemetry.gLat, rough, impact: audio.impact });
  }
  const lapT = simTime - timer.lapStart;
  if (!screen && menuWas) rig.camera.clearViewOffset();
  menuWas = !!screen;
  ghost?.update(lapT, settings.ghost && !screen, tPos);
  const crowd = nearStand(track, proj.s, 1) || nearStand(track, proj.s, -1) ? 1 : 0.12;
  audio.update(dt, rig.camera, rig.mode, car, podium ? [] : rivalSources(), track.meta.pits ? (podium ? 1 : crowd) : 0, paused || !!bench, !seen && !podium);
  scenery.update(rig.camera);
  decor.update(now / 1000);
  landmarks.update(now / 1000);
  park.update(now / 1000);
  // Celebración desde que el primero cruza la meta hasta que se vuelve a la sala
  park.celebrate(!!podium || !!net?.standings.some((r) => r.status === 'finished') && net.state?.phase === 'race');
  facilities.crowd.update(now / 1000, rig.camera.position, carSpots(), !!podium);
  const lt = timer.current(simTime);
  facilities.update(now / 1000, !Number.isNaN(timer.lapStart) ? `${Math.floor(lt / 60)}:${(lt % 60).toFixed(0).padStart(2, '0')}` : 'CONTRARRELOJ');
  if (++framesSincePrepare > 120) { framesSincePrepare = 0; env.prepare(env.scene); }
  const showLine = lineAllowed() && !watching && !screen && !podium;
  racingLine.mesh.visible = showLine;
  if (showLine) racingLine.update(proj.s, Math.abs(car.telemetry.speed), easy ? 15 : 32);
  hud.update(dt, car, timer, simTime, car.aids, track.inDrsZone(proj.s) && (!net || drsGranted), timer.delta(proj.s, simTime), mapDots(), racing() ? `Vuelta ${Math.max(1, lapSeen)}/${net!.state!.options.laps}` : null);
  hud.coach(coach.braking && !screen && !paused);
  guide?.update({ s: proj.s, speed: car.telemetry.speed, drsZone: track.inDrsZone(proj.s), drsOpen: car.drsPos > 0.5 }, now, !screen && !pause.visible);
  tele.draw();
  const t1 = performance.now();
  if (env.blur) {
    env.blur.enabled = settings.motionBlur && !screen && !podium && !paused;
    if (env.blur.enabled) env.blur.setCars(carSpots());
  }
  env.render(rig.camera);
  if (settings.dynamicRes && !pause.visible && !probe && governor?.frame(frameMs)) env.setResolution(governor.scale);
  const probed = probe?.frame(frameMs);
  if (typeof probed === 'number') probeDone(probed);
  const rep = bench?.frame(frameMs, physMs, performance.now() - t1);
  if (rep) { bench = null; showReport(rep); }
}
requestAnimationFrame(() => { frame(); requestAnimationFrame(() => document.getElementById('splash')?.remove()); });

// Ganchos para pruebas automáticas (capturas): ?auto=1 conduce con un piloto simple.
(window as unknown as Record<string, unknown>).__v10 = { car, look, coach, guide, get easy() { return easy; }, respawn, track, park, freeCam, idealLine, facilities, input, timer, rig, tele, settings, pause, audio, ghost, hud, governor, restartLap, net, remotes, rec, get watchId() { return watchId; }, get coolDown() { return coolDown; }, field, get livery() { return livery; }, get carView() { return carView; }, env, menu, get podium() { return podium; }, showPodium(first: Winner[]) { podium = new Podium(env.scene, track, car, first); env.prepare(env.scene); } };
