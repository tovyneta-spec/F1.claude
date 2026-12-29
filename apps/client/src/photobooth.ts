import * as THREE from 'three';
import { Vehicle } from '@v10/physics';
import { LIVERIES } from '@v10/shared';
import { carConfig } from '../../../config/car.config';
import { Environment } from './render/environment';
import { CarModel, dimsOf, lodTriangles, type CarVisual } from './render/car/carModel';

/**
 * Photobooth del coche (fase 4): el coche solo, sobre una cuadrícula con la
 * caja de 5,5 × 2 × 0,95 m y los ejes a 3,6 m, desde cinco vistas.
 * URL: ?vista=perfil|frente|planta|tres-cuartos|cockpit|galeria&deco=0..9&lod=0..2&dir=grados&drs=1
 */
type View = 'perfil' | 'frente' | 'planta' | 'tres-cuartos' | 'cockpit' | 'galeria';
const VIEWS: View[] = ['perfil', 'frente', 'planta', 'tres-cuartos', 'cockpit'];
const NAMES: Record<View, string> = { perfil: 'Perfil', frente: 'Frente', planta: 'Planta', 'tres-cuartos': 'Tres cuartos', cockpit: 'Cockpit', galeria: 'Galería de decoraciones' };

const params = new URLSearchParams(location.search);
let view = (params.get('vista') as View) ?? 'tres-cuartos';
let deco = Number(params.get('deco') ?? 0);
let lod = Number(params.get('lod') ?? 0);
let steerDeg = Number(params.get('dir') ?? 0);
let drs = params.get('drs') === '1' ? 1 : 0;

const cfg = carConfig;
const vehicle = new Vehicle(cfg);
const dims = dimsOf(vehicle);
const tris = lodTriangles(dims);
const a = cfg.wheelbase * (1 - cfg.frontWeight), b = cfg.wheelbase * cfg.frontWeight;

const app = document.getElementById('app')!;
const info = document.getElementById('info')!;
const env = new Environment(app);
env.scene.fog = null;
const scene = env.scene;

// Suelo claro de estudio
const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x8d9096, roughness: 0.85 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
// Sol de estudio propio (el juego usa sombras en cascada; aquí basta un foco fijo)
const sun = new THREE.DirectionalLight(0xffc48a, 3.2);
sun.position.set(0.34, 0.087, -0.936).multiplyScalar(200);
sun.castShadow = true;
sun.shadow.camera.left = -6; sun.shadow.camera.right = 6; sun.shadow.camera.top = 6; sun.shadow.camera.bottom = -6;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 400;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
sun.shadow.mapSize.set(4096, 4096);
scene.add(sun, sun.target);

// Estado estático de las ruedas (suspensión en su sitio)
function staticVisual(): CarVisual {
  const s = cfg.suspension, steer = (steerDeg * Math.PI) / 180;
  const wheels = vehicle.wheels.map((w) => ({
    compression: (w.front ? cfg.mass * 9.81 * cfg.frontWeight : cfg.mass * 9.81 * (1 - cfg.frontWeight)) / 2 / (w.front ? s.front.stiffness : s.rear.stiffness),
    contact: true, steerAngle: w.front ? steer : 0, spin: 0, discTemp: 300,
  }));
  return { wheels, drsPos: drs, brake: 0, rpm: 15800, gear: 6, delta: -0.214, compound: 'soft', resetAge: Infinity };
}

// ── Cuadrícula de referencia ───────────────────────────────────────────────
const gridGroup = new THREE.Group();
scene.add(gridGroup);
const lineMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthTest: false });
const boxMat = new THREE.LineBasicMaterial({ color: 0xffd23f, depthTest: false });
const axleMat = new THREE.LineBasicMaterial({ color: 0x3ec5ff, depthTest: false });
const depthLine = (m: THREE.LineBasicMaterial) => { const c = m.clone(); c.depthTest = true; return c; };
function lines(pts: number[][], mat: THREE.LineBasicMaterial) {
  // En tres cuartos la cuadrícula del suelo queda tapada por el coche
  if (view === 'tres-cuartos') mat = depthLine(mat);
  const g = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const l = new THREE.LineSegments(g, mat);
  l.renderOrder = 10;
  gridGroup.add(l);
}
const tags: { el: HTMLDivElement; p: THREE.Vector3 }[] = [];
function tag(text: string, p: THREE.Vector3) {
  const el = document.createElement('div');
  el.className = 'tag';
  el.textContent = text;
  document.body.appendChild(el);
  tags.push({ el, p });
}

