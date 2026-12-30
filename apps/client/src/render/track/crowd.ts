import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Quality } from '../environment';

/** Espectador: +z es hacia donde mira. Sentado, el origen es el suelo bajo la butaca. */
export interface Person { pos: THREE.Vector3; yaw: number; sit?: boolean }

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
type P3 = [number, number, number];
/** Articulaciones de una postura; los pares van [izquierda (+x), derecha (−x)]. */
interface Pose { hip: P3; neck: P3; knee: [P3, P3]; foot: [P3, P3]; elbow: [P3, P3]; hand: [P3, P3]; nod?: number }
interface Look { slim: boolean; hair: 'corto' | 'largo' | 'gorra'; phone?: boolean; bag?: boolean; shorts?: boolean }

const pair = (x: number, y: number, z: number): [P3, P3] => [[x, y, z], [-x, y, z]];
const UP: Pose = { hip: [0, 0.92, 0], neck: [0, 1.45, 0], knee: pair(0.1, 0.5, 0.02), foot: pair(0.12, 0.07, 0), elbow: pair(0.25, 1.15, -0.02), hand: pair(0.24, 0.9, 0.06) };
const SIT: Pose = { hip: [0, 0.52, 0.02], neck: [0, 1.04, 0.03], knee: pair(0.12, 0.5, 0.42), foot: pair(0.13, 0.07, 0.4), elbow: pair(0.25, 0.76, 0.1), hand: pair(0.13, 0.62, 0.33) };
const CHEER: Pose = { ...UP, elbow: pair(0.31, 1.62, 0.03), hand: pair(0.27, 1.9, 0.06), nod: -0.12 };
const fwd = (p: Pose, z: number): Pose => { const m = (a: P3): P3 => [a[0], a[1], a[2] + z], d = (a: [P3, P3]): [P3, P3] => [m(a[0]), m(a[1])]; return { ...p, hip: m(p.hip), neck: m(p.neck), knee: d(p.knee), foot: d(p.foot), elbow: d(p.elbow), hand: d(p.hand) }; };

/** Posturas en reposo y su versión animando. Las dos primeras son sentadas. */
const POSES: { look: Look; idle: Pose; cheer: Pose }[] = [
  { look: { slim: false, hair: 'gorra' }, idle: SIT, cheer: fwd(CHEER, 0.3) },
  { look: { slim: true, hair: 'largo' }, idle: { ...SIT, neck: [0, 1.02, 0.12], elbow: pair(0.22, 0.76, 0.24), hand: pair(0.04, 0.84, 0.42) }, cheer: fwd({ ...CHEER, elbow: [[0.3, 1.6, 0.05], [-0.28, 1.2, 0.12]], hand: [[0.24, 1.88, 0.08], [-0.12, 1.32, 0.3]] }, 0.3) },
  { look: { slim: false, hair: 'corto', bag: true }, idle: { ...UP, knee: [[0.11, 0.5, 0.05], [-0.1, 0.5, 0]], foot: [[0.17, 0.07, 0.05], [-0.11, 0.07, -0.02]], elbow: [[0.26, 1.16, 0], [-0.27, 1.16, -0.05]], hand: [[0.12, 1.06, 0.18], [-0.2, 0.92, 0.04]] }, cheer: CHEER },
  { look: { slim: true, hair: 'largo', shorts: true }, idle: { ...UP, hip: [0.03, 0.92, 0], elbow: pair(0.2, 1.16, 0.06), hand: [[-0.08, 1.18, 0.17], [0.08, 1.14, 0.19]] }, cheer: { ...CHEER, hand: pair(0.16, 1.92, 0.08) } },
  { look: { slim: false, hair: 'gorra', phone: true, shorts: true }, idle: { ...UP, elbow: [[0.2, 1.22, 0.16], [-0.26, 1.15, -0.02]], hand: [[0.06, 1.42, 0.34], [-0.2, 0.96, 0.1]], nod: 0.05 }, cheer: { ...CHEER, elbow: [[0.24, 1.5, 0.12], [-0.31, 1.6, 0]], hand: [[0.14, 1.74, 0.24], [-0.26, 1.9, 0.02]] } },
];
// Máscara de color: r = camiseta, g = pantalón, b = piel; valores bajos dan pelo y calzado
const SHIRT: P3 = [1, 0, 0], PANTS: P3 = [0, 1, 0], SKIN: P3 = [0, 0, 1], HAIR: P3 = [0, 0, 0.16], SHOE: P3 = [0.06, 0.3, 0.06], BLACK: P3 = [0.01, 0.01, 0.01];

