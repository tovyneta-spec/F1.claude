import * as THREE from 'three';
import type { Track } from '@v10/track';
import { landscapeOf, seaAt, type Setting } from '../landscape';
import { box, clearance, mergeGeometries, placed, projectPoint, inPitArea, rng } from './common';
import { terrainY } from './scenery';

export interface Landmarks { group: THREE.Group; update(time: number): void }
type V3 = THREE.Vector3;

/** Lo que da carácter a cada paisaje, lejos de la pista: mar, pueblos, molinos, balas de paja, rocas, faro y veleros. */
export function buildLandmarks(track: Track, density: number): Landmarks {
  const group = new THREE.Group(), look = landscapeOf(track), spin: THREE.Object3D[] = [], waves = { value: 0 };
  group.name = 'hitos';
  if (look.land === 'sierra') return { group, update() {} };
  const r = rng(look.cx * 7 + track.n + 11), solid: THREE.BufferGeometry[] = [], used: [number, number, number][] = [];

  /** Sitios libres a entre `min` y `max` metros de la barrera, separados entre sí, en tierra firme. */
  const spots = (n: number, min: number, max: number, apart: number, ok: (x: number, z: number, y: number) => boolean = () => true): V3[] => {
    const out: V3[] = [];
    for (let k = 0; k < 2500 && out.length < n; k++) {
      const i = Math.floor(r() * track.n), side = r() < 0.72 ? 1 : -1, p = track.pointAt(track.s[i], side * ((side > 0 ? track.barrierL[i] : track.barrierR[i]) + min + r() * (max - min))).pos;
      if (clearance(track, p.x, p.z) < min * 0.95 || (inPitArea(track, projectPoint(track, p.x, p.z).s, side, 40) && min < 90)) continue;
      if (used.some(([x, z, a]) => Math.hypot(x - p.x, z - p.z) < Math.max(a, apart))) continue;
      const y = terrainY(track, p.x, p.z);
      if ((look.sea !== null && y < look.sea + 5) || !ok(p.x, p.z, y)) continue;
      used.push([p.x, p.z, apart]); out.push(new THREE.Vector3(p.x, y, p.z));
    }
    return out;
  };

  // ── Pueblos: casas con tejado a dos aguas y una torre
  const style = {
    costa: { wall: [0xf1ece0, 0xe9dcc4, 0xdfe5e6, 0xf0d9b8], roof: [0xa9573a, 0xb4623f], pitch: 0.55 },
    'montaña': { wall: [0xb9ab96, 0xa79983, 0xd9d0c0], roof: [0x4b4f55, 0x5a5350], pitch: 1.05 },
    meseta: { wall: [0xdcc79f, 0xcfae80, 0xefe4cd], roof: [0xa5603c, 0x95543a], pitch: 0.5 },
    isla: { wall: [0xf6f4ee, 0xf3efe4, 0xf7e6c9], roof: [0xe9e4d8, 0xb5694a], pitch: 0.22 },
    sierra: { wall: [0], roof: [0], pitch: 0.5 },
  }[look.land];
  const gable = (w: number, h: number, d: number) => {
    const g = new THREE.BufferGeometry(), a = w / 2, b = d / 2;
    const T = [[-a, 0, b, a, 0, b, 0, h, b], [a, 0, -b, -a, 0, -b, 0, h, -b], [a, 0, b, a, 0, -b, 0, h, -b], [a, 0, b, 0, h, -b, 0, h, b], [-a, 0, -b, -a, 0, b, 0, h, b], [-a, 0, -b, 0, h, b, 0, h, -b]].flat();
    g.setAttribute('position', new THREE.Float32BufferAttribute(T, 3)); g.computeVertexNormals();
    return g;
  };
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  for (const c of spots(3, 110, 300, 420)) {
    const yaw = r() * 3.14, side = (x: number, z: number) => new THREE.Vector3(c.x + x * Math.cos(yaw) + z * Math.sin(yaw), 0, c.z - x * Math.sin(yaw) + z * Math.cos(yaw));
    const onGround = (p: V3) => { p.y = terrainY(track, p.x, p.z) - 0.4; return p; };
    for (let k = 0; k < 22; k++) {
      const p = side(((k % 6) - 2.5) * 15 + (r() - 0.5) * 6, (Math.floor(k / 6) - 1.5) * 19 + (r() - 0.5) * 7);
      if (clearance(track, p.x, p.z) < 60) continue;
      onGround(p);
      if (look.sea !== null && p.y < look.sea + 3) continue;
      const w = 7 + r() * 3.5, d = 9 + r() * 5, h = (r() < 0.45 ? 6.2 : 3.6) + 0.6, a = yaw + (r() < 0.3 ? Math.PI / 2 : 0) + (r() - 0.5) * 0.15, wall = pick(style.wall);
      solid.push(placed(box(w, h, d), p, a, wall));
      solid.push(placed(gable(w + 0.9, (w / 2) * style.pitch * 1.15, d + 0.9).translate(0, h, 0), p, a, pick(style.roof)));
      // Puerta y ventanas oscuras por los cuatro lados
      for (const s of [1, -1]) for (let q = -1; q <= 1; q++) for (let f = 1.3; f < h - 1; f += 2.6) solid.push(placed(box(0.06, 1.2, 0.95, (s * w) / 2, f, q * d * 0.3), p, a, 0x3b4248));
      for (const s of [1, -1]) for (const q of [-1, 1]) solid.push(placed(box(0.95, 1.2, 0.06, q * w * 0.24, 1.3, (s * d) / 2), p, a, 0x3b4248));
    }
    const t = onGround(side(4, 2)), wall = style.wall[0], H = look.land === 'montaña' ? 15 : 19;
    solid.push(placed(box(5, H, 5), t, yaw, wall), placed(box(5.6, 0.6, 5.6, 0, H - 4.6, 0), t, yaw, 0xb9a98c));
    for (const a of [0, 1, 2, 3]) solid.push(placed(box(1.5, 2.4, 0.1, 0, H - 3.4, 2.5), t, yaw + (a * Math.PI) / 2, 0x2f353a));
    solid.push(placed(new THREE.ConeGeometry(4, look.land === 'montaña' ? 7 : 2.6, 4).rotateY(Math.PI / 4).translate(0, H + (look.land === 'montaña' ? 3.5 : 1.3), 0), t, yaw, pick(style.roof)));
  }

  if (look.land === 'meseta') {
    // Molinos de viento, en los altos junto a la pista
    for (const p of spots(6, 26, 80, 120)) {
      const face = projectPoint(track, p.x, p.z), at = track.pointAt(face.s).pos, yaw = Math.atan2(at.x - p.x, at.z - p.z) + (r() - 0.5) * 0.7;
      solid.push(placed(new THREE.CylinderGeometry(3.3, 3.9, 9.5, 16).translate(0, 4.3, 0), p, yaw, 0xf4f0e6), placed(new THREE.CylinderGeometry(3.95, 4.05, 1.5, 16).translate(0, 0.3, 0), p, yaw, 0x6f8fa8));
      solid.push(placed(new THREE.ConeGeometry(3.9, 3.4, 16).translate(0, 10.7, 0), p, yaw, 0x3c3a38), placed(box(1.3, 2.3, 0.12, 0, 0.4, 3.85), p, yaw, 0x5b4632), placed(box(0.9, 0.9, 0.12, 0, 6.2, 3.55), p, yaw, 0x3b4248));
      solid.push(placed(new THREE.CylinderGeometry(0.22, 0.22, 2.4, 6).rotateX(Math.PI / 2).translate(0, 9.3, 3.9), p, yaw, 0x4a3a2a));
      const sails: THREE.BufferGeometry[] = [];
      for (let k = 0; k < 4; k++) {
        const blade = [placed(box(0.22, 8, 0.16, 0, 0.3, 0), new THREE.Vector3(), 0, 0x4a3a2a), placed(box(1.5, 6.4, 0.05, 0.85, 1.7, 0), new THREE.Vector3(), 0, 0xf1ead8)];
        for (let q = 0; q < 6; q++) blade.push(placed(box(1.6, 0.1, 0.12, 0.85, 1.8 + q * 1.2, 0), new THREE.Vector3(), 0, 0x6b563f));
        for (const g of blade) sails.push(g.applyMatrix4(new THREE.Matrix4().makeRotationZ((k * Math.PI) / 2)));
      }
      const wheel = new THREE.Mesh(mergeGeometries(sails), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
      wheel.position.set(p.x + Math.sin(yaw) * 5, p.y + 9.3, p.z + Math.cos(yaw) * 5); wheel.rotation.order = 'YXZ'; wheel.rotation.y = yaw; wheel.rotation.z = r() * 3; wheel.castShadow = true;
      spin.push(wheel); group.add(wheel);
    }
    // Balas de paja por el campo
    const bale = new THREE.CylinderGeometry(0.85, 0.85, 1.35, 12).rotateZ(Math.PI / 2).translate(0, 0.75, 0);
    for (const c of spots(Math.round(20 * density) + 6, 14, 90, 45)) for (let k = 0; k < 5; k++) {
      const x = c.x + (r() - 0.5) * 42, z = c.z + (r() - 0.5) * 42;
      if (clearance(track, x, z) > 8) solid.push(placed(bale, new THREE.Vector3(x, terrainY(track, x, z), z), r() * 3, [0xd9b765, 0xcba656, 0xe0c27a][k % 3]));
    }
  } else {
    // Rocas: grises en la montaña y en la costa, volcánicas en las islas
    const stones = [0, 1, 2].map((k) => { const g = new THREE.IcosahedronGeometry(1, 1).toNonIndexed(), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const h = Math.sin(p.getX(i) * 5.1 + k * 2) * Math.cos(p.getY(i) * 4.3 + k) * Math.sin(p.getZ(i) * 4.7 + k * 3), f = 0.85 + 0.35 * h; p.setXYZ(i, p.getX(i) * f * 1.25, p.getY(i) * f * 0.75, p.getZ(i) * f); } g.computeVertexNormals(); return g; });
    const tones = look.land === 'isla' ? [0x4a3f3a, 0x5a4338, 0x3b3533] : [0x8d8a82, 0x9c978c, 0x77756f];
    for (const c of spots(Math.round((look.land === 'montaña' ? 42 : 24) * density) + 6, 9, 110, 28)) for (let k = 0; k < 4; k++) {
      const s = (k ? 0.5 : 1.3) + r() * (k ? 0.8 : look.land === 'montaña' ? 2.4 : 1.3), x = c.x + (k ? (r() - 0.5) * 9 : 0), z = c.z + (k ? (r() - 0.5) * 9 : 0);
      if (clearance(track, x, z) > s + 2) solid.push(placed(pick(stones), new THREE.Vector3(x, terrainY(track, x, z) + s * 0.15, z), r() * 6, pick(tones), s));
    }
  }

  if (look.sea !== null) {
    group.add(buildSea(track, look, waves));
    // Veleros, y un faro en la orilla
    const boats: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 400 && boats.length < 14 * 3; k++) {
      const a = r() * 6.283, d = look.reach * (0.9 + r() * 1.5) + 180, x = look.cx + Math.cos(a) * d, z = look.cz + Math.sin(a) * d;
      if (seaAt(look, x, z) < 0.98 || clearance(track, x, z) < 190) continue;
      const p = new THREE.Vector3(x, look.sea, z), yaw = r() * 6.28, sail = new THREE.BufferGeometry();
      sail.setAttribute('position', new THREE.Float32BufferAttribute([0, 1.6, 0.4, 0, 12.5, 0.1, 0, 1.6, -4.4, 0, 1.4, 0.7, 0, 1.4, 4.1, 0, 10.5, 0.4], 3)); sail.computeVertexNormals();
      boats.push(placed(new THREE.CylinderGeometry(1.5, 0.7, 1.4, 8).scale(1, 1, 3.4).translate(0, 0.5, 0), p, yaw, 0xf2f2ee), placed(box(0.14, 12.5, 0.14, 0, 0.6, 0.25), p, yaw, 0xd0d3d6), placed(sail, p, yaw, 0xffffff));
    }
    if (boats.length) { const m = new THREE.Mesh(mergeGeometries(boats), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide })); m.userData.sinAO = true; group.add(m); }
    if (look.land === 'costa') {
      let best: V3 | null = null;
      for (let k = 0; k < track.n; k += 12) for (let d = 90; d < 210; d += 15) { const p = track.pointAt(track.s[k], d).pos, y = terrainY(track, p.x, p.z); if (clearance(track, p.x, p.z) > 55 && seaAt(look, p.x, p.z) > 0.8 && y > look.sea + 2.5 && y < look.sea + 7 && (!best || d < 200)) best ??= new THREE.Vector3(p.x, y - 0.5, p.z); }
      if (best) {
        for (let k = 0; k < 5; k++) solid.push(placed(new THREE.CylinderGeometry(2.9 - (k + 1) * 0.27, 2.9 - k * 0.27, 4.4, 18).translate(0, 2.2 + k * 4.4, 0), best, 0, k % 2 ? 0xc4453a : 0xf5f3ec));
        solid.push(placed(new THREE.CylinderGeometry(2.3, 2.3, 0.5, 18).translate(0, 22.2, 0), best, 0, 0x3a4046), placed(new THREE.CylinderGeometry(1.2, 1.2, 2.3, 12).translate(0, 23.6, 0), best, 0, 0xffe9a8), placed(new THREE.ConeGeometry(1.7, 1.5, 12).translate(0, 25.5, 0), best, 0, 0xc4453a));
      }
    }
  }
  const m = new THREE.Mesh(mergeGeometries(solid), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
  m.castShadow = m.receiveShadow = true; m.name = 'pueblos';
  group.add(m);
  return { group, update(time) { waves.value = time; for (const w of spin) w.rotation.z += 0.006; } };
}