let measured = new THREE.Vector3(), center = new THREE.Vector3();
function buildGrid() {
  gridGroup.clear();
  for (const t of tags) t.el.remove();
  tags.length = 0;
  if (view === 'galeria' || view === 'cockpit' || params.get('cuadricula') === '0') return;
  const L = 5.5, W = 2, H = 0.95, zc = center.z;
  const z0 = zc - L / 2, z1 = zc + L / 2;
  const g: number[][] = [];
  if (view === 'planta' || view === 'tres-cuartos') {
    const y = 0.003;
    for (let x = -1.5; x <= 1.5001; x += 0.5) g.push([x, y, z0 - 0.5], [x, y, z1 + 0.5]);
    for (let z = Math.ceil(z0 - 0.5); z <= z1 + 0.5; z += 0.5) g.push([-1.5, y, z], [1.5, y, z]);
    lines(g, lineMat);
    lines([[-W / 2, y, z0], [W / 2, y, z0], [W / 2, y, z0], [W / 2, y, z1], [W / 2, y, z1], [-W / 2, y, z1], [-W / 2, y, z1], [-W / 2, y, z0]], boxMat);
    lines([[-1.3, y, a], [1.3, y, a], [-1.3, y, -b], [1.3, y, -b]], axleMat);
    if (view === 'planta') {
      tag('5,5 m', new THREE.Vector3(1.35, 0, zc));
      tag('2 m', new THREE.Vector3(0, 0, z1 + 0.3));
      tag('batalla 3,6 m', new THREE.Vector3(-1.55, 0, (a - b) / 2));
    }
  } else if (view === 'perfil') {
    const x = 1.4; // detrás del coche visto desde el lado derecho
    for (let y = 0; y <= 1.5001; y += 0.25) g.push([x, y, z0 - 0.5], [x, y, z1 + 0.5]);
    for (let z = Math.ceil(z0 - 0.5); z <= z1 + 0.5; z += 0.5) g.push([x, 0, z], [x, 1.5, z]);
    lines(g, lineMat);
    lines([[x, 0, z0], [x, H, z0], [x, H, z0], [x, H, z1], [x, H, z1], [x, 0, z1], [x, 0, z1], [x, 0, z0]], boxMat);
    lines([[x, 0, a], [x, 1.1, a], [x, 0, -b], [x, 1.1, -b]], axleMat);
    tag('5,5 m', new THREE.Vector3(x, H + 0.12, zc));
    tag('0,95 m', new THREE.Vector3(x, H / 2, z1 + 0.28));
    tag('batalla 3,6 m', new THREE.Vector3(x, 1.22, (a - b) / 2));
  } else if (view === 'frente') {
    const z = -3.2;
    for (let y = 0; y <= 1.5001; y += 0.25) g.push([-1.5, y, z], [1.5, y, z]);
    for (let x = -1.5; x <= 1.5001; x += 0.25) g.push([x, 0, z], [x, 1.5, z]);
    lines(g, lineMat);
    lines([[-W / 2, 0, z], [-W / 2, H, z], [-W / 2, H, z], [W / 2, H, z], [W / 2, H, z], [W / 2, 0, z], [W / 2, 0, z], [-W / 2, 0, z]], boxMat);
    tag('2 m', new THREE.Vector3(0, H + 0.1, z));
    tag('0,95 m', new THREE.Vector3(1.22, H / 2, z));
  }
}

// ── Coches ─────────────────────────────────────────────────────────────────
let cars: CarModel[] = [];
function buildCars() {
  for (const c of cars) scene.remove(c.root);
  cars = [];
  const list = view === 'galeria' ? LIVERIES.map((_, i) => i) : [deco];
  list.forEach((d, i) => {
    const m = new CarModel(vehicle, LIVERIES[d]);
    m.forceLevel(view === 'galeria' ? 0 : lod);
    const pos = view === 'galeria' ? new THREE.Vector3((i % 5) * 3.2 - 6.4, cfg.cgHeight, Math.floor(i / 5) * -7.5 + 3) : new THREE.Vector3(0, cfg.cgHeight, 0);
    m.update(pos, new THREE.Quaternion(), staticVisual(), 1);
    if (view === 'cockpit') m.helmet.visible = false;
    scene.add(m.root);
    cars.push(m);
    if (view === 'galeria') tag(`${LIVERIES[d].team} · ${LIVERIES[d].number}`, pos.clone().add(new THREE.Vector3(0, 1.25, 0)));
  });
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(cars[0].root);
  measured = box.getSize(new THREE.Vector3());
  center = box.getCenter(new THREE.Vector3());
}

