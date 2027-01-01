import * as THREE from 'three';

/**
 * Materiales con relieve generados al arrancar: cada superficie nace de un mapa de alturas,
 * del que salen el color, el relieve (normales) y la rugosidad. Todo casa en los bordes.
 */

/** Se fija una vez, antes de crear la escena: relieve (alta y media) y doble muestra (alta). */
export const detail = { relief: true, fine: true };

/** Color del suelo según el paisaje; también se fija antes de crear la escena. `sea`: nivel del mar (por encima, arena). */
export const ground = { grass: new THREE.Vector3(1, 1, 1), field: new THREE.Vector3(1, 1, 1), crops: 0, sea: -1e4, forest: 1e9 };

const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const mod = (a: number, n: number) => ((a % n) + n) % n;
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));

/** Ruido de valores fractal que se repite cada `per` celdas; resultado w×h en 0..1. */
export function fbm(w: number, h: number, per: number, octaves: number, seed: number, stretch = 1): Float32Array {
  const out = new Float32Array(w * h);
  let amp = 0.5, sum = 0;
  for (let o = 0; o < octaves; o++) {
    const nx = per << o, ny = Math.max(1, Math.round((per << o) * stretch)), r = rng(seed + o * 71), g = Float32Array.from({ length: nx * ny }, r);
    const xi = new Int32Array(w), xj = new Int32Array(w), xf = new Float32Array(w);
    for (let x = 0; x < w; x++) { const u = (x / w) * nx, i = Math.floor(u), f = u - i; xi[x] = i % nx; xj[x] = (i + 1) % nx; xf[x] = f * f * (3 - 2 * f); }
    for (let y = 0; y < h; y++) {
      const v = (y / h) * ny, j = Math.floor(v), f = v - j, fy = f * f * (3 - 2 * f), a = (j % ny) * nx, b = ((j + 1) % ny) * nx;
      for (let x = 0; x < w; x++) {
        const t = g[a + xi[x]] + (g[a + xj[x]] - g[a + xi[x]]) * xf[x], u = g[b + xi[x]] + (g[b + xj[x]] - g[b + xi[x]]) * xf[x];
        out[y * w + x] += amp * (t + (u - t) * fy);
      }
    }
    sum += amp; amp *= 0.5;
  }
  for (let k = 0; k < out.length; k++) out[k] /= sum;
  return out;
}

/** Piedras (celdas de Voronoi): altura redondeada de la más cercana y su número al azar. */
function stones(n: number, cells: number, seed: number) {
  const r = rng(seed), px = new Float32Array(cells * cells), py = px.slice(), id = px.slice(), hgt = new Float32Array(n * n), who = new Float32Array(n * n);
  for (let k = 0; k < px.length; k++) { px[k] = r(); py[k] = r(); id[k] = r(); }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x / n) * cells, v = (y / n) * cells, i = Math.floor(u), j = Math.floor(v);
    let d1 = 9, d2 = 9, w = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const c = mod(j + b, cells) * cells + mod(i + a, cells), dx = i + a + px[c] - u, dy = j + b + py[c] - v, d = dx * dx + dy * dy;
      if (d < d1) { d2 = d1; d1 = d; w = id[c]; } else if (d < d2) d2 = d;
    }
    hgt[y * n + x] = clamp((Math.sqrt(d2) - Math.sqrt(d1)) * 1.6);
    who[y * n + x] = w;
  }
  return { hgt, who };
}

export interface Pbr { map: THREE.Texture; relief: THREE.Texture }
type Px = (k: number, out: number[]) => void;

