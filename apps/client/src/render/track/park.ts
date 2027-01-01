import * as THREE from 'three';
import { crownGeometry, planted } from './foliage';
import type { Track } from '@v10/track';
import type { Quality } from '../environment';
import { box, clearance, inPitArea, mergeGeometries, placeAt, placed, rng, themeColor, themeName } from './common';
import type { Crowd, Person } from './crowd';
import { nearStand } from './facilities';
import { buildGreenhouse } from './greenhouse';
import { buildRiver } from './river';
import { terrainY } from './scenery';
import { Stalls } from './stalls';
import { Batch, lum, rib, waterMaterial, type Frame } from './vault';

export interface Park {
  group: THREE.Group;
  /** Terreno ocupado: ahí no van árboles. */
  blocked(x: number, z: number): boolean;
  update(time: number): void;
  /** Fuegos artificiales y confeti sobre la meta. */
  celebrate(on: boolean): void;
}

const V3 = THREE.Vector3, O = new V3();
const DARK = 0x27414c, PALE = 0xd9dee1, GOLD = 0xe0a93a, TEAL = 0x43c0c8, CORAL = 0xdd7157, AMBER = 0xf2bd52;
const FUN = [TEAL, CORAL, AMBER, 0x9b6fc4, 0x56a889];
/** Radio que ocupa cada hito (m): se aparta de la pista hasta que cabe. */
const ROOM: Record<string, number> = { reloj: 18, hotel: 40, anillo: 24, 'torre-trofeo': 14, 'arbol-luces': 13, noria: 38, camion: 5, globo: 8 };

