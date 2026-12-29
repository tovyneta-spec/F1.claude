import * as THREE from 'three';
import type { Track } from '@v10/track';
import { strip } from '../trackMesh';
import { checkerTexture } from '../textures';
import { groundMaterial } from '../pbr';
import { box, clearance, groundY, inPitArea, mergeGeometries, placeAt, placed, projectPoint, rng, themeColor } from './common';

const GRAPHITE = 0x2b3135, WHITE = 0xf4f6f7, PETROL = 0x1c5f78;

function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export interface Facilities {
  group: THREE.Group;
  /** Reloj de animación del público (lo comparten las zonas de fans). */
  crowd: { uTime: { value: number } };
  /** Enciende n luces rojas del semáforo de salida (0 = apagado). */
  setStartLights(n: number): void;
  /** Animación (público, pantallas). */
  update(time: number, info: string): void;
}

/** Boxes, portal de meta con semáforo, pantallas, plaza a cuadros y gradas con público. */
export function buildFacilities(track: Track, density = 1): Facilities {
  const group = new THREE.Group();
  group.name = 'instalaciones';
  const pits = track.meta.pits;
  if (pits) buildPits(track, pits, group);
  const lights = buildPortal(track, group);
  const screens = buildScreens(track, group);
  buildPlaza(track, group);
  const crowd = buildGrandstands(track, group, density);
  let lastInfo = '';
  return {
    group, crowd: crowd.uniforms,
    setStartLights(n) { lights.forEach((m, k) => { m.emissive.setHex(0xff0d04); m.emissiveIntensity = k < n ? 1.6 : 0; m.color.setHex(k < n ? 0xff2a1a : 0x2a0808); }); },
    update(time, info) {
      crowd.uniforms.uTime.value = time;
      if (info !== lastInfo) { lastInfo = info; screens.forEach((s) => s(info, time)); }
    },
  };
}

/** Carril de boxes detrás del muro y edificio de garajes (solo decorado: las paradas quedan fuera del alcance). */
function buildPits(track: Track, pits: { from: number; to: number; side: 1 | -1 }, group: THREE.Group) {
  const side = pits.side;
  const inPits = (i: number) => { const s = track.s[i]; return pits.from <= pits.to ? s >= pits.from && s <= pits.to : s >= pits.from || s <= pits.to; };
  const wall = (i: number) => (side > 0 ? track.barrierL[i] : track.barrierR[i]);
  const lane = strip(track, (i) => side * (wall(i) + 0.6), (i) => side * (wall(i) + 12), inPits, 0.02, 14, 14, undefined, false);
  const laneMesh = new THREE.Mesh(lane, groundMaterial('ASFALTO', 2.5, { color: new THREE.Color(1.2, 1.2, 1.2) }));
  laneMesh.receiveShadow = true;
  group.add(laneMesh);
  // Línea blanca del carril
  const line = strip(track, (i) => side * (wall(i) + 6.1), (i) => side * (wall(i) + 6.3), inPits, 0.03, 10, undefined, undefined, false);
  group.add(new THREE.Mesh(line, new THREE.MeshStandardMaterial({ color: WHITE, roughness: 0.6 })));

  const len = ((pits.to - pits.from) + track.length) % track.length;
  const GW = 12; // ancho de garaje
  const count = Math.floor(len / GW);
  const body: THREE.BufferGeometry[] = [];
  const doorGeo: THREE.BufferGeometry[] = [];
  for (let k = 0; k < count; k++) {
    const s = pits.from + (k + 0.5) * GW;
    const i = track.indexAt(((s % track.length) + track.length) % track.length);
    const p = placeAt(track, s, side * (wall(i) + 13 + 7));
    const yaw = p.yaw;
    const tw = -side; // hacia la pista en X local
    body.push(placed(box(14, 8, GW - 0.05), p.pos, yaw, GRAPHITE));
    body.push(placed(box(14.4, 1.2, GW, 0, 8, 0), p.pos, yaw, WHITE));
    body.push(placed(box(14.6, 0.6, GW, 0, 9.2, 0), p.pos, yaw, PETROL));
    // Piso de hospitalidad con cristal oscuro y voladizo sobre el carril
    body.push(placed(box(12, 3.5, GW, tw * 1, 9.8, 0), p.pos, yaw, 0x3d4a52));
    body.push(placed(box(18, 0.4, GW, tw * 2, 13.3, 0), p.pos, yaw, WHITE));
    // Puerta del garaje hacia la pista
    const door = new THREE.PlaneGeometry(GW - 1.4, 5.5);
    door.translate(0, 2.75, 0);
    const dpos = placeAt(track, s, side * (wall(i) + 12.95)).pos;
    doorGeo.push(placed(door, dpos, yaw - side * Math.PI / 2));
  }
  const bm = new THREE.Mesh(mergeGeometries(body), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 }));
  bm.castShadow = true; bm.receiveShadow = true;
  group.add(bm);
  const doorTex = canvasTex(256, 128, (ctx) => {
    ctx.fillStyle = '#d9dee1'; ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#b9c1c6';
    for (let y = 0; y < 128; y += 8) ctx.fillRect(0, y, 256, 2);
    ctx.fillStyle = '#1c5f78'; ctx.fillRect(0, 0, 256, 18);
  });
  const dm = new THREE.Mesh(mergeGeometries(doorGeo), new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.5, metalness: 0.4 }));
  dm.receiveShadow = true;
  group.add(dm);
}