/** Convierte alturas, color (sRGB 0..255) y rugosidad en las dos texturas que usa el sombreador. */
function build(w: number, h: number, height: Float32Array, strength: number, color: Px, rough: (k: number) => number): Pbr {
  const a = new Uint8Array(w * h * 4), b = new Uint8Array(w * h * 4), c = [0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x, o = k * 4;
    color(k, c);
    a[o] = clamp(c[0], 0, 255); a[o + 1] = clamp(c[1], 0, 255); a[o + 2] = clamp(c[2], 0, 255); a[o + 3] = 255;
    const dx = (height[y * w + ((x + 1) % w)] - height[y * w + mod(x - 1, w)]) * strength, dy = (height[((y + 1) % h) * w + x] - height[mod(y - 1, h) * w + x]) * strength, l = 1 / Math.hypot(dx, dy, 1);
    b[o] = (-dx * l * 0.5 + 0.5) * 255; b[o + 1] = (-dy * l * 0.5 + 0.5) * 255; b[o + 2] = clamp(rough(k)) * 255; b[o + 3] = 255;
  }
  const mk = (d: Uint8Array<ArrayBuffer>, srgb: boolean) => {
    const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = detail.fine ? 8 : 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: mk(a, true), relief: mk(b, false) };
}

const memo = <T>(f: () => T) => { let v: T | undefined; return () => (v ??= f()); };

/** Asfalto: árido de 1-2 cm hundido en betún, con piedras claras sueltas. 2,5 m por lado. */
export const asphaltPbr = memo(() => {
  const n = 512, big = stones(n, 110, 3), small = stones(n, 230, 9), m = fbm(n, n, 4, 6, 21), H = new Float32Array(n * n);
  for (let k = 0; k < H.length; k++) { const top = big.who[k] > 0.35 ? Math.pow(big.hgt[k], 0.6) * (0.55 + 0.45 * big.who[k]) : 0.1; H[k] = Math.max(top, small.hgt[k] * 0.45) + m[k] * 0.3; }
  return build(n, n, H, 1.05, (k, c) => {
    const w = big.who[k], g = 66 + H[k] * 26 + (m[k] - 0.5) * 10 + (w > 0.955 ? 46 * big.hgt[k] : 0) + (small.who[k] - 0.5) * 14;
    c[0] = g + (w > 0.7 ? 3 : 0); c[1] = g; c[2] = g - 1 + (w < 0.2 ? 3 : 0);
  }, (k) => 0.95 - H[k] * 0.16);
});

/** Grava de escapatoria: cantos de 2-3 cm. 1,8 m por lado. */
export const gravelPbr = memo(() => {
  const n = 512, big = stones(n, 46, 5), small = stones(n, 120, 8), m = fbm(n, n, 3, 5, 4), H = new Float32Array(n * n);
  for (let k = 0; k < H.length; k++) H[k] = Math.max(Math.pow(big.hgt[k], 0.55) * (0.4 + big.who[k] * 0.6), small.hgt[k] * 0.4);
  return build(n, n, H, 3.2, (k, c) => {
    const w = big.who[k], g = (0.42 + H[k] * 0.6) * (0.82 + w * 0.3) * (0.85 + m[k] * 0.3), warm = (w * 7.3) % 1;
    c[0] = 188 * g; c[1] = (170 + warm * 10) * g; c[2] = (138 + warm * 34) * g;
  }, () => 0.95);
});

/** Césped visto desde arriba: miles de briznas pintadas una a una. 3 m por lado. */
export const grassPbr = memo(() => {
  const n = 512, r = rng(17), c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d', { willReadFrequently: true })!, m = fbm(n, n, 4, 5, 33);
  g.fillStyle = '#2b3317'; g.fillRect(0, 0, n, n); g.lineCap = 'round';
  for (let k = 0; k < 17000; k++) {
    const depth = k / 17000, x = r() * n, y = r() * n, a = r() * 6.283, l = 9 + r() * 15, bend = (r() - 0.5) * 9, t = m[(y | 0) * n + (x | 0)], dry = r() < 0.05 + (t - 0.4) * 0.5;
    const L = 15 + depth * 21 + r() * 9, hue = dry ? 46 + r() * 12 : 74 + r() * 24, sat = dry ? 32 : 36 + r() * 16;
    g.strokeStyle = `hsl(${hue},${sat}%,${L}%)`; g.lineWidth = 1 + r() * 1.5;
    const x1 = x + Math.cos(a) * l, y1 = y + Math.sin(a) * l, cx = (x + x1) / 2 - Math.sin(a) * bend, cy = (y + y1) / 2 + Math.cos(a) * bend;
    for (const ox of x < 26 ? [0, n] : x > n - 26 ? [0, -n] : [0]) for (const oy of y < 26 ? [0, n] : y > n - 26 ? [0, -n] : [0]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.quadraticCurveTo(cx + ox, cy + oy, x1 + ox, y1 + oy); g.stroke(); }
  }
  const d = g.getImageData(0, 0, n, n).data, H = new Float32Array(n * n);
  for (let k = 0; k < H.length; k++) H[k] = (d[k * 4] + d[k * 4 + 1] * 2) / 500;
  return build(n, n, H, 2.4, (k, o) => { o[0] = d[k * 4]; o[1] = d[k * 4 + 1]; o[2] = d[k * 4 + 2]; }, () => 0.92);
});