/** Ambientación de la capa de arte v2: río y túnel, invernadero de boxes, hitos, zonas de fans, arcos y paneles LED. */
export function buildPark(track: Track, density: number, quality: Quality, crowd: Crowd): Park {
  const group = new THREE.Group(); group.name = 'parque';
  const uTime = { value: 0 };
  if (track.meta.name !== 'Sierra 125') {
    // El parque es del plano de Sierra; la fiesta del podio, de todos
    const party = celebration(track, uTime); group.add(party);
    return { group, blocked: () => false, update(t) { uTime.value = t; }, celebrate(on) { party.visible = on; } };
  }
  const batch = new Batch(), rand = rng(2210);
  const taken: { x: number; z: number; r: number }[] = [];
  const river = buildRiver(track, group, batch, uTime, density);
  const green = buildGreenhouse(track, group, batch, uTime);
  const L = track.length;
  const corner = (n: string) => track.meta.corners!.find((c) => c.name === n)!;
  const wall = (s: number, side: number) => { const i = track.indexAt(((s % L) + L) % L); return side > 0 ? track.barrierL[i] : track.barrierR[i]; };
  const free = (x: number, z: number, r: number) => clearance(track, x, z) >= r && !river.blocked(x, z) && !green.blocked(x, z) && taken.every((t) => Math.hypot(t.x - x, t.z - z) >= t.r + r);
  const ground = (x: number, z: number) => new V3(x, terrainY(track, x, z), z);
  const zoneOf = (s: number) => themeName(track, ((s % L) + L) % L);
  const updates: ((t: number) => void)[] = [];
  const add = (g: THREE.BufferGeometry, m: THREE.Material, shadow = false) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.userData.sinAO = true; group.add(o); return o; };
  const std = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
  const litMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const people: Person[] = [], busy: { x: number; z: number; r: number }[] = [];
  const toTrack = (x: number, z: number) => { const q = track.pointAt(track.project(x, z, { i: 0, s: 0, d: 0, dist: 0 }).s, 0).pos; return Math.atan2(q.x - x, q.z - z); };
  const stands = (c: THREE.Vector3, r: number, n: number) => {
    for (let k = 0; k < n * Math.max(0.4, density); k++) { const a = rand() * 6.28, d = Math.sqrt(rand()) * r, x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d; if (clearance(track, x, z) > 3 && busy.every((b) => Math.hypot(b.x - x, b.z - z) > b.r)) people.push({ pos: ground(x, z), yaw: rand() < 0.55 ? toTrack(x, z) : rand() * 6.28 }); }
  };

  // ── Hitos: a su sitio del plano, apartados lo justo de la pista y entre sí
  const spot = (d: { kind: string; x: number; z: number; s: number; d: number }) => {
    const r = ROOM[d.kind] ?? 6, c = track.pointAt(d.s, 0).pos, side = Math.sign(d.d) || 1, dir = new V3(d.x - c.x, 0, d.z - c.z).normalize();
    // Los hitos lejanos se acercan a la barrera hasta que caben justos: así se reconocen conduciendo
    const e = Math.min(Math.abs(d.d), wall(d.s, side) + (d.kind === 'camion' ? 18 : r + 3)), q = d.kind === 'hotel' ? { x: d.x, z: d.z } : track.pointAt(d.s, side * e).pos;
    let x = q.x, z = q.z;
    for (let k = 0; k < 90 && !free(x, z, r); k++) { x += dir.x * 2.5; z += dir.z * 2.5; }
    taken.push({ x, z, r });
    return { p: ground(x, z), yaw: Math.atan2(c.x - x, c.z - z), side };
  };
  const items = (k: string) => (track.meta.decor ?? []).filter((d) => d.kind === k);

  for (const d of items('reloj')) { // torre con esfera de 11 m que marca la hora real
    const { p } = spot(d), look = track.pointAt(330, 0).pos, yaw = Math.atan2(look.x - p.x, look.z - p.z), H = 34;
    batch.add('Llegada', placed(new THREE.CylinderGeometry(3.4, 5.4, H - 5, 8).translate(0, (H - 5) / 2 - 1, 0), p, yaw, DARK), placed(new THREE.CylinderGeometry(6, 6.6, 1.2, 24).translate(0, 0.4, 0), p, 0, PALE),
      placed(new THREE.CylinderGeometry(6.6, 6.6, 2.4, 40).rotateX(Math.PI / 2).translate(0, H, 0), p, yaw, GOLD), placed(new THREE.CircleGeometry(5.7, 40).translate(0, H, 1.25), p, yaw, 0x172b36));
    batch.glow('Llegada', placed(new THREE.TorusGeometry(6.2, 0.18, 6, 48).translate(0, H, 1.3), p, yaw, lum(AMBER, 1.8)));
    for (let k = 0; k < 12; k++) batch.glow('Llegada', placed(new THREE.BoxGeometry(k % 3 ? 0.25 : 0.5, k % 3 ? 0.8 : 1.3, 0.1).translate(0, 4.7, 0).rotateZ((-k * Math.PI) / 6).translate(0, H, 1.35), p, yaw, lum(0xfff2d0, 1.3)));
    const hands = [3.1, 4.5].map((len, k) => { const h = add(placed(new THREE.BoxGeometry(k ? 0.3 : 0.5, len, 0.12).translate(0, len / 2 - 0.4, 0), O, 0, lum(0xffffff, 1.4)), litMat); h.position.copy(p).add(new V3(Math.sin(yaw) * (1.45 + k * 0.12), H, Math.cos(yaw) * (1.45 + k * 0.12))); h.rotation.set(0, yaw, 0, 'YXZ'); return h; });
    updates.push(() => { const now = new Date(), m = now.getMinutes() + now.getSeconds() / 60; hands[0].rotation.z = (-((now.getHours() % 12) + m / 60) * Math.PI) / 6; hands[1].rotation.z = (-m * Math.PI) / 30; });
  }
  for (const d of items('hotel')) { // tres cuerpos con ventanas encendidas y terraza en la azotea
    const { p, yaw } = spot(d);
    const c = document.createElement('canvas'); c.width = 128; c.height = 256; const x = c.getContext('2d')!;
    x.fillStyle = '#22363f'; x.fillRect(0, 0, 128, 256);
    for (let j = 0; j < 16; j++) for (let i = 0; i < 8; i++) { x.fillStyle = rand() < 0.55 ? ['#ffd9a0', '#bff1ff', '#ffc070'][Math.floor(rand() * 3)] : '#35505c'; x.fillRect(i * 16 + 3, j * 16 + 4, 10, 8); }
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
    // Zócalo, piscina y palmeras de la terraza de entrada
    const local = (ax: number, az: number) => p.clone().add(new V3(ax, 0, az).applyAxisAngle(new V3(0, 1, 0), yaw));
    batch.add('hitos', placed(box(74, 4.6, 34, 0, -2, 6), p, yaw, PALE), placed(box(24, 1, 9, 0, 0, 27), p, yaw, PALE));
    batch.glow('hitos', placed(box(74.4, 0.3, 34.4, 0, 2.1, 6), p, yaw, lum(TEAL, 1.6)));
    add(placed(new THREE.PlaneGeometry(22, 7).rotateX(-Math.PI / 2), local(0, 27).setY(p.y + 1.05), yaw, 0xffffff), waterMaterial(uTime));
    for (let k = 0; k < 14; k++) { const q = local(-36 + (k % 7) * 12, k < 7 ? 20 : 36); q.y = k < 7 ? p.y + 2.6 : terrainY(track, q.x, q.z); batch.add('hitos', placed(new THREE.CylinderGeometry(0.15, 0.25, 4, 5).translate(0, 2, 0), q, 0, 0x5a4330)); for (let j = 0; j < 7; j++) batch.add('hitos', placed(new THREE.ConeGeometry(0.4, 2.8, 4).rotateX(Math.PI / 2 + 0.35).translate(0, 3.9, 1.2), q, j * 0.9, 0x4f8f4a)); }
    stands(local(0, 33), 14, 40);
    const bodies: THREE.BufferGeometry[] = [];
    for (const [ox, w, h, dz] of [[0, 26, 44, 0], [-24, 20, 30, 4], [24, 20, 34, 4]]) {
      const off = new V3(ox, -2, dz).applyAxisAngle(new V3(0, 1, 0), yaw);
      bodies.push(placed(box(w, h, 15), p.clone().add(off), yaw));
      batch.add('hitos', placed(box(w + 1.5, 0.8, 16.5, 0, h, 0), p.clone().add(off), yaw, PALE));
      batch.glow('hitos', placed(box(w + 1.7, 0.25, 16.7, 0, h - 0.5, 0), p.clone().add(off), yaw, lum(ox ? TEAL : AMBER, 1.7)));
    }
    add(mergeGeometries(bodies), new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.4 }), true);
  }
  for (const d of items('anillo')) { // anillo de luz sobre un estanque, sujeto por tres mástiles
    const { p } = spot(d), R = 17, Y = 17;
    for (let k = 0; k < 3; k++) { const a = (k / 3) * 6.28, b = p.clone().add(new V3(Math.cos(a) * R, 0, Math.sin(a) * R)); batch.add('Cantil', placed(new THREE.CylinderGeometry(0.18, 0.4, Y + 2, 8).translate(0, Y / 2 - 1, 0), b, 0, PALE)); }
    const g = new THREE.CircleGeometry(12, 32).rotateX(-Math.PI / 2);
    add(placed(g, p.clone().setY(p.y + 0.9), 0, 0xffffff), waterMaterial(uTime));
    batch.add('Cantil', placed(new THREE.CylinderGeometry(12.6, 13.2, 2, 32, 1, true), p, 0, PALE), placed(new THREE.TorusGeometry(12.4, 0.5, 6, 40).rotateX(Math.PI / 2), p.clone().setY(p.y + 1), 0, PALE));
    batch.glow('Cantil', placed(new THREE.SphereGeometry(2.2, 20, 14), p.clone().setY(p.y + 4), 0, lum(AMBER, 1.4)));
    const rings = [[R, 0.7, TEAL, 0], [R * 0.72, 0.45, CORAL, 0.5], [R * 0.5, 0.35, AMBER, -0.45]].map(([r, w, c, tilt], k) => { const o = add(placed(new THREE.TorusGeometry(r, w, 8, 64).rotateX(Math.PI / 2 + tilt), O, 0, lum(c, 1.9)), litMat); o.position.copy(p).setY(p.y + Y + k * 0.4); return o; });
    updates.push((t) => { rings[1].rotation.y = t * 0.5; rings[2].rotation.y = -t * 0.8; });
    stands(p, 24, 60);
  }
  for (const d of items('torre-trofeo')) { // copa dorada de 32 m
    const { p } = spot(d);
    const cup = new THREE.LatheGeometry([[4, 0], [4, 1.5], [1.6, 3], [1.1, 9], [1.1, 14], [2.4, 16], [5.2, 19], [6.6, 24], [7.2, 30], [6.7, 30], [6, 24.5], [0, 20]].map(([r, y]) => new THREE.Vector2(r, y)), 28);
    const gold = [placed(cup, p.clone().setY(p.y + 1.5), 0, GOLD)];
    for (const s of [-1, 1]) gold.push(placed(new THREE.TorusGeometry(3.6, 0.5, 8, 24, Math.PI * 1.15).rotateZ(-Math.PI * 0.57).scale(s, 1, 1), p.clone().add(new V3(s * 6.6, 25, 0)), 0, GOLD));
    add(mergeGeometries(gold), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.9, roughness: 0.25, side: THREE.DoubleSide }), true);
    batch.add('Ola', placed(new THREE.CylinderGeometry(8, 9, 3, 8).translate(0, 0.3, 0), p, 0, DARK));
    batch.glow('Ola', placed(new THREE.TorusGeometry(8.1, 0.18, 6, 40).rotateX(Math.PI / 2), p.clone().setY(p.y + 1.8), 0, lum(TEAL, 2)), placed(new THREE.TorusGeometry(6.9, 0.16, 6, 40).rotateX(Math.PI / 2), p.clone().setY(p.y + 31.5), 0, lum(AMBER, 2)));
    stands(p, 18, 50);
  }
  for (const d of items('arbol-luces')) { // tronco con ramas y globos de luz
    const { p } = spot(d);
    batch.add('Cresta', placed(new THREE.CylinderGeometry(0.9, 2, 16, 8).translate(0, 7, 0), p, 0, 0x5a4636));
    for (let k = 0; k < 16; k++) {
      const a = k * 2.4, len = 5 + (k % 4) * 1.6, tilt = 0.45 + (k % 3) * 0.28, y = 9 + (k % 5) * 1.5, m = new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeRotationX(tilt)), tip = new V3(0, len, 0).applyMatrix4(m);
      batch.add('Cresta', placed(new THREE.CylinderGeometry(0.12, 0.35, len, 5).translate(0, len / 2, 0).applyMatrix4(m), p.clone().setY(p.y + y), 0, 0x5a4636));
      batch.glow('Cresta', placed(new THREE.IcosahedronGeometry(1.2 + (k % 3) * 0.4, 1), p.clone().add(tip).setY(p.y + y + tip.y), 0, lum(FUN[k % 5], 1.45)));
    }
    stands(p, 14, 40);
  }
  for (const d of items('noria')) {
    const { p, yaw } = spot(d), R = 31, Y = R + 4, N = 18;
    for (const z of [-3, 3]) for (const x of [-1, 1]) batch.add('hitos', placed(new THREE.CylinderGeometry(0.4, 0.6, Math.hypot(Y, 11) + 2, 8).translate(0, -Math.hypot(Y, 11) / 2, 0).rotateZ(x * Math.atan2(11, Y)), p.clone().setY(p.y + Y).add(new V3(0, 0, z).applyAxisAngle(new V3(0, 1, 0), yaw)), yaw, PALE));
    const wheel: THREE.BufferGeometry[] = [placed(new THREE.CylinderGeometry(1.4, 1.4, 7, 16).rotateX(Math.PI / 2), O, 0, lum(CORAL, 1.2))];
    for (const z of [-1.8, 1.8]) wheel.push(placed(new THREE.TorusGeometry(R, 0.28, 6, 64), new V3(0, 0, z), 0, lum(CORAL, 1.5)), placed(new THREE.TorusGeometry(R * 0.55, 0.16, 6, 48), new V3(0, 0, z), 0, lum(AMBER, 1.5)));
    for (let k = 0; k < N; k++) wheel.push(placed(new THREE.BoxGeometry(0.2, R, 0.2).translate(0, R / 2, 0).rotateZ((k / N) * 6.2832), O, 0, lum(k % 2 ? TEAL : 0xffe2b0, 1.1)));
    const w = add(mergeGeometries(wheel), litMat); w.position.copy(p).setY(p.y + Y);
    const cab = new THREE.InstancedMesh(mergeGeometries([placed(box(3.2, 2.6, 3.2, 0, -3.2, 0), O, 0), placed(new THREE.ConeGeometry(2.5, 1.2, 8), O, 0)]), new THREE.MeshStandardMaterial({ roughness: 0.5 }), N);
    for (let k = 0; k < N; k++) cab.setColorAt(k, new THREE.Color(FUN[k % 5]));
    cab.castShadow = true; cab.userData.sinAO = true; cab.position.copy(w.position); cab.rotation.y = yaw; cab.boundingSphere = new THREE.Sphere(O.clone(), R + 5); group.add(cab);
    w.rotation.set(0, yaw, 0, 'YXZ');
    const m = new THREE.Matrix4();
    updates.push((t) => { const a = t * 0.12; w.rotation.z = a; for (let k = 0; k < N; k++) { const b = a + (k / N) * 6.2832; cab.setMatrixAt(k, m.makeTranslation(-Math.sin(b) * R, Math.cos(b) * R, 0)); } cab.instanceMatrix.needsUpdate = true; });
    stands(p, 26, 90);
  }

  // Globos cautivos: suben y bajan despacio (sombreador), con su cable
  const balloons = items('globo').map((d) => ({ p: spot(d).p, h: 30 + rand() * 16 }));
  for (const [n, ds] of [['T3', 90], ['T6', -40], ['T7', 70], ['T9', 60], ['T14', -60], ['T16', 90], ['T18', -120]] as [string, number][]) { const s = corner(n).apex + ds, side = rand() < 0.5 ? 1 : -1, q = placeAt(track, s, side * (wall(s, side) + 26)).pos; if (free(q.x, q.z, 9)) { taken.push({ x: q.x, z: q.z, r: 9 }); balloons.push({ p: q, h: 26 + rand() * 14 }); } }
  const envl = new THREE.SphereGeometry(6, 20, 14), ep = envl.attributes.position, ec: number[] = [];
  for (let k = 0; k < ep.count; k++) { const y = ep.getY(k), f = y < 0 ? 1 - (y / 6) ** 2 * 0.45 : 1; ep.setXYZ(k, ep.getX(k) * f, y * 1.15, ep.getZ(k) * f); const w = Math.floor(((Math.atan2(ep.getZ(k), ep.getX(k)) + Math.PI) / 6.2832) * 10) % 2 ? 1 : 0.35; ec.push(w, w, w); }
  envl.setAttribute('color', new THREE.Float32BufferAttribute(ec, 3)); envl.computeVertexNormals();
  const bMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: 0x442a18 });
  bMat.onBeforeCompile = (sh) => { sh.uniforms.uGlobo = uTime; sh.vertexShader = 'uniform float uGlobo;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.y += sin(uGlobo * 0.35 + instanceMatrix[3].x) * 1.6;'); };
  const bl = new THREE.InstancedMesh(mergeGeometries([envl, placed(box(2, 1.5, 2, 0, -10.6, 0), O, 0, 0x8a5a34), ...[[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]].map(([x, z]) => placed(box(0.06, 4, 0.06, x, -9.4, z), O, 0, 0x8a5a34))]), bMat, balloons.length);
  balloons.forEach((b, k) => { const top = b.p.y + b.h; bl.setMatrixAt(k, new THREE.Matrix4().makeScale(1.35, 1.35, 1.35).setPosition(b.p.x, top, b.p.z)); bl.setColorAt(k, new THREE.Color([0x43c0c8, 0xff7a5c, 0xf2bd52, 0xf4f6f7][k % 4])); batch.add('hitos', placed(new THREE.CylinderGeometry(0.05, 0.05, b.h - 14, 4).translate(0, (b.h - 14) / 2, 0), b.p, 0, DARK)); });
  bl.computeBoundingSphere(); bl.castShadow = true; bl.userData.sinAO = true; group.add(bl);

  // ── Zonas de fans: camiones de comida, puestos con toldo, sombrillas y gente
  const stalls = new Stalls(batch), truck = (p: THREE.Vector3, yaw: number, c: number, z: string) => stalls.truck(z, p, yaw, c);
  items('camion').forEach((d, k) => { const { p, yaw } = spot(d); truck(p, yaw, FUN[k % 5], 'Ola'); stands(p.clone().add(new V3(Math.sin(yaw) * 5, 0, Math.cos(yaw) * 5)), 5, 9); });
  const fanZones: [string, number, number][] = [['T1', 60, 1], ['T2', 75, 1], ['T4', 0, 1], ['T6', 25, 1], ['T10', -10, 1], ['T12', 0, 1], ['T13', 60, 1], ['T14', 20, 1], ['T16', -60, 1], ['T16', 40, -1], ['T3', 40, -1], ['T7', 45, -1], ['T15', 10, -1], ['T1', -230, -1], ['T1', -330, -1], ['T4', -30, -1], ['T5', 0, -1], ['T8', 0, 1], ['T9', -10, -1], ['T9', 60, 1], ['T11', 60, -1], ['T12', -90, 1], ['T17', 80, 1]];
  for (const [name, ds, side] of fanZones) {
    const s = corner(name).apex + ds, z = zoneOf(s);
    for (let e = 24; e < 60; e += 6) {
      const c = placeAt(track, s, side * (wall(s, side) + e));
      if (!free(c.pos.x, c.pos.z, 15)) continue;
      taken.push({ x: c.pos.x, z: c.pos.z, r: 14 });
      // Los mostradores miran a la pista
      const yaw = c.yaw - (side * Math.PI) / 2, right = new V3(Math.cos(yaw), 0, -Math.sin(yaw)), fwd = new V3(Math.sin(yaw), 0, Math.cos(yaw));
      const put = (a: number, b: number) => { const q = c.pos.clone().addScaledVector(right, a).addScaledVector(fwd, b); return ground(q.x, q.z); };
      truck(put(-9, -4), yaw, FUN[Math.floor(rand() * 5)], z);
      const local = (p: THREE.Vector3, a: number, b: number) => p.clone().addScaledVector(right, a).addScaledVector(fwd, b);
      const buyers = (p: THREE.Vector3, z0: number) => { for (let q = 0; q < 2; q++) if (rand() < 0.75) people.push({ pos: local(p, -0.9 + q * 1.3 + rand() * 0.4, z0 + rand() * 0.5), yaw: yaw + Math.PI + (rand() - 0.5) * 0.5 }); };
      const van = put(-9, -4); busy.push({ ...van, r: 4.4 }); buyers(van, 2.7);
      for (let k = 0; k < 3; k++) { // puesto con quien vende detrás del mostrador y quien compra delante
        const p = put(-1 + k * 5, -5); stalls.stall(z, p, yaw, FUN[(k + ds + 1000) % 5]); busy.push({ ...p, r: 3 });
        people.push({ pos: local(p, -0.6 + rand() * 1.2, 0.05), yaw }); buyers(p, 1.9);
      }
      for (let k = 0; k < 6; k++) {
        const p = put(-9 + k * 3.6, 3 + (k % 2) * 4); stalls.parasol(z, p, FUN[k % 5]); busy.push({ ...p, r: 1.7 });
        for (const a of [0.6, 3.6]) if (rand() < 0.7) people.push({ pos: p.clone().add(new V3(Math.cos(a) * 0.98, 0.05, Math.sin(a) * 0.98)), yaw: Math.atan2(-Math.cos(a), -Math.sin(a)), sit: true });
      }
      stands(c.pos, 13, 45);
      break;
    }
  }

  // ── Jardines continuos detrás de las barreras: arbolillos de copa redonda, setos y macizos de flores por sector
  const crown = crownGeometry(quality === 'alta' ? 40 : 24, 9), clump = crownGeometry(6, 14, 0.7);
  const leaf = (c: number) => new THREE.Color(c).lerp(new THREE.Color(0x86a052), 0.62);
  const foliage: Record<string, number[]> = { Llegada: [0x3f8f8a, 0x5fae7a, 0xf2bd52], Cantil: [0xc9803f, 0xb5622f, 0xe0b04a], Ola: [0x56a889, 0x3f8f6a, 0x7fd0a0], Cresta: [0xe0a63a, 0xc98a2f, 0x7f9a3a], Terraza: [0xe07a8a, 0xdd7157, 0xf0b0b8], Viento: [0x8f7fd0, 0x5f9ad0, 0xb59be0] };
  for (let s = 0; s < L; s += 11 / Math.sqrt(density)) for (const side of [1, -1]) {
    if (rand() < 0.25 || inPitArea(track, s, side) || nearStand(track, s, side)) continue;
    const e = wall(s, side) + 7 + rand() * 22, p = placeAt(track, s, side * e).pos, z = zoneOf(s), c = foliage[z] ?? foliage.Llegada;
    if (!free(p.x, p.z, 5)) continue;
    p.y = terrainY(track, p.x, p.z);
    if (rand() < 0.5) { const h = 2 + rand() * 1.6, r = 1.5 + rand() * 0.9; batch.add(z, placed(new THREE.CylinderGeometry(0.1, 0.18, h + 1.6, 6).translate(0, h / 2 + 0.3, 0), p, 0, 0x4d4034)); batch.leaf(z, planted(crown, p.clone().setY(p.y + h + r * 0.7), rand() * 6, r, leaf(c[Math.floor(rand() * 3)]))); }
    else for (let k = 0; k < 9; k++) { const q = p.clone().add(new V3((rand() - 0.5) * 7, 0.1, (rand() - 0.5) * 7)); batch.leaf(z, planted(clump, q, rand() * 6, 0.5 + rand() * 0.6, leaf(k % 3 ? 0x86a052 : c[Math.floor(rand() * 3)]))); }
  }

  // ── Arcos LED sobre la pista (apoyados detrás de las barreras), con luz que corre
  const arches: THREE.BufferGeometry[] = [];
  const frameAt = (s: number): Frame | null => {
    const l = wall(s, 1) + 1.6, r = wall(s, -1) + 1.6, a = placeAt(track, s, l).pos, b = placeAt(track, s, -r).pos, half = (l + r) / 2;
    if (clearance(track, a.x, a.z) < 1 || clearance(track, b.x, b.z) < 1) return null;
    const p = a.clone().add(b).multiplyScalar(0.5).setY(Math.min(a.y, b.y) - 0.5);
    return { p, n: a.clone().sub(b).setY(0).normalize(), half, h: Math.max(11, half * 0.62) };
  };
  const arcs: [number, number, number][] = [[corner('T3').to + 40, 3, CORAL], [corner('T8').from - 60, 1, 0x56e0a0], [corner('T11').apex + 40, 1, AMBER], [corner('T15').to + 12, 4, 0x9b7bff], [corner('T17').to + 60, 1, TEAL], [corner('T6').to + 30, 1, 0x56e0a0], [430, 1, TEAL]];
  arcs.forEach(([s, n, c]) => { for (let k = 0; k < n; k++) { const f = frameAt(s + k * 9); if (!f) continue; batch.add('hitos', rib(f, 0.7, 0.8, DARK)); const g = rib(f, 0.06, 0.5, lum(c, 2), -0.07), uv = new Float32Array(g.attributes.position.count * 2); for (let q = 0; q < uv.length / 2; q++) { uv[q * 2] = q / (uv.length / 2); uv[q * 2 + 1] = k; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); arches.push(g); } });
  const aMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  aMat.onBeforeCompile = (sh) => {
    sh.uniforms.uArco = uTime; sh.vertexShader = 'varying vec2 vArco;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vArco = uv;');
    sh.fragmentShader = 'uniform float uArco; varying vec2 vArco;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= 0.45 + 0.75 * smoothstep(0.3, 1.0, sin(vArco.x * 18.0 - uArco * 4.0 + vArco.y * 1.3));');
  };
  if (arches.length) add(mergeGeometries(arches), aMat);

  // ── Pasarelas de público sobre la pista (7,5 m libres)
  for (const s of [corner('T2').to + 75, corner('T6').to + 95, corner('T12').to + 65, corner('T16').to + 55]) {
    const l = wall(s, 1) + 4, r = wall(s, -1) + 4, a = placeAt(track, s, l).pos, b = placeAt(track, s, -r).pos;
    if (clearance(track, a.x, a.z) < 2.5 || clearance(track, b.x, b.z) < 2.5) continue;
    const len = a.distanceTo(b), mid = a.clone().add(b).multiplyScalar(0.5), yaw = Math.atan2(b.x - a.x, b.z - a.z), top = Math.max(a.y, b.y, track.pointAt(s, 0).pos.y) + 7.8, z = zoneOf(s), c = themeColor(track, ((s % L) + L) % L);
    mid.y = top;
    batch.add(z, placed(box(3.4, 0.5, len + 3), mid, yaw, PALE), placed(box(0.12, 1.1, len + 3, 1.65, 0.5, 0), mid, yaw, c), placed(box(0.12, 1.1, len + 3, -1.65, 0.5, 0), mid, yaw, c), placed(box(3.8, 0.18, len + 3, 0, 3.4, 0), mid, yaw, c));
    batch.glow(z, placed(box(0.14, 0.2, len + 3, 1.75, 0.1, 0), mid, yaw, lum(c.getHex(), 2)), placed(box(0.14, 0.2, len + 3, -1.75, 0.1, 0), mid, yaw, lum(c.getHex(), 2)));
    for (const e of [a, b]) batch.add(z, placed(box(3, top - e.y + 1, 2.4, 0, -1, 0), e, yaw, DARK));
    for (let k = 0; k < len; k += 6) for (const x of [-1.6, 1.6]) batch.add(z, placed(box(0.1, 3, 0.1, x, 0.5, k - len / 2 + 2), mid, yaw, DARK));
    for (let k = 0; k < len * 0.9 * Math.max(0.4, density); k++) people.push({ pos: mid.clone().add(new V3((rand() - 0.5) * 2.4, 0.5, (rand() - 0.5) * len).applyAxisAngle(new V3(0, 1, 0), yaw)), yaw: yaw + (rand() < 0.5 ? 1 : -1) * Math.PI / 2 });
  }

  // ── Torres de luz y paneles LED de patrocinadores ficticios sobre las barreras
  const names = ['VÉRTICE', 'BOREAL', 'FÉNIX', 'MAREA AZUL', 'NÉBULA', 'RÍO ESPEJO', 'SIERRA 125', 'ÁMBAR'], bg = ['#8c2f6b', '#1f6a57', '#b8501f', '#14707c', '#4b3a94', '#0f5d78', '#172b36', '#a8741a'];
  const atlas = document.createElement('canvas'); atlas.width = 512; atlas.height = 512; const ax = atlas.getContext('2d')!;
  names.forEach((n, k) => { ax.fillStyle = bg[k]; ax.fillRect(0, k * 64, 512, 64); ax.fillStyle = 'rgba(255,255,255,.18)'; ax.beginPath(); ax.moveTo(0, k * 64 + 64); ax.lineTo(44, k * 64); ax.lineTo(80, k * 64); ax.lineTo(36, k * 64 + 64); ax.fill(); ax.fillStyle = '#fff'; ax.font = '800 42px Georgia, serif'; ax.textAlign = 'center'; ax.textBaseline = 'middle'; ax.fillText(n, 275, k * 64 + 34); });
  const amap = new THREE.CanvasTexture(atlas); amap.colorSpace = THREE.SRGBColorSpace; amap.anisotropy = 8;
  const boards: THREE.BufferGeometry[] = [], tn = track.meta.tunnel!;
  let nb = 0;
  for (let s = 30; s < L; s += 46) for (const side of [1, -1]) {
    if ((nb++ >> 1) % 2 === (side > 0 ? 0 : 1) || inPitArea(track, s, side) || (s > tn.from - 55 && s < tn.to + 45)) continue;
    const p = placeAt(track, s, side * (wall(s, side) + 0.12));
    if (clearance(track, p.pos.x, p.pos.z) < -0.3 || Math.abs(track.curvature[track.indexAt(s)]) > 0.02) continue;
    const g = new THREE.PlaneGeometry(9, 1.125).translate(0, 1.95, 0), uv = g.attributes.uv, r = nb % 8;
    for (let k = 0; k < 4; k++) uv.setY(k, (7 - r + uv.getY(k) * 0.96 + 0.02) / 8);
    boards.push(placed(g, p.pos, p.yaw - (side * Math.PI) / 2));
  }
  add(mergeGeometries(boards), new THREE.MeshBasicMaterial({ map: amap, side: THREE.DoubleSide }));
  for (let s = 70, k = 0; s < L; s += 140, k++) {
    const side = k % 2 ? 1 : -1, p = placeAt(track, s, side * (wall(s, side) + 3)).pos;
    if (inPitArea(track, s, side) || nearStand(track, s, side) || river.blocked(p.x, p.z) || green.blocked(p.x, p.z) || clearance(track, p.x, p.z) < 2) continue;
    const c = track.pointAt(s, 0).pos, yaw = Math.atan2(c.x - p.x, c.z - p.z), z = zoneOf(s);
    batch.add(z, placed(new THREE.CylinderGeometry(0.14, 0.3, 15, 6).translate(0, 7, 0), p, 0, DARK), placed(new THREE.BoxGeometry(3.2, 1.7, 0.3).rotateX(0.35).translate(0, 15, 0.2), p, yaw, DARK));
    for (let q = 0; q < 6; q++) batch.glow(z, placed(new THREE.CircleGeometry(0.34, 10).translate(((q % 3) - 1), q < 3 ? 0.4 : -0.4, 0.17).rotateX(0.35).translate(0, 15, 0.2), p, yaw, lum(0xfff0d0, 2)));
  }

  // Drones de cámara: vuelan en círculos junto a las curvas, siempre por encima de 16 m
  if (quality !== 'baja') {
    const spots = ['T1', 'T5', 'T9', 'T12', 'T15', 'T18'].map((n) => { const c = corner(n), k = Math.sign(track.curvature[track.indexAt(c.apex)]); return track.pointAt(c.apex, k * 18).pos; });
    const dg = [placed(box(1, 0.35, 1), O, 0, 0x20272d), placed(new THREE.SphereGeometry(0.22, 8, 6), new V3(0, -0.1, 0.4), 0, CORAL)];
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) dg.push(placed(new THREE.CylinderGeometry(0.55, 0.55, 0.06, 12), new V3(x, 0.35, z), 0, 0x8fa3ad), placed(box(0.1, 0.1, 1.4, 0, 0.15, 0.6), O, Math.atan2(x, z), 0x20272d));
    const dr = new THREE.InstancedMesh(mergeGeometries(dg), std, spots.length), m = new THREE.Matrix4(); dr.frustumCulled = false; dr.userData.sinAO = true; group.add(dr);
    updates.push((t) => { spots.forEach((p, k) => { const a = t * 0.3 + k * 2; m.makeRotationY(-a).setPosition(p.x + Math.cos(a) * 10, p.y + 17 + Math.sin(t * 0.9 + k) * 1.2, p.z + Math.sin(a) * 10); dr.setMatrixAt(k, m); }); dr.instanceMatrix.needsUpdate = true; });
  }

  // Sombras: todas en alta; en media, solo túnel, invernadero e hitos; en baja, ninguna del parque
  stalls.build(group);
  batch.build(group, (z) => quality === 'alta' || (quality === 'media' && ['tunel', 'invernadero', 'hitos'].includes(z)));
  if (quality === 'baja') group.traverse((o) => { o.castShadow = false; });
  // Público por tercios de vuelta: tres mallas que se descartan enteras
  for (let k = 0; k < 3; k++) { const l = people.filter((p) => Math.floor((track.project(p.pos.x, p.pos.z, { i: 0, s: 0, d: 0, dist: 0 }).s / L) * 3) === k); if (l.length) group.add(crowd.zone(l, rand)); }
  const party = celebration(track, uTime); group.add(party);

  return {
    group,
    blocked: (x, z) => river.blocked(x, z) || green.blocked(x, z) || taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + 3),
    update(t) { uTime.value = t; for (const u of updates) u(t); },
    celebrate(on) { party.visible = on; },
  };
}