/** Portal de meta en grafito y blanco con bandas azul petróleo, rótulo, banda LED y semáforo de salida. */
function buildPortal(track: Track, group: THREE.Group): THREE.MeshStandardMaterial[] {
  const i = 0;
  // En el lado de boxes el pilar se apoya en el propio muro, para no cortar el carril
  const off = (s: number) => (inPitArea(track, 0, s, 0) ? 0.55 : 2);
  const dl = track.barrierL[i] + off(1), dr = track.barrierR[i] + off(-1);
  const pl = placeAt(track, 0, dl), pr = placeAt(track, 0, -dr), pc = placeAt(track, 0, (dl - dr) / 2);
  const yaw = pc.yaw;
  const span = dl + dr;
  const H = 10;
  const parts: THREE.BufferGeometry[] = [];
  for (const [p, w] of [[pl, off(1) < 1 ? 1 : 2.4], [pr, off(-1) < 1 ? 1 : 2.4]] as const) {
    parts.push(placed(box(w, H + 3, 2.4), p.pos, yaw, GRAPHITE));
    parts.push(placed(box(w + 0.2, 0.5, 2.6, 0, H - 2, 0), p.pos, yaw, PETROL));
  }
  const top = pc.pos.clone(); top.y = Math.max(pl.pos.y, pr.pos.y);
  const beam = new THREE.BoxGeometry(span + 2.4, 3, 2.2); beam.translate(0, H + 1.5, 0);
  parts.push(placed(beam, top, yaw, WHITE));
  const band = new THREE.BoxGeometry(span + 2.6, 0.5, 2.3); band.translate(0, H + 0.4, 0);
  parts.push(placed(band, top, yaw, PETROL));
  const m = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.3 }));
  m.castShadow = true;
  group.add(m);
  // Rótulo por las dos caras
  const sign = canvasTex(1024, 128, (ctx) => {
    ctx.fillStyle = '#f4f6f7'; ctx.fillRect(0, 0, 1024, 128);
    ctx.fillStyle = '#172b36'; ctx.font = '800 84px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('SIERRA 125', 512, 70);
  });
  for (const f of [1, -1]) {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(span * 0.7, 2.2), new THREE.MeshStandardMaterial({ map: sign, roughness: 0.5 }));
    plane.position.copy(top).add(new THREE.Vector3(0, H + 1.7, 0));
    const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    plane.position.addScaledVector(fwd, -f * 1.12);
    plane.rotation.y = yaw + (f > 0 ? Math.PI : 0);
    group.add(plane);
  }
  // Banda LED azul petróleo bajo la viga
  const led = new THREE.Mesh(new THREE.BoxGeometry(span, 0.15, 0.3), new THREE.MeshStandardMaterial({ color: 0x43a5b6, emissive: 0x43a5b6, emissiveIntensity: 2.5 }));
  led.position.copy(top).add(new THREE.Vector3(0, H - 0.1, 0));
  led.rotation.y = yaw;
  group.add(led);
  // Semáforo: 5 columnas de 2 luces sobre el centro de la pista, mirando a la parrilla
  const lamps: THREE.MeshStandardMaterial[] = [];
  const housing = new THREE.MeshStandardMaterial({ color: 0x111418, roughness: 0.6 });
  const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const lat = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const cases: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 5; k++) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x2a0808, emissive: 0xff2a1a, emissiveIntensity: 0, roughness: 0.3 });
    lamps.push(mat);
    const base = pc.pos.clone().setY(top.y + H - 1.3).addScaledVector(lat, (k - 2) * 0.9).addScaledVector(fwd, -1.3);
    cases.push(placed(new THREE.BoxGeometry(0.7, 1.8, 0.4), base, yaw));
    group.add(new THREE.Mesh(mergeGeometries([0.4, -0.4].map((dy) => placed(new THREE.CircleGeometry(0.24, 16), base.clone().add(new THREE.Vector3(0, dy, 0)).addScaledVector(fwd, -0.21), yaw + Math.PI))), mat));
  }
  group.add(new THREE.Mesh(mergeGeometries(cases), housing));
  return lamps;
}