/** Hormigón con manchas de agua, poros y una junta cada 4 m (u = recorrido / 4). */
export const concretePbr = memo(() => {
  const w = 512, h = 256, m = fbm(w, h, 4, 7, 51, 0.5), f = fbm(w, h, 64, 2, 52, 0.5), run = fbm(w, h, 48, 3, 53, 0.04), H = new Float32Array(w * h), r = rng(5);
  for (let k = 0; k < H.length; k++) { const x = k % w; H[k] = 0.6 + m[k] * 0.3 + f[k] * 0.12 - (x < 5 ? 0.6 : 0); }
  for (let q = 0; q < 260; q++) { const x = r() * w | 0, y = r() * h | 0, s = r() * 2.4; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (i * i + j * j <= s * s) H[mod(y + j, h) * w + mod(x + i, w)] -= 0.25; }
  return build(w, h, H, 2.2, (k, c) => { const x = k % w, g = 118 + m[k] * 86 + (f[k] - 0.5) * 22 - Math.max(0, run[k] - 0.5) * 150 - (x < 5 ? 70 : 0); c[0] = g; c[1] = g * 0.985; c[2] = g * 0.945; }, (k) => 0.95 - m[k] * 0.15);
});

/** Roca en estratos con vetas de cobre (muros del sector Cantil). */
export const rockPbr = memo(() => {
  const w = 512, h = 256, warp = fbm(w, h, 3, 5, 61, 0.6), fine = fbm(w, h, 16, 5, 62, 0.6), vein = fbm(w, h, 4, 5, 63, 0.6), H = new Float32Array(w * h), lay = new Float32Array(w * h);
  const tint = Float32Array.from({ length: 9 }, rng(64));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x, v = (y / h) * 9 + (warp[k] - 0.5) * 5, f = v - Math.floor(v);
    lay[k] = tint[mod(Math.floor(v), 9)];
    H[k] = lay[k] * 0.55 + Math.pow(Math.sin(Math.PI * f), 0.35) * 0.4 + fine[k] * 0.75 - Math.pow(1 - Math.abs(vein[k] * 2 - 1), 24) * 0.5;
  }
  return build(w, h, H, 3.4, (k, c) => {
    const g = 0.3 + H[k] * 0.52, cu = Math.pow(1 - Math.abs(warp[k] * 2 - 1), 14) * 0.65;
    c[0] = (168 + lay[k] * 26) * g * (1 - cu) + 176 * g * cu; c[1] = (150 + lay[k] * 14) * g * (1 - cu) + 104 * g * cu; c[2] = 128 * g * (1 - cu) + 62 * g * cu;
  }, () => 0.93);
});