/** Cuerpo entero en una postura. Con el mismo `look` siempre sale el mismo número de vértices en el mismo orden. */
function figure(p: Pose, k: Look): { pos: number[]; nor: number[]; mask: number[] } {
  const pos: number[] = [], nor: number[] = [], mask: number[] = [];
  const part = (g0: THREE.BufferGeometry, m: P3) => {
    const g = g0.index ? g0.toNonIndexed() : g0, a = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < a.count; i++) { pos.push(a.getX(i), a.getY(i), a.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); mask.push(...m); }
  };
  const Y = V(0, 1, 0), limb = (a: THREE.Vector3, b: THREE.Vector3, r1: number, r2: number, m: P3) => {
    const d = b.clone().sub(a), l = d.length();
    part(new THREE.CylinderGeometry(r2, r1, l, 7, 1, true).translate(0, l / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.normalize())).translate(a.x, a.y, a.z), m);
  };
  const ball = (c: THREE.Vector3, r: number, m: P3, sy = 1) => part(new THREE.SphereGeometry(r, 7, 5).scale(1, sy, 1).translate(c.x, c.y, c.z), m);
  const hip = V(...p.hip), neck = V(...p.neck), axis = neck.clone().sub(hip), L = axis.length(), turn = new THREE.Quaternion().setFromUnitVectors(Y, axis.clone().normalize());
  const at = (t: number, x = 0, z = 0) => V(x, t * L, z).applyQuaternion(turn).add(hip);
  // Tronco por secciones elípticas: cadera con el color del pantalón, el resto camiseta
  const w = k.slim ? 0.87 : 1, tube = (rings: [number, number, number][], m: P3) => {
    const S = 10, ps: number[] = [], ix: number[] = [];
    rings.forEach(([t, rx, rz], i) => { for (let j = 0; j < S; j++) { const a = (j / S) * 6.2832, q = at(t, Math.cos(a) * rx * w, Math.sin(a) * rz); ps.push(q.x, q.y, q.z); if (i) { const u = (i - 1) * S, v = i * S, n = (j + 1) % S; ix.push(u + j, v + j, u + n, u + n, v + j, v + n); } } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(ps, 3)); g.setIndex(ix); g.computeVertexNormals(); part(g, m);
  };
  tube([[-0.16, 0.05, 0.06], [-0.1, 0.15, 0.115], [0.06, 0.16, 0.118]], PANTS);
  tube([[0.02, 0.172, 0.13], [0.14, 0.162, 0.12], [0.42, k.slim ? 0.142 : 0.158, 0.108], [0.72, 0.182, 0.122], [0.9, 0.175, 0.1], [0.98, 0.09, 0.075], [1.01, 0.055, 0.055]], SHIRT);
  for (const s of [0, 1]) {
    const x = s ? -1 : 1, h = at(-0.03, x * 0.085), kn = V(...p.knee[s]), f = V(...p.foot[s]);
    limb(h, kn, 0.088, 0.062, PANTS); ball(kn, k.shorts ? 0.052 : 0.062, k.shorts ? SKIN : PANTS); limb(kn, V(f.x, f.y + 0.03, f.z), k.shorts ? 0.054 : 0.06, k.shorts ? 0.038 : 0.05, k.shorts ? SKIN : PANTS);
    part(new THREE.SphereGeometry(0.06, 8, 4).scale(0.82, 0.8, 2).translate(f.x, f.y - 0.02, f.z + 0.055), SHOE);
    const sh = at(0.88, x * 0.162 * w), e = V(...p.elbow[s]), ha = V(...p.hand[s]), mid = sh.clone().lerp(e, 0.7);
    ball(sh, 0.055, SHIRT); limb(sh, mid, 0.054, 0.054, SHIRT); limb(sh.clone().lerp(e, 0.6), e, 0.042, 0.037, SKIN); ball(e, 0.038, SKIN); limb(e, ha, 0.037, 0.026, SKIN); ball(ha, 0.042, SKIN, 1.15);
  }
  const top = at(1), hc = V(0, 0.155, 0.018), head = (g: THREE.BufferGeometry, m: P3) => part(g.rotateX(p.nod ?? 0).translate(top.x, top.y, top.z), m);
  head(new THREE.CylinderGeometry(0.045, 0.05, 0.12, 7, 1, true).translate(0, 0.03, 0), SKIN);
  head(new THREE.SphereGeometry(1, 11, 8).scale(0.083, 0.112, 0.097).translate(hc.x, hc.y, hc.z), SKIN);
  head(new THREE.SphereGeometry(0.018, 5, 4).translate(0, hc.y - 0.01, hc.z + 0.1), SKIN);
  if (k.phone || k.bag) head(new THREE.CylinderGeometry(0.088, 0.086, 0.036, 9, 1, true, -1.15, 2.3).scale(0.97, 1, 1.16).translate(0, hc.y + 0.014, hc.z), BLACK); // gafas de sol
  else for (const x of [0.032, -0.032]) head(new THREE.SphereGeometry(0.011, 5, 4).translate(x, hc.y + 0.016, hc.z + 0.087), BLACK);
  const cap = (r: number, to: number, tilt: number) => new THREE.SphereGeometry(1, 11, 5, 0, 6.2832, 0, to).rotateX(tilt).scale(0.083 * r, 0.112 * r, 0.097 * r).translate(hc.x, hc.y, hc.z - 0.004);
  head(cap(1.09, 1.75, -0.62), HAIR);
  if (k.hair === 'largo') head(new THREE.SphereGeometry(1, 9, 6).scale(0.088, 0.17, 0.05).translate(0, 0.08, -0.055), HAIR);
  if (k.hair === 'gorra') { head(cap(1.15, 1.35, -0.12), SHIRT); head(new THREE.CylinderGeometry(0.08, 0.08, 0.012, 9, 1, false, -1.4, 2.8).scale(1, 1, 1.25).translate(0, hc.y + 0.036, hc.z + 0.07), SHIRT); }
  if (k.phone) { const h = p.hand[0]; part(new THREE.BoxGeometry(0.075, 0.15, 0.012).translate(h[0], h[1] + 0.07, h[2] + 0.02), BLACK); }
  if (k.bag) { const c = at(0.6, 0, -0.17); part(new THREE.SphereGeometry(1, 8, 6).scale(0.14, 0.2, 0.09).translate(c.x, c.y, c.z), SHOE); }
  return { pos, nor, mask };
}