/** Pantallas LED del plano. Devuelve funciones que repintan su contenido. */
function buildScreens(track: Track, group: THREE.Group): ((info: string, time: number) => void)[] {
  const out: ((info: string, time: number) => void)[] = [];
  for (const d of (track.meta.decor ?? []).filter((x) => x.kind === 'pantalla-led')) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256;
    const ctx = c.getContext('2d')!;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    // El edificio de boxes taparía las pantallas en su punto del plano: en boxes van sobre su cubierta
    // y fuera de ellos, justo detrás de la barrera (mismo recorrido y lado).
    const q = projectPoint(track, d.x, d.z);
    const side = Math.sign(q.d), roof = inPitArea(track, q.s, side, 0);
    const wall = side > 0 ? track.barrierL[q.i] : track.barrierR[q.i];
    const at = placeAt(track, q.s, side * (wall + (roof ? 12 : 7)));
    const y = at.pos.y + (roof ? 13.2 - 2 : 0);
    // De cara a la pista y girada hacia los coches que llegan
    const yaw = at.yaw - side * Math.PI / 2 - side * 0.6;
    const frame = new THREE.Mesh(box(13, 7, 0.6), new THREE.MeshStandardMaterial({ color: 0x172b36, roughness: 0.5 }));
    frame.position.set(at.pos.x, y + 4, at.pos.z); frame.rotation.y = yaw; frame.castShadow = true;
    group.add(frame);
    const legs = new THREE.Mesh(mergeGeometries([box(0.4, 4, 0.4, -4, 0, 0), box(0.4, 4, 0.4, 4, 0, 0)]), new THREE.MeshStandardMaterial({ color: 0x485f69 }));
    legs.position.set(at.pos.x, y, at.pos.z); legs.rotation.y = yaw;
    group.add(legs);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(12, 6), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    scr.position.set(at.pos.x, y + 7.5, at.pos.z).add(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(0.31));
    scr.rotation.y = yaw;
    group.add(scr);
    out.push((info) => {
      ctx.fillStyle = '#0b1820'; ctx.fillRect(0, 0, 512, 256);
      ctx.fillStyle = '#f2bd52'; ctx.fillRect(0, 0, 512, 10);
      ctx.fillStyle = '#ffffff'; ctx.font = '800 64px Georgia, serif'; ctx.textAlign = 'center';
      ctx.fillText('SIERRA 125', 256, 100);
      ctx.fillStyle = '#c6d3d9'; ctx.font = '600 40px sans-serif';
      ctx.fillText(info, 256, 180);
      const cols = (track.meta.themes ?? []).map((t) => t.color);
      cols.forEach((col, k) => { ctx.fillStyle = col; ctx.fillRect(k * (512 / cols.length), 236, 512 / cols.length, 20); });
      tex.needsUpdate = true;
    });
  }
  return out;
}