/** Pilas de neumáticos de verdad: columnas de 57 cm con siete ruedas y polvo; arriba, la cinta que se tiñe. 4 m por lado. */
export const tyrePbr = memo(() => {
  const w = 1024, h = 256, m = fbm(w, h, 8, 6, 91, 0.3), f = fbm(w, h, 90, 2, 92, 0.3), H = new Float32Array(w * h), band = 0.8;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x, v = y / h; if (v > band) { H[k] = 1.1 + f[k] * 0.04; continue; }
    const c = (x / w) * 7, row = (v / band) * 6, cu = (c % 1) * 2 - 1 + (((Math.floor(c) * 7 + Math.floor(row) * 5) % 5) - 2) * 0.025, rv = (row % 1) * 2 - 1;
    const round = Math.sqrt(Math.max(0, 1 - cu * cu)), tread = Math.abs(rv) < 0.62 ? 0.06 * Math.sign(Math.sin(c * 150 + (rv > 0 ? 1.6 : 0))) : 0;
    H[k] = round * 0.9 * (0.55 + 0.45 * Math.pow(Math.max(0, 1 - rv * rv), 0.4)) + tread * round;
  }
  return build(w, h, H, 5, (k, c) => {
    if (k / w / h > band) { const g = 205 + m[k] * 50; c[0] = c[1] = c[2] = g; return; }
    const g = (22 + 30 * H[k]) * (0.75 + m[k] * 0.5), d = Math.max(0, m[k] - 0.5) * 90 * H[k]; c[0] = g + d; c[1] = g + d * 0.88; c[2] = g + d * 0.7;
  }, (k) => 0.88 - f[k] * 0.12);
});