/** Fuegos artificiales sobre la meta y confeti: solo se dibujan al celebrar. */
function celebration(track: Track, uTime: { value: number }): THREE.Group {
  const g = new THREE.Group(); g.visible = false;
  const rand = rng(99), pos: number[] = [], dir: number[] = [], col: number[] = [], ph: number[] = [];
  const cols = [0x7ff0ff, 0xffc24a, 0xff7a5c, 0xff8fd0, 0xb8ff9a, 0xffffff].map((c) => lum(c, 2.2));
  for (let b = 0; b < 12; b++) {
    const side = b % 2 ? 1 : -1, p = track.pointAt((track.length - 90 + b * 24) % track.length, side * (70 + rand() * 50)).pos, y = p.y + 62 + rand() * 30;
    for (let k = 0; k < 130; k++) { const u = rand() * 2 - 1, a = rand() * 6.2832, r = Math.sqrt(1 - u * u) , s = 17 + rand() * 5; pos.push(p.x, y, p.z); dir.push(Math.cos(a) * r * s, u * s, Math.sin(a) * r * s); const c = cols[(b + (k % 5 === 0 ? 1 : 0)) % 6]; col.push(c.r, c.g, c.b); ph.push((b * 0.37) % 1); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('dir', new THREE.Float32BufferAttribute(dir, 3)); geo.setAttribute('tint', new THREE.Float32BufferAttribute(col, 3)); geo.setAttribute('ph', new THREE.Float32BufferAttribute(ph, 1));
  const fire = new THREE.Points(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime },
    vertexShader: `uniform float uTime; attribute vec3 dir, tint; attribute float ph; varying vec4 vC;
      void main() { float t = fract(uTime / 3.2 + ph), e = 1.0 - exp(-t * 5.0); vec3 p = position + dir * e; p.y -= 14.0 * t * t; vC = vec4(tint, smoothstep(0.0, 0.03, t) * pow(1.0 - t, 1.5));
        vec4 m = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * m; gl_PointSize = clamp(900.0 / -m.z, 1.5, 14.0); }`,
    fragmentShader: 'varying vec4 vC; void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vC.rgb, vC.a * smoothstep(0.5, 0.1, d));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
  }));
  fire.frustumCulled = false;
  const n = 420, conf = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.22, 0.32), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), n), m = new THREE.Matrix4(), q = new THREE.Quaternion();
  (conf.material as THREE.Material).onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <project_vertex>', `
      float f = fract(instanceMatrix[3].x * 3.7 + instanceMatrix[3].z * 5.3), a = uTime * (2.0 + f * 3.0) + f * 40.0;
      vec3 c = instanceMatrix[3].xyz; c.y -= mod(uTime * (1.6 + f) + f * 22.0, 22.0); c.x += sin(a * 0.5) * 0.8;
      vec3 r = vec3(transformed.x * cos(a), transformed.y * cos(a * 0.7), transformed.x * sin(a) + transformed.y * sin(a * 0.7));
      vec4 mvPosition = modelViewMatrix * vec4(c + r, 1.0); gl_Position = projectionMatrix * mvPosition;`);
  };
  for (let k = 0; k < n; k++) { const p = track.pointAt((track.length - 40 + rand() * 80) % track.length, (rand() - 0.5) * 26).pos; conf.setMatrixAt(k, m.compose(new V3(p.x, p.y + 22, p.z), q, new V3(1, 1, 1))); conf.setColorAt(k, new THREE.Color(FUN[k % 5])); }
  conf.frustumCulled = false;
  g.add(fire, conf);
  return g;
}