/** Plaza a cuadros (mosaico grafito y blanco) con banderas verticales. */
function buildPlaza(track: Track, group: THREE.Group) {
  for (const d of (track.meta.decor ?? []).filter((x) => x.kind === 'plaza-cuadros')) {
    // La plaza mide 36×24 m: se aleja lo justo para dejar libres la escapatoria y la grada
    const q = projectPoint(track, d.x, d.z);
    const p = track.pointAt(q.s);
    let c = placeAt(track, q.s, q.d).pos;
    for (let e = Math.abs(q.d); clearance(track, c.x, c.z) < 38 && e < 120; e += 2) c = placeAt(track, q.s, Math.sign(q.d) * e).pos;
    let y = -Infinity; // plataforma a la cota del punto más alto
    for (const ax of [-18, 0, 18]) for (const az of [-18, 0, 18]) y = Math.max(y, groundY(track, c.x + ax, c.z + az));
    y += 0.1;
    const base = new THREE.Mesh(new THREE.BoxGeometry(36.6, 4, 24.6), new THREE.MeshStandardMaterial({ color: 0xd9dee1, roughness: 0.8 }));
    base.position.set(c.x, y - 2.02, c.z); base.rotation.y = p.yaw; base.receiveShadow = true; base.castShadow = true;
    group.add(base);
    const tex = checkerTexture(8, '#263640', '#f4f6f7');
    tex.repeat.set(3, 2);
    const plaza = new THREE.Mesh(new THREE.PlaneGeometry(36, 24), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }));
    plaza.rotation.x = -Math.PI / 2;
    plaza.rotation.z = p.yaw;
    plaza.position.set(c.x, y, c.z);
    plaza.receiveShadow = true;
    group.add(plaza);
    const poles: THREE.BufferGeometry[] = [];
    const flags: THREE.BufferGeometry[] = [];
    for (const [ax, az] of [[-16, -10], [16, -10], [-16, 10], [16, 10]]) {
      const off = new THREE.Vector3(ax, 0, az).applyAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw);
      const base = new THREE.Vector3(c.x, y, c.z).add(off);
      poles.push(placed(box(0.15, 9, 0.15), base, 0, 0x485f69));
      const f = new THREE.PlaneGeometry(1.4, 5); f.translate(0.8, 6, 0);
      flags.push(placed(f, base, p.yaw, ax < 0 ? 0x43a5b6 : 0xf4f6f7));
    }
    group.add(new THREE.Mesh(mergeGeometries(poles), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.5, roughness: 0.4 })));
    group.add(new THREE.Mesh(mergeGeometries(flags), new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 })));
  }
}

/** Cubierta: losa blanca (por defecto), velas de color a dos alturas, ola o sin techo. */
interface StandSpec { from: string; to: string; side: 1 | -1; rows: number; terrace?: boolean; roof?: 'velas' | 'ola' | 'sin' }

const STANDS: StandSpec[] = [
  { from: 'meta@-220', to: 'meta@110', side: -1, rows: 12 },
  { from: 'T1<@-80', to: 'T1>', side: 1, rows: 10 },
  { from: 'T2<@-5', to: 'T2>@45', side: 1, rows: 8, roof: 'velas' },
  { from: 'T3<@-60', to: 'T3>@20', side: -1, rows: 8 },
  { from: 'T5<@20', to: 'T5>@-20', side: 1, rows: 12, roof: 'ola' },
  { from: 'T7<@-40', to: 'T7>@20', side: -1, rows: 7, roof: 'sin' },
  { from: 'T9<@25', to: 'T9>@-30', side: 1, rows: 11, roof: 'ola' },
  { from: 'T11<@-50', to: 'T11>@20', side: -1, rows: 8, roof: 'velas' },
  { from: 'T13<@-30', to: 'T13>@20', side: 1, rows: 7, terrace: true, roof: 'velas' },
  { from: 'T14<', to: 'T15<', side: -1, rows: 9, terrace: true },
  { from: 'T17<@-30', to: 'T17>', side: 1, rows: 9, roof: 'velas' },
  { from: 'T18<@-50', to: 'T18>@10', side: 1, rows: 10 },
];

/** ¿Hay grada en (s, lado)? La vegetación baja la evita. */
export function nearStand(track: Track, s: number, side: number): boolean {
  const L = track.length;
  return STANDS.some((st) => {
    if (st.side !== Math.sign(side)) return false;
    const a = posOf(track, st.from), len = ((posOf(track, st.to) - a) + L) % L;
    return ((s - a + 10) % L + L) % L <= len + 20;
  });
}

/** Resuelve 'T5<@-40' y similares contra las curvas del circuito. */
function posOf(track: Track, p: string): number {
  const [ref, off] = p.split('@');
  let s = 0;
  if (ref !== 'meta') {
    const m = /^(.+?)([<>]?)$/.exec(ref)!;
    const c = track.meta.corners?.find((cc) => cc.name === m[1]);
    if (!c) return NaN;
    s = m[2] === '<' ? c.from : m[2] === '>' ? c.to : c.apex;
  }
  return ((s + Number(off ?? 0)) % track.length + track.length) % track.length;
}