/** Pintura gastada (líneas y pianos): suciedad, goma y áridos que asoman. */
export function worn(m: THREE.MeshStandardMaterial, amount = 1): THREE.MeshStandardMaterial {
  m.defines = { ...m.defines, GASTE: amount.toFixed(2) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.gMapa = { value: asphaltPbr().map }; sh.uniforms.gRuido = { value: macroNoise() };
    sh.vertexShader = 'varying vec3 vMundo;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vMundo = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'uniform sampler2D gMapa, gRuido; varying vec3 vMundo;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec3 gr = texture2D(gRuido, vMundo.xz / 9.0).rgb; float ar = texture2D(gMapa, vMundo.xz / 1.9).r;
      float sucio = GASTE * smoothstep(0.38, 0.75, gr.r * 0.65 + gr.g * 0.35);
      diffuseColor.rgb *= (1.0 - 0.34 * sucio) * (0.72 + 0.28 * smoothstep(0.015, 0.09, ar));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.048, 0.045), GASTE * 0.4 * smoothstep(0.6, 0.7, gr.b));`);
  };
  return m;
}

/** Ruido de baja frecuencia que rompe la repetición: manchas, tonos y mezcla de muestras. */
const macroNoise = memo(() => {
  const n = 256, a = fbm(n, n, 4, 6, 81), b = fbm(n, n, 8, 5, 82), c = fbm(n, n, 3, 7, 83), d = new Uint8Array(n * n * 4);
  for (let k = 0; k < n * n; k++) { d[k * 4] = a[k] * 255; d[k * 4 + 1] = b[k] * 255; d[k * 4 + 2] = c[k] * 255; d[k * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
});

type Ground = 'ASFALTO' | 'HIERBA' | 'GRAVA';

/**
 * Suelo proyectado en coordenadas del mundo: dos muestras giradas que se mezclan para que no se vea
 * la repetición, relieve y variación de tono a gran escala. Las UV son (d, s) / 14 en la pista.
 */
export function groundMaterial(kind: Ground, size: number, extra: THREE.MeshStandardMaterialParameters = {}, track = false): THREE.MeshStandardMaterial {
  const p = kind === 'ASFALTO' ? asphaltPbr() : kind === 'HIERBA' ? grassPbr() : gravelPbr();
  const m = new THREE.MeshStandardMaterial({ roughness: 1, ...extra });
  m.defines = { ...m.defines, [kind]: '', TAM: size.toFixed(2) };
  if (detail.relief) m.defines.RELIEVE = '';
  if (detail.fine) m.defines.FINO = '';
  if (track) { m.defines.USE_UV = ''; m.defines.PISTA = ''; }
  m.userData.pbr = p;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.gMapa = { value: p.map }; sh.uniforms.gRelieve = { value: p.relief }; sh.uniforms.gRuido = { value: macroNoise() };
    sh.uniforms.gTinte = { value: track ? ground.grass : ground.field }; sh.uniforms.gCampos = { value: ground.crops }; sh.uniforms.gMar = { value: ground.sea }; sh.uniforms.gBosque = { value: ground.forest };
    sh.vertexShader = 'varying vec3 vMundo;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vMundo = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = `uniform sampler2D gMapa, gRelieve, gRuido; uniform vec3 gTinte; uniform float gCampos, gMar, gBosque; varying vec3 vMundo;
      const mat2 GIRO = mat2(0.7986, 0.6018, -0.6018, 0.7986);
      float gMezcla, gBrillo; vec3 gRel;\n` + sh.fragmentShader
      .replace('#include <map_fragment>', `
        vec2 gA = vMundo.xz / TAM, gB = GIRO * gA * 0.83 + 0.37;
        vec3 n1 = texture2D(gRuido, vMundo.xz / 37.0).rgb, n2 = texture2D(gRuido, vMundo.zx / 310.0).rgb;
        gMezcla = smoothstep(0.42, 0.58, n1.g); gBrillo = 0.0;
        // Sin FINO, una sola muestra: el ruido de gran escala basta para disimular la repetición
        #ifdef FINO
          vec3 base = mix(texture2D(gMapa, gA).rgb, texture2D(gMapa, gB).rgb, gMezcla);
        #else
          vec3 base = texture2D(gMapa, gA).rgb;
        #endif
        #ifdef HIERBA
          float seco = smoothstep(0.42, 0.72, n2.r * 0.6 + n1.b * 0.4);
          base *= mix(vec3(0.86, 0.76, 0.84), vec3(1.26, 0.96, 0.94), seco) * (0.78 + 0.5 * n1.r);
          #ifdef PISTA
            base *= 1.0 + 0.09 * smoothstep(-0.12, 0.12, sin(vUv.y * 8.0 * 0.5236));
          #else
            base *= mix(vec3(1.0), vec3(1.12, 0.98, 0.8), smoothstep(0.45, 0.65, n2.b));
            if (gCampos > 0.0) {
              // Parcelas: trigo, rastrojo, barbecho y algo de verde, con sus lindes y surcos
              vec2 cp = GIRO * vMundo.xz / vec2(170.0, 105.0) + (n2.rg - 0.5) * 0.3, id = floor(cp), fp = fract(cp);
              float h = fract(sin(dot(id, vec2(127.1, 311.7))) * 43758.5453);
              vec3 cultivo = h < 0.42 ? vec3(1.35, 1.25, 1.1) : h < 0.6 ? vec3(0.8, 0.66, 0.95) : h < 0.74 ? vec3(0.52, 0.8, 0.6) : vec3(1.1, 1.06, 1.2);
              float linde = smoothstep(0.0, 0.025, min(min(fp.x, 1.0 - fp.x) * 1.6, min(fp.y, 1.0 - fp.y)));
              float surco = 1.0 + 0.1 * sin(dot(GIRO * vMundo.xz, h < 0.5 ? vec2(2.1, 0.0) : vec2(0.0, 2.1))) * (1.0 - smoothstep(40.0, 130.0, length(vViewPosition)));
              base *= mix(vec3(0.62, 0.72, 0.7), cultivo * surco, linde);
            }
          #endif
          base *= gTinte;
          #ifndef PISTA
            base *= mix(vec3(1.0), vec3(0.42, 0.56, 0.5) * (0.65 + 0.7 * n1.r), smoothstep(gBosque, gBosque + 45.0, vMundo.y + (n2.b - 0.5) * 70.0));
            base = mix(base, vec3(0.56, 0.46, 0.31) * (0.8 + 0.45 * n1.r), smoothstep(gMar + 6.0, gMar + 2.5, vMundo.y + (n1.g - 0.5) * 3.0));
          #endif
        #endif
        #ifdef GRAVA
          base *= 0.8 + 0.42 * n1.r;
        #endif
        #ifdef ASFALTO
          base *= vec3(0.985, 1.0, 0.99) * (0.965 + 0.07 * n1.r) * (0.95 + 0.1 * n2.g);
          #ifdef PISTA
            float gd = vUv.x * 14.0, gs = vUv.y * 14.0;
            // Paños de extendido con tonos distintos, junta longitudinal y grietas selladas
            float pano = floor(gs / 71.0) + 3.0 * step(0.0, gd - 0.35);
            base *= 0.93 + 0.14 * fract(sin(pano * 12.9898) * 43758.5453);
            float junta = 1.0 - smoothstep(0.012, 0.035, abs(gd - 0.35 + (n1.b - 0.5) * 0.12));
            float grieta = (1.0 - smoothstep(0.0, 0.006, abs(n1.b - 0.5))) * smoothstep(0.56, 0.66, n2.r);
            float sello = max(junta * 0.55, grieta * 0.75) * (1.0 - smoothstep(30.0, 90.0, length(vViewPosition)));
            base *= 1.0 - 0.6 * sello; gBrillo = sello * 0.1;
          #endif
        #endif
        diffuseColor.rgb *= base;`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness;
        #ifdef RELIEVE
          gRel = texture2D(gRelieve, gA).rgb;
          #ifdef FINO
            vec3 relB = texture2D(gRelieve, gB).rgb;
            gRel = mix(gRel, vec3((relB.xy * 2.0 - 1.0) * GIRO * 0.5 + 0.5, relB.z), gMezcla);
          #endif
          roughnessFactor *= gRel.z;
        #endif
        roughnessFactor = clamp(roughnessFactor - gBrillo, 0.05, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#ifdef RELIEVE
          vec2 dn = gRel.xy * 2.0 - 1.0;
          normal = normalize(normal + (viewMatrix * vec4(dn.x, 0.0, dn.y, 0.0)).xyz);
        #endif`);
  };
  return m;
}

