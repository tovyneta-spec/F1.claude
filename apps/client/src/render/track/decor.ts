import * as THREE from 'three';
import { crownGeometry, foliageMaterial, planted } from './foliage';
import type { Track } from '@v10/track';
import { clipOffset } from '../trackMesh';
import { box, clearance, groundY, inPitArea, mergeGeometries, placeAt, placed, projectPoint, rng, themeColor, themeName } from './common';

type DecorItem = NonNullable<Track['meta']['decor']>[number];

export interface Decor {
  group: THREE.Group;
  update(time: number): void;
}

const std = (o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, ...o });

/** Rumbo para que un objeto en (x, z) mire hacia su punto de la pista. */
function faceTrack(track: Track, d: DecorItem): number {
  const p = track.pointAt(d.s);
  return Math.atan2(p.pos.x - d.x, p.pos.z - d.z);
}

/** Capa decorativa del plano «Sierra 125»: jardines, banderines, esculturas y elementos de cada sector. */
export function buildDecor(track: Track): Decor {
  const group = new THREE.Group();
  group.name = 'decoracion';
  group.userData.sinAO = true;
  // Lo que el plano sitúa donde va el carril de boxes pasa a detrás del edificio
  const decor = (track.meta.decor ?? []).map((d) => {
    const p = projectPoint(track, d.x, d.z);
    if (!inPitArea(track, p.s, Math.sign(p.d)) || p.dist > 45) return d;
    const q = track.pointAt(p.s, Math.sign(p.d) * 45);
    return { ...d, x: q.pos.x, z: q.pos.z };
  });
  const spinners: { obj: THREE.Object3D; speed: number; axis: 'y' | 'z' }[] = [];
  const flagUniforms = { uTime: { value: 0 } };
  const solid: THREE.BufferGeometry[] = [];
  const at = (d: DecorItem) => new THREE.Vector3(d.x, groundY(track, d.x, d.z), d.z);
  const rand = rng(7);

  // ── Jardines (18 módulos, uno por curva): parterre elíptico, gramíneas y flores
  const bush = crownGeometry(6, 21, 0.75), greens: THREE.BufferGeometry[] = [];
  for (const d of decor.filter((x) => x.kind === 'jardin')) {
    const base = at(d);
    const yaw = faceTrack(track, d);
    const bed = new THREE.CylinderGeometry(1, 1, 0.35, 20); bed.scale(4.5, 1, 2.8); bed.translate(0, 0.17, 0);
    solid.push(placed(bed, base, yaw, 0x6b5a45));
    const rim = new THREE.CylinderGeometry(1, 1, 0.45, 20, 1, true); rim.scale(4.7, 1, 3.0); rim.translate(0, 0.22, 0);
    solid.push(placed(rim, base, yaw, 0xd9dee1));
    for (let k = 0; k < 40; k++) {
      const a = rand() * Math.PI * 2, r = Math.sqrt(rand());
      const off = new THREE.Vector3(Math.cos(a) * r * 4, 0.3, Math.sin(a) * r * 2.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      const flower = rand() < 0.35;
      greens.push(planted(bush, base.clone().add(off), rand() * 6, flower ? 0.38 : 0.5 + rand() * 0.25, flower ? [0xd98a70, 0xdcb458, 0xe8e6da, 0x9a86c0][k % 4] : [0x8fa35a, 0xa79c5c, 0x7d9a50][k % 3]));
    }
  }


  // ── Banderines con el color de su sector (ondean en el sombreador)
  const flagGeo: THREE.BufferGeometry[] = [];
  for (const d of decor.filter((x) => x.kind === 'banderin')) {
    const base = at(d);
    const k = clearance(track, d.x, d.z) > 40 ? 2.4 : 1; // los lejanos, más grandes para que se lean desde la pista
    solid.push(placed(box(0.14, 7, 0.14), base, 0, 0x485f69, k));
    const f = new THREE.PlaneGeometry(2.6, 1.5, 8, 1); f.translate(1.35, 6.2, 0);
    flagGeo.push(placed(f, base, faceTrack(track, d), d.color ?? 0x43a5b6, k));
  }
  if (flagGeo.length) {
    const mat = std({ side: THREE.DoubleSide, roughness: 0.85 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = flagUniforms.uTime;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float w = clamp(uv.x, 0.0, 1.0);
        transformed.x += sin(uTime * 4.0 + uv.x * 6.0 + position.z * 0.3) * 0.25 * w;
        transformed.z += cos(uTime * 3.1 + uv.x * 5.0 + position.x * 0.3) * 0.25 * w;`);
    };
    group.add(new THREE.Mesh(mergeGeometries(flagGeo), mat));
  }

  // ── Esculturas
  for (const d of decor.filter((x) => x.kind.startsWith('escultura-'))) {
    const base = at(d);
    const yaw = faceTrack(track, d);
    const plinth = new THREE.CylinderGeometry(3.2, 3.6, 0.8, 24); plinth.translate(0, 0.4, 0);
    solid.push(placed(plinth, base, yaw, 0xd9dee1));
    switch (d.kind) {
      case 'escultura-arco': { // T1 · arco ámbar
        const arch = new THREE.TorusGeometry(6, 0.7, 12, 40, Math.PI); arch.translate(0, 0.8, 0);
        const m = new THREE.Mesh(arch, new THREE.MeshStandardMaterial({ color: 0xd5a12b, metalness: 0.7, roughness: 0.3, emissive: 0x5a3a00, emissiveIntensity: 0.4 }));
        m.position.copy(base); m.rotation.y = yaw + Math.PI / 2; m.castShadow = true;
        group.add(m);
        break;
      }
      case 'escultura-roca': { // T5 · roca / luz: bloque mineral facetado con anillo de luz cálida
        const rock = new THREE.IcosahedronGeometry(2.6, 1);
        const p = rock.attributes.position;
        for (let k = 0; k < p.count; k++) { const s = 0.75 + rand() * 0.5; p.setXYZ(k, p.getX(k) * s, p.getY(k) * s * 1.4 + 3.6, p.getZ(k) * s); }
        rock.computeVertexNormals();
        solid.push(placed(rock, base, yaw, 0x9a6a48));
        const ring = new THREE.Mesh(new THREE.TorusGeometry(3.3, 0.12, 8, 48), new THREE.MeshStandardMaterial({ color: 0xffc070, emissive: 0xffa040, emissiveIntensity: 3 }));
        ring.position.copy(base).add(new THREE.Vector3(0, 0.9, 0)); ring.rotation.x = Math.PI / 2;
        group.add(ring);
        break;
      }
      case 'escultura-ola': { // T9 · pabellón ola: velas turquesa onduladas sobre postes
        group.add(pavilion(base, yaw, 1.6, 0x43c0c8));
        break;
      }
      case 'escultura-jardin': { // T13 · jardín: jardineras escalonadas con floración
        for (let k = 0; k < 3; k++) {
          const t = new THREE.CylinderGeometry(2.8 - k * 0.8, 2.9 - k * 0.8, 0.9, 20); t.translate(0, 1.2 + k * 0.9, 0);
          solid.push(placed(t, base, yaw, k % 2 ? 0xf4f6f7 : 0xdd7157));
          for (let q = 0; q < 14; q++) {
            const a = (q / 14) * Math.PI * 2, r = 2.5 - k * 0.8;
            greens.push(planted(bush, base.clone().add(new THREE.Vector3(Math.cos(a) * r, 1.7 + k * 0.9, Math.sin(a) * r)), a, 0.5, [0xd98a70, 0xdcb458, 0xe8e6da][q % 3]));
          }
        }
        break;
      }
      case 'escultura-viento': { // T17 · viento: rotores bajos que giran con el aire
        for (let k = 0; k < 3; k++) {
          const off = new THREE.Vector3((k - 1) * 3.2, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
          group.add(windRotor(base.clone().add(off), spinners, 0x438da5, 2.6 + k * 0.4));
        }
        break;
      }
    }
  }

  buildSectorExtras(track, group, solid, spinners);

  if (greens.length) { const m = new THREE.Mesh(mergeGeometries(greens), foliageMaterial()); m.receiveShadow = true; m.userData.sinAO = true; group.add(m); }
  const sm = new THREE.Mesh(mergeGeometries(solid), std());
  sm.castShadow = true; sm.receiveShadow = true;
  group.add(sm);
  return {
    group,
    update(time) {
      flagUniforms.uTime.value = time;
      for (const s of spinners) s.obj.rotation[s.axis] = time * s.speed;
    },
  };
}

/** Pabellón de sombra con velas onduladas. */
function pavilion(base: THREE.Vector3, yaw: number, scale: number, color: number): THREE.Group {
  const g = new THREE.Group();
  g.position.copy(base); g.rotation.y = yaw; g.scale.setScalar(scale);
  const poles = mergeGeometries([[-3, -2], [3, -2], [-3, 2], [3, 2]].map(([x, z]) => box(0.12, 4 + (x > 0 ? 1 : 0), 0.12, x, 0, z)));
  g.add(new THREE.Mesh(poles, new THREE.MeshStandardMaterial({ color: 0xd9dee1, metalness: 0.6, roughness: 0.3 })));
  const sail = new THREE.PlaneGeometry(6.4, 4.4, 24, 8);
  const p = sail.attributes.position;
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k);
    p.setZ(k, Math.sin(x * 1.1) * 0.5 + Math.cos(y * 1.3) * 0.25);
  }
  sail.computeVertexNormals();
  sail.rotateX(-Math.PI / 2); sail.translate(0, 4.5, 0);
  const sm = new THREE.Mesh(sail, new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.6 }));
  sm.rotation.z = 0.12; sm.castShadow = true;
  g.add(sm);
  return g;
}

const rotorMat = std({ roughness: 0.4 });

/** Rotor de viento: mástil bajo con tres palas que giran. */
function windRotor(base: THREE.Vector3, spinners: { obj: THREE.Object3D; speed: number; axis: 'y' | 'z' }[], color: number, h: number): THREE.Group {
  const g = new THREE.Group();
  g.position.copy(base);
  // Mástil y palas en una sola malla que gira entera (el mástil gira sobre su eje: no se nota)
  const parts = [placed(new THREE.CylinderGeometry(0.08, 0.1, h, 8).translate(0, -h / 2, 0), new THREE.Vector3(), 0, 0xd9dee1)];
  for (let k = 0; k < 3; k++) parts.push(placed(new THREE.BoxGeometry(0.35, 1.6, 0.08).translate(0, 0.8, 0), new THREE.Vector3(), (k / 3) * Math.PI * 2, color, 1, 1.2));
  const hub = new THREE.Mesh(mergeGeometries(parts), rotorMat);
  hub.position.y = h + 0.8;
  hub.castShadow = true;
  g.add(hub);
  spinners.push({ obj: hub, speed: 1.5 + h * 0.2, axis: 'y' });
  return g;
}

/** Recorrido s de cada curva por nombre. */
const corner = (track: Track, name: string) => track.meta.corners?.find((c) => c.name === name);

/** Elementos propios de cada sector temático (lámina del plano). */
function buildSectorExtras(track: Track, group: THREE.Group, solid: THREE.BufferGeometry[], spinners: { obj: THREE.Object3D; speed: number; axis: 'y' | 'z' }[]) {
  const behind = (s: number, side: number, extra: number) => {
    const i = track.indexAt(((s % track.length) + track.length) % track.length);
    const e = side > 0 ? track.barrierL[i] : track.barrierR[i];
    return placeAt(track, s, side * (e + extra));
  };
  const outside = (name: string) => { const c = corner(track, name)!; return track.curvature[track.indexAt(c.apex)] > 0 ? -1 : 1; };

  // Cantil (T4–T6): luz cálida baja a lo largo del muro de piedra (balizas cada 20 m)
  const warm: THREE.BufferGeometry[] = [];
  for (let s = 0; s < track.length; s += 20) {
    if (themeName(track, s) !== 'Cantil') continue;
    for (const side of [1, -1]) {
      const i = track.indexAt(s);
      if ((side > 0 ? track.barrierTL[i] : track.barrierTR[i]) !== 1) continue;
      const e = side > 0 ? track.barrierL[i] : track.barrierR[i];
      const d = clipOffset(track, i, side * (e - 0.15));
      const p = placeAt(track, s, d);
      warm.push(placed(box(0.5, 0.18, 0.12, 0, 1.6, 0), p.pos, p.yaw));
    }
  }
  if (warm.length) group.add(new THREE.Mesh(mergeGeometries(warm), new THREE.MeshStandardMaterial({ color: 0xffd090, emissive: 0xffa040, emissiveIntensity: 3 })));

  // Ola (T7–T9): cinta LED ondulada sobre la barrera exterior, pabellones de sombra y mirador elevado
  const ribbonPos: number[] = [], ribbonIdx: number[] = [];
  for (const side of [1, -1]) {
    let prev = -1;
    for (let k = 0; k <= track.n; k += 2) {
      const i = k % track.n;
      if (themeName(track, track.s[i]) !== 'Ola') { prev = -1; continue; }
      const e = side > 0 ? track.barrierL[i] : track.barrierR[i];
      const d = clipOffset(track, i, side * (e + 0.6));
      const x = track.px[i] + track.tz[i] * d, z = track.pz[i] - track.tx[i] * d;
      const y = groundY(track, x, z) + 1.6 + Math.sin(track.s[i] * 0.08) * 0.5;
      const v = ribbonPos.length / 3;
      ribbonPos.push(x, y, z, x, y + 0.18, z);
      if (prev >= 0) ribbonIdx.push(prev, v, prev + 1, prev + 1, v, v + 1);
      prev = v;
    }
  }
  if (ribbonIdx.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(ribbonPos, 3));
    g.setIndex(ribbonIdx);
    group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(0x56d0c0).multiplyScalar(1.6), side: THREE.DoubleSide })));
  }
  for (const name of ['T7', 'T8']) {
    const c = corner(track, name);
    if (!c) continue;
    const side = outside(name);
    const p = behind(c.to + 25, side, 14);
    if (clearance(track, p.pos.x, p.pos.z) > 8) group.add(pavilion(p.pos, p.yaw, 1, 0x43a5b6));
  }
  const t8 = corner(track, 'T8');
  if (t8) {
    // Mirador elevado: plataforma sobre pilares con barandilla
    const p = behind(t8.apex, outside('T8'), 18);
    if (clearance(track, p.pos.x, p.pos.z) > 10) {
      solid.push(placed(box(10, 0.4, 5, 0, 5, 0), p.pos, p.yaw, 0xd9dee1));
      for (const [x, z] of [[-4.5, -2], [4.5, -2], [-4.5, 2], [4.5, 2]]) solid.push(placed(box(0.3, 5, 0.3, x, 0, z), p.pos, p.yaw, 0x485f69));
      solid.push(placed(box(10, 1, 0.08, 0, 5.4, 2.46), p.pos, p.yaw, 0x56a889));
    }
  }

  // Cresta (T10–T12): paneles con siluetas de montaña sobre la valla, franjas ámbar, tótem cinético «cóndor» y mirador con bancos en T11
  const mountain = (() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#f4ead8'; ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#d59a36'; ctx.fillRect(0, 112, 512, 16);
    ctx.fillStyle = '#7d5a2a';
    ctx.beginPath(); ctx.moveTo(0, 112);
    for (let x = 0; x <= 512; x += 16) ctx.lineTo(x, 112 - (40 + 30 * Math.sin(x * 0.03) + 25 * Math.sin(x * 0.071 + 1) + 10 * Math.sin(x * 0.2)));
    ctx.lineTo(512, 112); ctx.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const panels: THREE.BufferGeometry[] = [];
  for (let s = 0; s < track.length; s += 14) {
    if (themeName(track, s) !== 'Cresta') continue;
    for (const side of [1, -1]) {
      const p = behind(s, side, 1.2);
      if (clearance(track, p.pos.x, p.pos.z) < 0.5) continue;
      const pl = new THREE.PlaneGeometry(8, 2); pl.translate(0, 2.2, 0);
      panels.push(placed(pl, p.pos, p.yaw + Math.PI / 2));
    }
  }
  if (panels.length) group.add(new THREE.Mesh(mergeGeometries(panels), new THREE.MeshStandardMaterial({ map: mountain, side: THREE.DoubleSide, roughness: 0.8 })));
  const t11 = corner(track, 'T11');
  if (t11) {
    const side = outside('T11');
    const p = behind(t11.apex, side, 10);
    if (clearance(track, p.pos.x, p.pos.z) > 6) {
      // Tótem «cóndor»: mástil y alas que se balancean
      solid.push(placed(box(0.5, 9, 0.5), p.pos, p.yaw, 0x2b3135));
      const wings = new THREE.Group();
      wings.position.copy(p.pos).add(new THREE.Vector3(0, 9, 0));
      const wingGeo = new THREE.BoxGeometry(9, 0.12, 1.4);
      const wp = wingGeo.attributes.position;
      for (let k = 0; k < wp.count; k++) wp.setY(k, wp.getY(k) + Math.abs(wp.getX(k)) * 0.12);
      wingGeo.computeVertexNormals();
      const wm = new THREE.Mesh(wingGeo, new THREE.MeshStandardMaterial({ color: 0xd59a36, metalness: 0.6, roughness: 0.35 }));
      wm.castShadow = true;
      wings.add(wm);
      group.add(wings);
      spinners.push({ obj: wings, speed: 0.35, axis: 'y' });
    }
    const pb = behind(t11.from - 20, side, 9);
    if (clearance(track, pb.pos.x, pb.pos.z) > 5) {
      solid.push(placed(box(8, 0.2, 4, 0, 1.2, 0), pb.pos, pb.yaw, 0xd9dee1));
      for (let k = -1; k <= 1; k++) solid.push(placed(box(1.8, 0.45, 0.5, k * 2.5, 1.4, 1), pb.pos, pb.yaw, 0xd59a36));
    }
  }

  // Terraza (T13–T15): portal de acceso en T13 con mosaico coral y blanco
  const t13 = corner(track, 'T13');
  if (t13) {
    const p = behind(t13.from - 15, outside('T13'), 12);
    if (clearance(track, p.pos.x, p.pos.z) > 8) {
      solid.push(placed(box(0.8, 6, 0.8, -3.5, 0, 0), p.pos, p.yaw, 0xdd7157));
      solid.push(placed(box(0.8, 6, 0.8, 3.5, 0, 0), p.pos, p.yaw, 0xdd7157));
      solid.push(placed(box(8.2, 1.2, 1, 0, 6, 0), p.pos, p.yaw, 0xf4f6f7));
    }
  }

  // Viento (T16–T18): rotores bajos junto a la pista, pórtico de cierre y corredor de luces hacia la recta
  for (const name of ['T16', 'T18']) {
    const c = corner(track, name);
    if (!c) continue;
    for (let k = 0; k < 4; k++) {
      const p = behind(c.from - 40 + k * 12, outside(name), 6);
      if (clearance(track, p.pos.x, p.pos.z) > 3) group.add(windRotor(p.pos, spinners, 0x438da5, 1.8));
    }
  }
  const t18 = corner(track, 'T18');
  if (t18) {
    const lamps: THREE.BufferGeometry[] = [], posts: THREE.BufferGeometry[] = [];
    for (let s = t18.to; s < t18.to + 220; s += 16) {
      for (const side of [1, -1]) {
        const p = behind(s, side, 2.5);
        if (clearance(track, p.pos.x, p.pos.z) < 1) continue;
        posts.push(placed(box(0.16, 4.5, 0.16), p.pos, 0, 0x485f69));
        lamps.push(placed(new THREE.SphereGeometry(0.3, 10, 6).translate(0, 4.7, 0), p.pos, 0));
      }
    }
    solid.push(...posts);
    if (lamps.length) group.add(new THREE.Mesh(mergeGeometries(lamps), new THREE.MeshStandardMaterial({ color: 0xbfe8ff, emissive: 0x9fd8ff, emissiveIntensity: 3 })));
    // Pórtico de cierre sobre el paseo, al final del sector
    const p = behind(t18.from - 70, outside('T18'), 10);
    if (clearance(track, p.pos.x, p.pos.z) > 6) {
      const col = themeColor(track, t18.apex).getHex();
      solid.push(placed(box(0.6, 7, 0.6, -4, 0, 0), p.pos, p.yaw, col));
      solid.push(placed(box(0.6, 7, 0.6, 4, 0, 0), p.pos, p.yaw, col));
      solid.push(placed(box(9, 0.8, 0.8, 0, 7, 0), p.pos, p.yaw, 0xf4f6f7));
    }
  }
}