/** Gradas a lo largo de la pista con público instanciado (cuadros con silueta) que se mueve. */
function buildGrandstands(track: Track, group: THREE.Group, density: number): { uniforms: { uTime: { value: number } } } {
  const seatMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const uniforms = { uTime: { value: 0 } };
  const span = (s: number, d: number) => {
    const a = track.pointAt(s - 1.5, d).pos, b = track.pointAt(s + 1.5, d).pos;
    return Math.hypot(a.x - b.x, a.z - b.z);
  };
  const rand = rng(125);
  for (const st of STANDS) {
    const seat: THREE.BufferGeometry[] = [];
    const people: Person[] = [];
    const a = posOf(track, st.from), b = posOf(track, st.to);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    const len = ((b - a) + track.length) % track.length;
    const col = themeColor(track, a);
    for (let x = 0; x < len; x += 3) {
      const s = a + x;
      const i = track.indexAt(s % track.length);
      const e = (st.side > 0 ? track.barrierL[i] : track.barrierR[i]) + 4;
      const back = placeAt(track, s, st.side * (e + st.rows * 0.85 + 1));
      if (clearance(track, back.pos.x, back.pos.z) < 2) continue; // otro tramo demasiado cerca
      for (let r = 0; r < st.rows; r++) {
        const p = placeAt(track, s, st.side * (e + r * 0.85));
        const h = r * 0.5 + 0.6;
        const yaw = p.yaw - st.side * Math.PI / 2 + Math.PI; // mirando a la pista
        // Escalón (en terraza, jardinera coral/blanca cada dos filas)
        const stepCol = st.terrace ? (r % 2 ? 0xdd7157 : 0xf4f6f7) : r % 2 ? [col.getHex(), 0xf2bd52, 0x43c0c8, 0xdd7157][st.roof ? Math.floor(x / 15) % 4 : 0] : 0xd9dee1;
        // En curva las filas exteriores son más largas: el módulo mide lo que hay de verdad entre vecinos
        const w = span(s, st.side * (e + r * 0.85));
        if (w < 0.5) continue;
        seat.push(placed(box(w + 0.04, h + 2, 0.86, 0, -2, 0), p.pos, yaw, stepCol));
        if (st.terrace && r % 3 === 2) continue; // franja de jardín sin público
        const seats = Math.max(1, Math.round(w / 0.74));
        for (let q = 0; q < seats; q++) {
          if (rand() > 0.88 * density) continue; // asientos vacíos
          const off = new THREE.Vector3((q - (seats - 1) / 2) * (w / seats) + (rand() - 0.5) * 0.15, h, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
          people.push({ pos: p.pos.clone().add(off), yaw });
        }
      }
      // Cubierta sobre postes
      const roofP = placeAt(track, s, st.side * (e + st.rows * 0.42));
      const yawR = roofP.yaw - st.side * Math.PI / 2 + Math.PI;
      if (st.roof === 'sin') continue;
      const mod = Math.floor(x / 9), lift = st.roof === 'ola' ? Math.sin(x * 0.16) * 0.9 : st.roof === 'velas' ? (mod % 2) * 0.9 : 0;
      const roofCol = st.roof === 'velas' ? [col.getHex(), WHITE, 0xf2bd52][mod % 3] : st.roof === 'ola' ? col.getHex() : WHITE;
      seat.push(placed(box(span(s, st.side * (e + st.rows * 0.9)) + 0.05, 0.25, st.rows * 0.95 + 1.5, 0, st.rows * 0.5 + 4.2 + lift, 0), roofP.pos, yawR, roofCol));
      if (Math.round(x / 3) % 4 === 0) seat.push(placed(box(0.2, st.rows * 0.5 + 4.2, 0.2, 0, 0, -st.rows * 0.42), roofP.pos, yawR, 0x485f69));
    }
    if (!seat.length) continue;
    const sm = new THREE.Mesh(mergeGeometries(seat), seatMat);
    sm.castShadow = true; sm.receiveShadow = true;
    group.add(sm);
    if (people.length) group.add(crowdMesh(people, uniforms, rand));
  }
  return { uniforms };
}

export interface Person { pos: THREE.Vector3; yaw: number }
let crowdMat: THREE.MeshStandardMaterial | null = null;

/** Cuatro espectadores (128 px cada uno): dos de pie, uno con los brazos en alto y uno con gorra. */
function drawPeople(g: CanvasRenderingContext2D) {
  g.clearRect(0, 0, 512, 256); g.lineCap = 'round'; g.lineJoin = 'round';
  [['#c98f6c', '#2b1d14'], ['#e2b190', '#6b4526'], ['#8a5a3c', '#17100c'], ['#d8a27e', '#3a2618']].forEach(([skin, hair], k) => {
    const x = k * 128 + 64, up = k === 2, line = (c: string, w: number, ...p: number[]) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(x + p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(x + p[i], p[i + 1]); g.stroke(); };
    line('#26303f', 17, -10, 160, -12, 246); line('#1f2836', 17, 11, 160, 13, 246);
    for (const s of [-1, 1]) { const e = up ? [s * 26, 86, s * 40, 58, s * 34, 26] : k === 1 && s > 0 ? [26, 90, 38, 118, 16, 128] : [s * 26, 90, s * 33, 126, s * 28, 156]; line(skin, 10, ...e); line('#c4c4c4', 14, e[0], e[1], (e[0] + e[2]) / 2, (e[1] + e[3]) / 2); }
    const t = g.createLinearGradient(x - 28, 0, x + 28, 0); t.addColorStop(0, '#9a9a9a'); t.addColorStop(0.45, '#f2f2f2'); t.addColorStop(1, '#a8a8a8');
    g.fillStyle = t; g.beginPath(); g.moveTo(x - 29, 84); g.quadraticCurveTo(x, 70, x + 29, 84); g.lineTo(x + 23, 168); g.lineTo(x - 23, 168); g.fill();
    line(skin, 12, 0, 62, 0, 76);
    g.fillStyle = skin; g.beginPath(); g.ellipse(x, 48, 14, 18, 0, 0, 7); g.fill();
    g.fillStyle = hair; g.beginPath(); g.ellipse(x, 39, 16, 14, 0, Math.PI, 0); g.fill(); if (k === 1) { g.fillRect(x - 16, 38, 5, 30); g.fillRect(x + 11, 38, 5, 30); }
    if (k === 3) { g.fillStyle = '#dedede'; g.beginPath(); g.ellipse(x, 38, 16, 13, 0, Math.PI, 0); g.fill(); g.fillRect(x - 4, 35, 26, 5); }
  });
}

/** Público instanciado que se mueve un poco (una llamada de dibujo por grupo). */
export function crowdMesh(people: Person[], uniforms: { uTime: { value: number } }, rand: () => number): THREE.InstancedMesh {
  // Público: cuadros con silueta y color de ropa aleatorio; bailan un poco (sombreador)
  const silhouette = crowdMat ? null : canvasTex(512, 256, drawPeople);
  const geo = new THREE.PlaneGeometry(0.72, 1.44); geo.translate(0, 0.6, 0);
  const mat = crowdMat ?? new THREE.MeshStandardMaterial({ map: silhouette, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 });
  if (!crowdMat) mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3;
      transformed.y += max(0.0, sin(uTime * 3.0 + ph)) * 0.12 * step(0.6, fract(ph * 0.13));`)
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n vMapUv.x = (vMapUv.x + floor(fract(sin(instanceMatrix[3].x * 12.9 + instanceMatrix[3].z * 78.2) * 43758.5) * 4.0)) / 4.0;');
    // El color de la instancia tiñe solo la ropa (gris en la textura), no la piel ni el pelo
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', 'float tinte = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)); diffuseColor.rgb *= mix(vColor, vec3(1.0), smoothstep(0.015, 0.03, tinte));');
  };
  crowdMat = mat;
  const inst = new THREE.InstancedMesh(geo, mat, people.length);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  const clothes = [0xd5a12b, 0x43a5b6, 0xdd7157, 0xf4f6f7, 0x172b36, 0x56a889, 0xc27a49, 0xd04040, 0x3a6fd0, 0xeeeeee];
  const c = new THREE.Color();
  people.forEach((p, k) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw);
    mtx.compose(p.pos, q, one.setScalar(0.9 + rand() * 0.2));
    inst.setMatrixAt(k, mtx);
    inst.setColorAt(k, c.setHex(clothes[Math.floor(rand() * clothes.length)]));
  });
  inst.computeBoundingSphere();
  inst.userData.sinAO = true;
  return inst;
}