/** Material normal con las UV de la malla (muros): color, relieve y rugosidad de un `Pbr`. */
export function wallMaterial(p: Pbr, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: p.map, roughness: 0.92, ...extra });
  if (detail.relief) { m.normalMap = normalFrom(p); m.normalScale.set(0.9, 0.9); }
  return m;
}
const normals = new WeakMap<Pbr, THREE.Texture>();
/** Mapa de normales estándar (con z) a partir del relieve empaquetado. */
export function normalFrom(p: Pbr): THREE.Texture {
  const hit = normals.get(p); if (hit) return hit;
  const src = p.relief as THREE.DataTexture, d = Uint8Array.from(src.image.data as unknown as ArrayLike<number>);
  for (let k = 0; k < d.length; k += 4) { const x = d[k] / 127.5 - 1, y = d[k + 1] / 127.5 - 1; d[k + 2] = (Math.sqrt(Math.max(0, 1 - x * x - y * y)) * 0.5 + 0.5) * 255; }
  const t = src.clone(); t.image = { data: d, width: src.image.width, height: src.image.height } as unknown as typeof t.image; t.source = new THREE.Source(t.image); t.needsUpdate = true;
  normals.set(p, t);
  return t;
}

/**
 * Obra a la intemperie: chorretones que bajan por las paredes, polvo en lo horizontal y brillo desigual.
 * Va en coordenadas del mundo, así que sirve para mallas fundidas con color por vértice.
 */
export function weathered(m: THREE.MeshStandardMaterial, amount = 1): THREE.MeshStandardMaterial {
  if (!detail.relief) return m;
  m.defines = { ...m.defines, SUCIEDAD: amount.toFixed(2) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.gRuido = { value: macroNoise() };
    sh.vertexShader = 'varying vec3 vObra;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vObra = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'uniform sampler2D gRuido; varying vec3 vObra; float gObra;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 oN = normalize(cross(dFdx(vObra), dFdy(vObra)) + 1e-9);
        float oU = abs(oN.x) > abs(oN.z) ? vObra.z : vObra.x, oV = 1.0 - smoothstep(0.5, 0.8, abs(oN.y));
        float chorro = texture2D(gRuido, vec2(oU / 5.0, vObra.y / 46.0)).r, mancha = texture2D(gRuido, mix(vObra.xz, vec2(oU, vObra.y), oV) / 11.0).g;
        gObra = SUCIEDAD * (oV * 0.75 * smoothstep(0.42, 0.75, chorro) + 0.6 * smoothstep(0.4, 0.8, mancha));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.58, 0.54, 0.48), clamp(gObra, 0.0, 1.0));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = min(1.0, roughnessFactor + 0.35 * gObra);');
  };
  return m;
}