/** El mar hasta el horizonte: color según el fondo, espuma en la orilla, olas y reflejos del cielo. */
function buildSea(track: Track, look: Setting, time: { value: number }): THREE.Mesh {
  // Profundidad en una textura que cubre el circuito y sus alrededores
  const N = 160, half = look.reach + 620, d = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = look.cx + ((i + 0.5) / N * 2 - 1) * half, z = look.cz + ((j + 0.5) / N * 2 - 1) * half, k = (j * N + i) * 4;
    d[k] = Math.round(THREE.MathUtils.clamp((look.sea! - terrainY(track, x, z)) / 12, 0, 1) * 255); d[k + 3] = 255;
  }
  const depth = new THREE.DataTexture(d, N, N); depth.magFilter = depth.minFilter = THREE.LinearFilter; depth.needsUpdate = true;
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.16, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uT = time; sh.uniforms.uFondo = { value: depth }; sh.uniforms.uCaja = { value: new THREE.Vector3(look.cx, look.cz, half) };
    sh.vertexShader = 'varying vec3 vMar;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vMar = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = `uniform float uT; uniform sampler2D uFondo; uniform vec3 uCaja; varying vec3 vMar;
      vec2 ola(vec2 p, vec2 k, float v) { return k * cos(dot(p, k) + uT * v); }\n` + sh.fragmentShader
      .replace('#include <map_fragment>', `
        vec2 mp = vMar.xz; float lejos = length(vViewPosition);
        float hondo = texture2D(uFondo, (mp - uCaja.xy) / uCaja.z * 0.5 + 0.5).r;
        vec3 agua = mix(vec3(0.10, 0.36, 0.36), vec3(0.012, 0.085, 0.15), smoothstep(0.03, 0.75, hondo));
        float borde = hondo * 12.0 + sin(uT * 0.7 + mp.x * 0.05 + mp.y * 0.04) * 0.5 + sin(mp.x * 0.31 + mp.y * 0.27) * 0.3;
        agua = mix(agua, vec3(0.8, 0.86, 0.86), 0.85 * (1.0 - smoothstep(0.5, 1.3, borde)));
        diffuseColor.rgb = agua;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.14, 0.34, smoothstep(150.0, 1800.0, lejos));')
      .replace('#include <normal_fragment_maps>', `
        vec2 g = (ola(mp, vec2(0.21, 0.13), 1.1) + ola(mp, vec2(-0.16, 0.29), 1.3) + ola(mp, vec2(0.57, -0.31), 1.9) * 0.6 + ola(mp, vec2(0.9, 1.1), 2.6) * 0.3 * (1.0 - smoothstep(60.0, 260.0, lejos))) * 0.16;
        g *= 1.0 - 0.75 * smoothstep(200.0, 1600.0, lejos);
        normal = normalize((viewMatrix * vec4(-g.x, 1.0, -g.y, 0.0)).xyz);`);
  };
  const m = new THREE.Mesh(new THREE.CircleGeometry(7500, 64).rotateX(-Math.PI / 2), mat);
  m.position.set(look.cx, look.sea!, look.cz); m.userData.sinAO = true; m.name = 'mar';
  return m;
}