// ── Cámaras ────────────────────────────────────────────────────────────────
const persp = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.03, 500);
const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
let camera: THREE.Camera = persp;
let orbit = Number(params.get('giro') ?? 0);
const zoom = Number(params.get('zoom') ?? 1);
function setCamera() {
  const asp = innerWidth / innerHeight;
  const zc = center.z;
  if (view === 'perfil' || view === 'frente' || view === 'planta') {
    const span = view === 'frente' ? 3.0 : 6.6;
    ortho.left = -span / 2; ortho.right = span / 2; ortho.top = span / 2 / asp; ortho.bottom = -span / 2 / asp;
    // Perfil desde el lado derecho (−x) para que el morro quede a la derecha de la imagen
    if (view === 'perfil') { ortho.position.set(-12, 0.55, zc); ortho.up.set(0, 1, 0); ortho.lookAt(0, 0.55, zc); }
    if (view === 'frente') { ortho.position.set(0, 0.6, 12); ortho.up.set(0, 1, 0); ortho.lookAt(0, 0.6, 0); }
    if (view === 'planta') { ortho.position.set(0, 12, zc); ortho.up.set(1, 0, 0); ortho.lookAt(0, 0, zc); }
    ortho.updateProjectionMatrix();
    camera = ortho;
  } else if (view === 'cockpit') {
    persp.fov = 72;
    persp.position.set(0, cfg.cgHeight + 0.475, 0.46);
    persp.up.set(0, 1, 0);
    persp.lookAt(0, cfg.cgHeight + 0.38, 3);
    camera = persp;
  } else if (view === 'galeria') {
    persp.fov = 30;
    persp.position.set(10, 9, 16);
    persp.lookAt(0, 0, -0.8);
    camera = persp;
  } else {
    persp.fov = 30;
    const ang = 0.72 + orbit;
    persp.position.set(Math.sin(ang) * 9.5 / zoom, 2.6 / zoom + 0.38, zc + Math.cos(ang) * 9.5 / zoom);
    persp.lookAt(0, 0.38, zc);
    camera = persp;
  }
  persp.aspect = asp;
  persp.updateProjectionMatrix();
}

function updateInfo() {
  const l = LIVERIES[deco];
  info.innerHTML = view === 'galeria'
    ? `<b>Sierra 125 · photobooth</b><br>${NAMES[view]}: 10 equipos ficticios`
    : `<b>Sierra 125 · photobooth</b> — ${NAMES[view]}<br>` +
      `Decoración: <b>${l.team}</b> · nº ${l.number} · LOD${lod} (${tris[lod].toLocaleString('es-ES')} triángulos)<br>` +
      `Medidas del modelo: <b>${measured.z.toFixed(2).replace('.', ',')} × ${measured.x.toFixed(2).replace('.', ',')} × ${measured.y.toFixed(2).replace('.', ',')} m</b> (objetivo 5,5 × 2 × 0,95) · batalla ${cfg.wheelbase.toFixed(1).replace('.', ',')} m` +
      (steerDeg ? ` · dirección ${steerDeg}°` : '') + (drs ? ' · DRS abierto' : '');
}

function rebuild() { buildCars(); buildGrid(); setCamera(); updateInfo(); }
rebuild();

const v = new THREE.Vector3();
let frames = 0;
function frame() {
  requestAnimationFrame(frame);
  env.renderer.render(scene, camera);
  for (const t of tags) {
    v.copy(t.p).project(camera);
    t.el.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`;
    t.el.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
    t.el.style.display = v.z < 1 ? '' : 'none';
  }
  if (++frames === 3) (window as unknown as Record<string, unknown>).__ready = true;
}
requestAnimationFrame(frame);
window.addEventListener('resize', () => { env.renderer.setSize(innerWidth, innerHeight); setCamera(); });

// Teclas y arrastre para mirarlo a mano
window.addEventListener('keydown', (e: KeyboardEvent) => {
  const k = e.key.toLowerCase();
  if (k >= '1' && k <= '5') view = VIEWS[Number(k) - 1];
  else if (k === 'g') view = 'galeria';
  else if (k === 'arrowright') deco = (deco + 1) % LIVERIES.length;
  else if (k === 'arrowleft') deco = (deco + LIVERIES.length - 1) % LIVERIES.length;
  else if (k === 'l') lod = (lod + 1) % 3;
  else if (k === 'd') drs = 1 - drs;
  else if (k === 's') steerDeg = steerDeg ? 0 : 18;
  else return;
  rebuild();
});
let drag: number | null = null;
window.addEventListener('pointerdown', (e: PointerEvent) => { drag = e.clientX; });
window.addEventListener('pointerup', () => { drag = null; });
window.addEventListener('pointermove', (e: PointerEvent) => { if (drag === null || view !== 'tres-cuartos') return; orbit += (e.clientX - drag) * 0.01; drag = e.clientX; setCamera(); });