const VIEWS = 8, CW = 96, CH = 192, BOX = { w: 1.2, h: 2.4, y: -0.05 };

/** Siluetas de lejos: cada postura (en reposo y animando) dibujada desde 8 ángulos con los mismos triángulos que en 3D. */
function atlas(figs: ReturnType<typeof figure>[]): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = VIEWS * CW; c.height = figs.length * CH;
  const g = c.getContext('2d')!; g.lineWidth = 0.8;
  figs.forEach((f, row) => {
    const n = f.pos.length / 9;
    for (let v = 0; v < VIEWS; v++) {
      const a = (v / VIEWS) * 6.2832, ca = Math.cos(a), sa = Math.sin(a), tri: { d: number; p: number[]; css: string }[] = [];
      for (let t = 0; t < n; t++) {
        const o = t * 9, p: number[] = []; let d = 0, face = 0, up = 0;
        for (let i = 0; i < 3; i++) { const x = f.pos[o + i * 3], y = f.pos[o + i * 3 + 1], z = f.pos[o + i * 3 + 2]; p.push((v + 0.5 + (x * ca - z * sa) / BOX.w) * CW, (row + 1 - (y - BOX.y) / BOX.h) * CH); d += x * sa + z * ca; face += f.nor[o + i * 3] * sa + f.nor[o + i * 3 + 2] * ca; up += f.nor[o + i * 3 + 1]; }
        if (face < -0.6) continue;
        const k = (0.66 + 0.2 * Math.max(0, face / 3) + 0.14 * (up / 3 + 1) * 0.5) * 255, m = f.mask;
        tri.push({ d, p, css: `rgb(${m[o] * k},${m[o + 1] * k},${m[o + 2] * k})` });
      }
      tri.sort((p, q) => p.d - q.d);
      for (const { p, css } of tri) { g.fillStyle = g.strokeStyle = css; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[2], p[3]); g.lineTo(p[4], p[5]); g.closePath(); g.fill(); g.stroke(); }
    }
  });
  const t = new THREE.CanvasTexture(c); t.anisotropy = 2;
  return t;
}

