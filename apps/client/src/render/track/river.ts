import * as THREE from 'three';
import type { Track } from '@v10/track';
import { grassTexture } from '../textures';
import { box, clearance, mergeGeometries, placed, rng } from './common';
import { terrainY, treeGeometry } from './scenery';
import { lum, rib, vault, waterMaterial, type Batch, type Frame } from './vault';

export interface River { blocked(x: number, z: number): boolean }

const ARCH_H = 8.2;   // altura libre de la bóveda
const TANK = 3;       // agua entre el cristal y el fondo pintado
const EW = 32;        // semiancho del río
const CREST = 10;     // orilla llana antes del talud
const UP = -185, DOWN = 265; // extremos del río (m a cada lado de la pista)

/**
 * Río Espejo: baja por una loma y cruza por encima de la pista, que entra en la loma por un
 * túnel de cristal. La física no cambia: la pista conserva su cota y solo ve los muros.
 * Coordenadas: q a lo largo de la pista (desde el centro del túnel) y v hacia fuera (izquierda).
 */
export function buildRiver(track: Track, group: THREE.Group, batch: Batch, uTime: { value: number }, density: number): River {
  const tn = track.meta.tunnel!;
  const s0 = (tn.from + tn.to) / 2, Q = (tn.to - tn.from) / 2, i0 = track.indexAt(s0);
  const half = Math.max(track.barrierL[i0], track.barrierR[i0]);
  const V = half + 4.6; // borde de la trinchera de entrada
  const T = new THREE.Vector3(track.tx[i0], 0, track.tz[i0]), N = new THREE.Vector3(track.tz[i0], 0, -track.tx[i0]);
  const P0 = track.pointAt(s0, 0).pos;
  const axis = (q: number) => track.pointAt(s0 + Math.max(-85, Math.min(85, q)), 0);
  const sag = (q: number) => { const p = axis(q).pos; return (p.x - P0.x) * N.x + (p.z - P0.z) * N.z; };
  const at = (q: number, v: number) => { const k = v + sag(q); return new THREE.Vector3(P0.x + T.x * q + N.x * k, 0, P0.z + T.z * q + N.z * k); };
  const yT = (q: number) => axis(q).pos.y;

  // Forma del río: eje, semiancho y nivel del agua según v
  const centre = (v: number) => (v > 70 ? -((v - 70) ** 2) * 0.0036 : v < -70 ? (v + 70) ** 2 * 0.004 : 0);
  const width = (v: number) => {
    const cap = v < UP + 45 ? (UP + 45 - v) / 45 : v > DOWN - 60 ? (v - DOWN + 60) / 60 : 0;
    const bulge = 1 + 0.35 * Math.exp(-(((v - 190) / 60) ** 2)) + 0.25 * Math.exp(-(((v + 130) / 40) ** 2));
    return cap >= 1 ? 0 : EW * bulge * Math.sqrt(1 - cap * cap);
  };
  const high = yT(-Q) + ARCH_H + TANK - 0.3;
  let low = 0;
  for (let v = V + 40; v < DOWN; v += 12) for (const e of [-1, 0, 1]) { const p = at(centre(v) + e * width(v), v); low = Math.max(low, terrainY(track, p.x, p.z) + 0.8); }
  const fall0 = V + 24, fall1 = V + 34;
  const level = (v: number) => { const t = Math.min(1, Math.max(0, (v - fall0) / (fall1 - fall0))); return high + (low - high) * t * t * (3 - 2 * t); };
  const past = (v: number) => Math.max(0, UP - v, v - DOWN);
  /** Altura de la loma a `e` metros del eje del río. */
  const bank = (e: number, v: number) => { const o = e + past(v) - width(v) - CREST; return level(v) + 0.5 - Math.max(0, o) / 2.4; };
  const surface = (q: number, v: number) => { const p = at(q, v); return Math.max(bank(Math.abs(q - centre(v)), v), terrainY(track, p.x, p.z) - 1.5); };

  // ── Loma: malla en (q, v), con la trinchera de la pista recortada
  const vs = new Set<number>();
  for (let v = UP - 40; v <= DOWN + 40; v += 6) if (Math.abs(Math.abs(v) - V) > 3) vs.add(v);
  [-V, V, fall0, fall1].forEach((v) => vs.add(v));
  const rows = [...vs].sort((a, b) => a - b);
  const outs = [0, 0.6, 4, CREST, 16, 24, 32, 40];
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], wet: number[] = [], wcol: number[] = [], widx: number[] = [];
  const cols = outs.length * 2, W = 10;
  rows.forEach((v, r) => {
    const w = width(v), c = centre(v), offs = [...outs.map((o) => -w - o).reverse(), ...outs.map((o) => w + o)];
    for (const e of offs) {
      const q = c + e, p = at(q, v), y = surface(q, v) - (Math.abs(e) <= w + 0.01 ? 1.4 : 0);
      pos.push(p.x, y, p.z); uv.push(q / 8, v / 8);
    }
    for (let k = 0; k <= W; k++) {
      const q = c - w + (2 * w * k) / W, p = at(q, v);
      wet.push(p.x, level(v), p.z);
      // Bajo el agua se adivina la luz del túnel; en la cascada, espuma
      const glow = Math.abs(v) < half + 3 && Math.abs(q) < Q ? 1.55 : 1, foam = v > fall0 - 1 && v < fall1 + 7 ? 3.2 : 1;
      wcol.push(foam > 1 ? 3.6 : 0.9, foam > 1 ? 1 : glow, foam > 1 ? 1.6 : 1);
    }
    if (!r) return;
    const a = (r - 1) * cols, b = r * cols, vm = (v + rows[r - 1]) / 2;
    for (let k = 0; k < cols - 1; k++) {
      if (k === outs.length - 1) continue; // el cauce lo cubre el agua
      const qm = c + (offs[k] + offs[k + 1]) / 2;
      if (Math.abs(vm) < V && Math.abs(qm) > Q) continue;
      idx.push(a + k, a + k + 1, b + k, a + k + 1, b + k + 1, b + k);
    }
    const wa = (r - 1) * (W + 1), wb = r * (W + 1);
    if (w > 0 || width(rows[r - 1]) > 0) for (let k = 0; k < W; k++) widx.push(wa + k, wa + k + 1, wb + k, wa + k + 1, wb + k + 1, wb + k);
  });
  const mk = (p: number[], i: number[], extra: [string, number[], number][], m: THREE.Material) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    for (const [n, d, k] of extra) g.setAttribute(n, new THREE.Float32BufferAttribute(d, k));
    g.setIndex(i); g.computeVertexNormals();
    // Normales hacia arriba aunque el orden de las caras salga al revés
    const nn = g.attributes.normal; for (let k = 0; k < nn.count; k++) if (nn.getY(k) < 0) nn.setXYZ(k, -nn.getX(k), -nn.getY(k), -nn.getZ(k));
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.userData.sinAO = true; group.add(mesh);
    return mesh;
  };
  // Cara superior visible: las caras de la loma se orientan hacia arriba
  const p3 = (k: number) => new THREE.Vector3(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
  if (new THREE.Triangle(p3(idx[0]), p3(idx[1]), p3(idx[2])).getNormal(new THREE.Vector3()).y < 0) for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
  const hill = mk(pos, idx, [['uv', uv, 2]], new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 1 }));
  hill.castShadow = true; hill.name = 'loma';
  mk(wet, widx, [['color', wcol, 3]], waterMaterial(uTime)).name = 'rio';

  // ── Túnel: costillas, cristal, acuario y bocas
  const frames: Frame[] = [];
  for (let k = 0; k <= 28; k++) { const q = -Q + (2 * Q * k) / 28; frames.push({ p: at(q, 0).setY(yT(q) - 0.1), n: N, half: half + 1.15, h: ARCH_H }); }
  frames.forEach((f, k) => {
    if (k % 2 === 0) batch.add('tunel', rib(f, 0.45, 0.4, 0x27414c));
    else if (k % 4 === 1) batch.glow('tunel', rib(f, 0.08, 0.14, lum(k % 8 === 1 ? 0x7ff0ff : 0xffc070, 1.7), 0.02));
  });
  const glass = new THREE.Mesh(vault(frames, 0.2), new THREE.MeshStandardMaterial({ color: 0x9fe8f0, transparent: true, opacity: 0.13, roughness: 0.04, metalness: 0.3, side: THREE.DoubleSide, depthWrite: false }));
  glass.userData.sinAO = true; group.add(glass);
  const tank = new THREE.Mesh(vault(frames, TANK - 0.4), new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uTime },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; varying vec2 vUv;
      void main() {
        float up = sin(vUv.y * 3.14159), t = uTime * 0.7;
        vec2 p = vec2(vUv.x * 0.42, vUv.y * 13.0);
        float a = sin(p.x + sin(p.y * 1.3 + t) * 1.2 + t), b = sin(p.y * 1.7 + sin(p.x * 1.5 - t) * 1.3 - t * 0.6);
        float caus = pow(1.0 - abs(a * 0.5 + b * 0.5), 7.0);
        float rays = 0.5 + 0.5 * sin(vUv.x * 0.8 + sin(t * 0.5) * 1.5);
        vec3 c = mix(vec3(0.006, 0.07, 0.12), vec3(0.03, 0.42, 0.52), up * up) + vec3(0.12, 0.5, 0.5) * caus * (0.15 + up * 0.7) + vec3(0.02, 0.12, 0.13) * rays * up;
        c = mix(c, vec3(0.20, 0.17, 0.10), smoothstep(0.14, 0.03, min(vUv.y, 1.0 - vUv.y)) * 0.7);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  tank.userData.sinAO = true; group.add(tank);

  // Peces luminosos: nadan en bucle a lo largo del acuario (en el sombreador)
  const body = new THREE.SphereGeometry(0.5, 8, 5); body.scale(0.3, 0.42, 1.3);
  const tail = new THREE.ConeGeometry(0.3, 0.5, 4); tail.rotateX(Math.PI / 2); tail.scale(0.25, 1, 1); tail.translate(0, 0, -0.78);
  const rand = rng(88), count = Math.round(40 + 70 * density);
  const fishMat = new THREE.MeshBasicMaterial();
  fishMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float ph = fract(instanceMatrix[3].y * 7.31 + instanceMatrix[3].z * 3.17), k = length(instanceMatrix[2].xyz);
      transformed.x += sin(uTime * 7.0 + ph * 40.0 + position.z * 3.0) * 0.12;
      transformed.y += sin(uTime * 0.8 + ph * 30.0) * 0.5;
      transformed.z += mod(ph * ${(2 * Q).toFixed(1)} + uTime * (1.5 + ph * 2.5), ${(2 * Q).toFixed(1)}) / k;`);
  };
  const fish = new THREE.InstancedMesh(mergeGeometries([body, tail]), fishMat, count);
  const m = new THREE.Matrix4(), q4 = new THREE.Quaternion();
  for (let k = 0; k < count; k++) {
    const back = k % 3 === 0 ? -1 : 1, th = Math.PI * (0.1 + 0.8 * rand()), r = 1.2 + rand() * 0.7;
    const spot = (q: number) => at(q, Math.cos(th) * (half + 1.15 + r)).setY(yT(q) + 1.2 + Math.sin(th) * (ARCH_H - 1.2 + r));
    const a = spot(-Q * back), b = spot(Q * back);
    q4.setFromRotationMatrix(new THREE.Matrix4().lookAt(b, a, new THREE.Vector3(0, 1, 0)));
    const sc = 0.5 + rand() * 0.7;
    fish.setMatrixAt(k, m.compose(a, q4, new THREE.Vector3(sc, sc, sc)));
    fish.setColorAt(k, lum([0x5ff5ff, 0xffb347, 0xff7a5c, 0xc58bff, 0xf5ff9a][k % 5], 1.5));
  }
  fish.boundingSphere = new THREE.Sphere(at(0, 0).setY(yT(0) + 5), Q + 20);
  fish.userData.sinAO = true;
  group.add(fish);

  // Bocas: muro de piedra con el hueco de la bóveda, aro de luz, rótulo y muros laterales de contención
  const sign = document.createElement('canvas'); sign.width = 1024; sign.height = 128;
  const ctx = sign.getContext('2d')!;
  ctx.fillStyle = '#172b36'; ctx.fillRect(0, 0, 1024, 128);
  ctx.fillStyle = '#8ff3ff'; ctx.font = '800 92px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('RÍO ESPEJO', 512, 70);
  const map = new THREE.CanvasTexture(sign); map.colorSpace = THREE.SRGBColorSpace;
  const signs: THREE.BufferGeometry[] = [], falls: THREE.BufferGeometry[] = [];
  const yaw = Math.atan2(T.x, T.z);
  for (const end of [-1, 1]) {
    const q = end * Q, y0 = yT(q), top = bank(Q, 0) + 0.7 - y0, a = half + 1.15;
    const shape = new THREE.Shape([[-V - 1, -1.5], [V + 1, -1.5], [V + 1, top], [-V - 1, top]].map(([x, y]) => new THREE.Vector2(x, y)));
    const hole = new THREE.Path([[-a, -1.5], ...Array.from({ length: 25 }, (_, k) => { const t = Math.PI * (1 - k / 24); return [Math.cos(t) * a, 1.2 + Math.sin(t) * (ARCH_H - 1.2)]; }), [a, -1.5]].map(([x, y]) => new THREE.Vector2(x, y)));
    shape.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 1.4, bevelEnabled: false });
    if (end < 0) g.translate(0, 0, -1.4);
    batch.add('tunel', placed(g, at(q, 0).setY(y0), yaw, 0x51626a));
    // Coronación clara y hiladas horizontales
    batch.add('tunel', placed(new THREE.BoxGeometry(2 * V + 2.6, 0.45, 2), at(q + end * 0.7, 0).setY(y0 + top), yaw, 0xd9dee1));
    const f: Frame = { p: at(q + end * 1.45, 0).setY(y0 - 0.1), n: N, half: a, h: ARCH_H };
    batch.glow('tunel', rib(f, 0.35, 0.2, lum(0x43e0f0, 2.2), 0.15));
    const plate = new THREE.PlaneGeometry(13, 1.6);
    signs.push(placed(plate, at(q + end * 1.55, 0).setY(y0 + (ARCH_H + top) / 2 + 0.1), yaw + (end > 0 ? 0 : Math.PI)));
    for (const side of [-1, 1]) falls.push(placed(new THREE.PlaneGeometry(2.7, top + 1.2).translate(0, (top - 1.2) / 2 + 0.2, 0), at(q + end * 1.62, side * (a + 1.95)).setY(y0), yaw + (end > 0 ? 0 : Math.PI)));
    for (const side of [-1, 1]) {
      for (let k = 0; k < 9; k++) {
        const qa = end * (Q + k * 4.5), qb = end * (Q + (k + 1) * 4.5);
        const A = at(qa, side * V), B = at(qb, side * V), ha = surface(qa, side * V) + 0.4, hb = surface(qb, side * V) + 0.4;
        const w = new THREE.BufferGeometry();
        const ya = yT(qa) - 1.5, yb = yT(qb) - 1.5;
        if (ha - ya < 1.6 && hb - yb < 1.6) break;
        w.setAttribute('position', new THREE.Float32BufferAttribute([A.x, ya, A.z, B.x, yb, B.z, A.x, ha, A.z, B.x, yb, B.z, B.x, hb, B.z, A.x, ha, A.z], 3));
        w.computeVertexNormals();
        batch.add('tunel', placed(w, new THREE.Vector3(), 0, k % 2 ? 0x51626a : 0x5b6d75));
        batch.add('tunel', placed(box(0.25, 5, 0.25), A.clone().setY(ya + 1.4).addScaledVector(N, -side * 1.6), 0, 0x27414c));
        batch.glow('tunel', placed(new THREE.SphereGeometry(0.32, 8, 6), A.clone().setY(ya + 6.6).addScaledVector(N, -side * 1.6), 0, lum(k % 2 ? 0xffc070 : 0x7ff0ff, 1.8)));
      }
    }
  }
  const sm = new THREE.Mesh(mergeGeometries(signs), new THREE.MeshBasicMaterial({ map })); sm.userData.sinAO = true; group.add(sm);

  // Cascadas a los lados de cada boca: el río rebosa por el muro
  const fm = new THREE.Mesh(mergeGeometries(falls), new THREE.ShaderMaterial({
    uniforms: { uTime }, vertexShader: 'varying vec3 vP; varying vec2 vUv; void main() { vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; varying vec3 vP; varying vec2 vUv;
      float h(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        float c = floor(vUv.x * 16.0), y = vP.y * 0.35 + uTime * (1.9 + h(c) * 0.8) + h(c + 7.0) * 9.0;
        float f = smoothstep(0.35, 1.0, sin(y * 3.0) * 0.5 + sin(y * 7.3 + c) * 0.3 + 0.35);
        vec3 k = mix(vec3(0.04, 0.42, 0.52), vec3(0.85, 1.05, 1.1), f * 0.75 + smoothstep(0.16, 0.0, vUv.y) * 0.6);
        gl_FragColor = vec4(k, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  fm.userData.sinAO = true; group.add(fm);

  // Orillas: árboles bajos, matas y flores
  const trees = [treeGeometry(0), treeGeometry(1)];
  const bush = new THREE.IcosahedronGeometry(0.8, 0);
  for (let k = 0; k < 260 * density + 60; k++) {
    const v = UP - 10 + rand() * (DOWN - UP), side = rand() < 0.5 ? -1 : 1, e = width(v) + 2 + rand() * 30, q = centre(v) + side * e;
    const p = at(q, v);
    if (Math.abs(v) < V + 2 && Math.abs(q) > Q - 1) continue;
    if (Math.abs(v) >= V && clearance(track, p.x, p.z) < 5) continue;
    p.y = Math.max(surface(q, v), terrainY(track, p.x, p.z)) - 0.1;
    if (k % 4 === 0) batch.add('tunel', placed(trees[k % 8 ? 0 : 1], p, rand() * 6, undefined, 0.45 + rand() * 0.35));
    else batch.add('tunel', placed(bush, p, rand() * 6, [0x4f7f3a, 0x6f9a48, 0xdd7157, 0xf2bd52, 0x9b6fc4][Math.floor(rand() * 5)], 0.6 + rand() * 0.8));
  }

  return {
    blocked(x, z) {
      const dx = x - P0.x, dz = z - P0.z, q = dx * T.x + dz * T.z, v = dx * N.x + dz * N.z - sag(q);
      return v > UP - 30 && v < DOWN + 30 && Math.abs(q - centre(v)) < width(v) + CREST + 22;
    },
  };
}