/** Personas en 3D a la vez y hasta qué distancia, por calidad. */
const NEAR: Record<Quality, { cap: number; radius: number }> = { alta: { cap: 700, radius: 42 }, media: { cap: 260, radius: 28 }, baja: { cap: 0, radius: 0 } };
const CLOTHES = [0xd5a12b, 0x43a5b6, 0xdd7157, 0xf0f1ee, 0x1d3340, 0x56a889, 0xc27a49, 0xc83c3c, 0x3a6fd0, 0xe4e2da, 0x2b2d31, 0x8d9aa3];
const MAX_CARS = 11;

interface Fan { m: THREE.Matrix4; x: number; y: number; z: number; pose: number; r: P3; col: THREE.Color }

/** Todo el público: siluetas por zonas y, alrededor de la cámara, las mismas personas en 3D. */
export class Crowd {
  readonly group = new THREE.Group();
  private readonly fans: Fan[] = [];
  private readonly near: THREE.InstancedMesh[] = [];
  /** Sombra de contacto: la de las cascadas se pierde en algo tan fino como un pie. */
  private readonly feet: THREE.InstancedMesh | null = null;
  private readonly flat: THREE.MeshStandardMaterial;
  private readonly last = V(1e9, 0, 0);
  private readonly limit: { cap: number; radius: number };
  private readonly uniforms = { uTime: { value: 0 }, uCentro: { value: V(0, 0, 0) }, uRadio: { value: 0 }, uCoches: { value: Array.from({ length: MAX_CARS }, () => V(1e6, 0, 0)) }, uFiesta: { value: 0 }, uFiguras: { value: null as THREE.Texture | null } };

  constructor(private readonly quality: Quality) {
    this.group.name = 'público cercano';
    this.limit = NEAR[quality];
    const idle = POSES.map((p) => figure(p.idle, p.look)), cheer = POSES.map((p) => figure(p.cheer, p.look));
    this.uniforms.uFiguras.value = atlas([...idle, ...cheer]);
    this.flat = this.material(true);
    if (!this.limit.cap) return;
    const solid = this.material(false);
    POSES.forEach((_, k) => {
      const raw = new THREE.BufferGeometry(), set = (n: string, a: number[]) => raw.setAttribute(n, new THREE.Float32BufferAttribute(a, 3));
      set('position', idle[k].pos); set('normal', idle[k].nor); set('posB', cheer[k].pos); set('norB', cheer[k].nor); set('mascara', idle[k].mask);
      const g = mergeVertices(raw, 1e-4);
      g.setAttribute('azar', new THREE.InstancedBufferAttribute(new Float32Array(this.limit.cap * 3), 3).setUsage(THREE.DynamicDrawUsage));
      const m = new THREE.InstancedMesh(g, solid, this.limit.cap);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.setColorAt(0, new THREE.Color()); m.count = 0;
      m.frustumCulled = false; m.receiveShadow = true; m.castShadow = k > 1; m.userData.sinAO = true; m.name = `público 3D ${k}`;
      this.near.push(m); this.group.add(m);
    });
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d')!, gr = g.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,.62)'); gr.addColorStop(0.45, 'rgba(0,0,0,.38)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    this.feet = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.85, 0.7).rotateX(-Math.PI / 2).translate(0, 0.035, 0.05), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), this.limit.cap);
    this.feet.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.feet.count = 0; this.feet.frustumCulled = false; this.feet.userData.sinAO = true; this.feet.name = 'público (contacto)';
    this.group.add(this.feet);
  }

  private material(flat: boolean) {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.85, side: flat ? THREE.DoubleSide : THREE.FrontSide });
    if (flat) m.defines = { ...m.defines, PLANO: '' };
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = `uniform float uTime, uRadio, uFiesta; uniform vec3 uCentro, uCoches[${MAX_CARS}]; attribute vec3 azar; varying vec3 vPiel, vPantalon;
        #ifdef PLANO
          attribute float postura; varying vec2 vFig;
        #else
          attribute vec3 posB, norB, mascara; varying vec3 vMascara;
        #endif
        vec3 paleta(float t, vec3 a, vec3 b, vec3 c, vec3 d) { return t < 0.3 ? a : t < 0.6 ? b : t < 0.82 ? c : d; }
        // Cuánto anima: sube cuando se acerca un coche, cada cual a su distancia
        float animo() {
          float d = 1e6; for (int k = 0; k < ${MAX_CARS}; k++) d = min(d, distance(uCoches[k].xz, instanceMatrix[3].xz));
          float lejos = 38.0 + 45.0 * azar.x;
          return max(uFiesta * step(0.15, azar.y), step(0.42, azar.y) * (1.0 - smoothstep(lejos - 22.0, lejos, d)));
        }\n` + sh.vertexShader
        .replace('#include <beginnormal_vertex>', `
          float gAnimo = animo(), gFase = azar.z * 6.283;
          #ifdef PLANO
            vec3 aCam = cameraPosition - instanceMatrix[3].xyz;
            vec2 lCam = normalize(vec2(dot(instanceMatrix[0].xyz, aCam), dot(instanceMatrix[2].xyz, aCam)) + 1e-6);
            vec3 objectNormal = normalize(vec3(lCam.x, 0.55, lCam.y));
          #else
            vec3 objectNormal = normalize(mix(normal, norB, gAnimo));
          #endif`)
        .replace('#include <begin_vertex>', `
          #ifdef PLANO
            float vista = mod(floor(atan(lCam.x, lCam.y) / 6.28318 * ${VIEWS}.0 + 0.5), ${VIEWS}.0), fila = postura + (gAnimo > 0.5 ? ${POSES.length}.0 : 0.0);
            vec3 transformed = vec3(lCam.y, 0.0, -lCam.x) * position.x + vec3(0.0, position.y, 0.0);
            vFig = vec2((vista + uv.x) / ${VIEWS}.0, 1.0 - (fila + 1.0 - uv.y) / ${POSES.length * 2}.0);
          #else
            vec3 transformed = mix(position, posB, gAnimo); vMascara = mascara;
            transformed.x += sin(uTime * 5.5 + gFase) * 0.16 * gAnimo * max(0.0, posB.y - 1.5);
            transformed.xz += vec2(sin(uTime * 0.9 + gFase), sin(uTime * 0.7 + gFase * 2.0)) * 0.012 * transformed.y;
          #endif
          transformed.y += gAnimo * max(0.0, sin(uTime * (5.0 + 2.0 * azar.x) + gFase)) * 0.09;
          vPiel = paleta(fract(azar.z * 7.3), vec3(0.58, 0.34, 0.22), vec3(0.72, 0.46, 0.33), vec3(0.33, 0.17, 0.1), vec3(0.13, 0.065, 0.04));
          vPantalon = paleta(fract(azar.x * 9.1), vec3(0.045, 0.075, 0.15), vec3(0.03, 0.03, 0.035), vec3(0.32, 0.25, 0.16), vec3(0.18, 0.2, 0.22));
          #ifdef PLANO
            if (distance(instanceMatrix[3].xyz, uCentro) < uRadio) transformed = vec3(0.0);
          #endif`);
      sh.fragmentShader = `varying vec3 vPiel, vPantalon;
        #ifdef PLANO
          uniform sampler2D uFiguras; varying vec2 vFig;
        #else
          varying vec3 vMascara;
        #endif\n` + sh.fragmentShader.replace('#include <color_fragment>', `
          #ifdef PLANO
            vec4 fig = texture2D(uFiguras, vFig); if (fig.a < 0.38) discard; vec3 kk = fig.rgb / fig.a;
          #else
            vec3 kk = vMascara;
          #endif
          diffuseColor.rgb = kk.r * vColor + kk.g * vPantalon + kk.b * vPiel;`);
    };
    return m;
  }

  /** Siluetas de una zona (una llamada de dibujo); las personas quedan apuntadas para verse en 3D de cerca. */
  zone(people: Person[], rand: () => number): THREE.InstancedMesh {
    const geo = new THREE.PlaneGeometry(BOX.w, BOX.h).translate(0, BOX.h / 2 + BOX.y, 0), inst = new THREE.InstancedMesh(geo, this.flat, people.length);
    const post = new Float32Array(people.length), azar = new Float32Array(people.length * 3), q = new THREE.Quaternion(), up = V(0, 1, 0), s = V(1, 1, 1);
    people.forEach((p, k) => {
      const f: Fan = { m: new THREE.Matrix4().compose(p.pos, q.setFromAxisAngle(up, p.yaw + (rand() - 0.5) * 0.35), s.setScalar(p.sit ? 1 : 0.9 + rand() * 0.16)), x: p.pos.x, y: p.pos.y, z: p.pos.z, pose: p.sit ? (rand() < 0.55 ? 0 : 1) : 2 + Math.floor(rand() * 3), r: [rand(), rand(), rand()], col: new THREE.Color(CLOTHES[Math.floor(rand() * CLOTHES.length)]) };
      inst.setMatrixAt(k, f.m); inst.setColorAt(k, f.col); post[k] = f.pose; azar.set(f.r, k * 3);
      if (this.limit.cap) this.fans.push(f);
    });
    geo.setAttribute('postura', new THREE.InstancedBufferAttribute(post, 1)); geo.setAttribute('azar', new THREE.InstancedBufferAttribute(azar, 3));
    inst.computeBoundingSphere(); inst.userData.sinAO = true; inst.name = 'público';
    return inst;
  }

  update(time: number, eye: THREE.Vector3, cars: Iterable<{ x: number; y: number; z: number }>, party: boolean) {
    const u = this.uniforms, C = u.uCoches.value; let n = 0;
    u.uTime.value = time; u.uFiesta.value = party ? 1 : 0;
    for (const c of cars) if (n < MAX_CARS) C[n++].set(c.x, c.y, c.z);
    while (n < MAX_CARS) C[n++].set(1e6, 0, 0);
    if (!this.limit.cap || this.last.distanceToSquared(eye) < 2.25) return;
    this.last.copy(eye); u.uCentro.value.copy(eye);
    // Los de dentro del radio; si no caben, el radio se encoge hasta que quepan (siluetas y 3D usan el mismo)
    const R = this.limit.radius, bins = new Uint16Array(64), pick: { f: Fan; d: number }[] = [];
    for (const f of this.fans) {
      const dx = f.x - eye.x, dz = f.z - eye.z; if (dx > R || dx < -R || dz > R || dz < -R) continue;
      const d = Math.hypot(dx, f.y - eye.y, dz); if (d < R) { pick.push({ f, d }); bins[Math.floor((d / R) * 64)]++; }
    }
    let r = R;
    for (let k = 0, sum = 0; k < 64; k++) { sum += bins[k]; if (sum > this.limit.cap) { r = (k / 64) * R; break; } }
    u.uRadio.value = r;
    for (const m of this.near) m.count = 0;
    const feet = this.feet!; feet.count = 0;
    for (const { f, d } of pick) {
      if (d >= r) continue;
      const m = this.near[f.pose], k = m.count++, a = m.geometry.attributes.azar as THREE.InstancedBufferAttribute;
      m.setMatrixAt(k, f.m); m.setColorAt(k, f.col); a.setXYZ(k, ...f.r);
      if (f.pose > 1) feet.setMatrixAt(feet.count++, f.m);
    }
    feet.visible = feet.count > 0; feet.instanceMatrix.clearUpdateRanges(); feet.instanceMatrix.addUpdateRange(0, feet.count * 16); feet.instanceMatrix.needsUpdate = true;
    for (const m of this.near) {
      m.visible = m.count > 0;
      for (const [a, w] of [[m.instanceMatrix, 16], [m.instanceColor!, 3], [m.geometry.attributes.azar as THREE.InstancedBufferAttribute, 3]] as const) { a.clearUpdateRanges(); a.addUpdateRange(0, m.count * w); a.needsUpdate = true; }
    }
  }
}
