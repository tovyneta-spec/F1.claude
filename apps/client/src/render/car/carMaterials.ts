import * as THREE from 'three';
import type { Livery } from '@v10/shared';
import { ATLAS, BODY_Z, POD_Z, bodySection, podSection } from './carGeometry';
import { sectionPoint, type Section } from './loft';

// Reflejo anisótropo (carbono): donde las UV no varían en pantalla, la tangente es nula y three divide
// por cero o normaliza un vector cero → NaN, que el bloom extiende en rectángulos negros. Se protegen
// los dos sitios (luz directa y reflejo del entorno).
function patchChunk(name: string, from: string, to: string) {
  const chunk = THREE.ShaderChunk as unknown as Record<string, string>;
  if (!chunk[name].includes(from)) throw new Error(`El sombreador ${name} de three ha cambiado: revisar el arreglo de NaN`);
  chunk[name] = chunk[name].replace(from, to);
}
patchChunk('envmap_physical_pars_fragment', 'bentNormal = normalize( cross( bentNormal, bitangent ) );',
  'bentNormal = cross( bentNormal, bitangent ); float bnLen = length( bentNormal ); bentNormal = bnLen > 1e-6 ? bentNormal / bnLen : normal;');
patchChunk('lights_physical_pars_fragment', 'float w2 = a2 / v2;', 'float w2 = a2 / max( v2, a2 * a2 );');

const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, g: c.getContext('2d')! };
}

/** Perímetro de una sección (para corregir la escala de textos y franjas). */
function perimeter(s: Section): number {
  const p = new THREE.Vector2(), q = new THREE.Vector2();
  let L = 0;
  sectionPoint(s, 0, q);
  for (let j = 1; j <= 96; j++) { sectionPoint(s, (j / 96) * Math.PI * 2, p); L += p.distanceTo(q); q.copy(p); }
  return L;
}

// ── Texturas procedurales compartidas ──────────────────────────────────────

let carbonTex: THREE.Texture | null = null;
/** Sarga 2×2 de fibra de carbono (en metros: un dibujo cada 2,5 cm). */
export function carbonTexture(): THREE.Texture {
  if (carbonTex) return carbonTex;
  const N = 128, { c, g } = canvas(N, N);
  const cells = 8, s = N / cells;
  for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) {
    const warp = ((i + j) >> 1) % 2 === 0;
    const grad = warp ? g.createLinearGradient(i * s, 0, i * s + s, 0) : g.createLinearGradient(0, j * s, 0, j * s + s);
    grad.addColorStop(0, '#0d0d0f'); grad.addColorStop(0.5, warp ? '#2c2d31' : '#202125'); grad.addColorStop(1, '#0d0d0f');
    g.fillStyle = grad;
    g.fillRect(i * s, j * s, s, s);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(40, 40);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  carbonTex = t;
  return t;
}

let noiseTex: THREE.Texture | null = null;
/** Ruido fino: escama metálica de la pintura y microrrugosidad de la goma. */
function noiseTexture(): THREE.Texture {
  if (noiseTex) return noiseTex;
  const N = 256, { c, g } = canvas(N, N);
  const img = g.createImageData(N, N);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < N * N; i++) { const v = 150 + rnd() * 105; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  noiseTex = t;
  return t;
}

// ── Materiales compartidos por todos los coches ────────────────────────────

let shared: ReturnType<typeof makeShared> | null = null;
function makeShared() {
  const noise = noiseTexture();
  const rubberRough = noise.clone();
  rubberRough.repeat.set(60, 6);
  rubberRough.needsUpdate = true;
  return {
    carbon: new THREE.MeshPhysicalMaterial({ map: carbonTexture(), roughness: 0.3, metalness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.1, anisotropy: 0.6, anisotropyRotation: Math.PI / 4 }),
    black: new THREE.MeshStandardMaterial({ color: 0x0a0a0b, roughness: 0.55, metalness: 0.1 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x2a2b2f, roughness: 0.32, metalness: 0.9 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xd8dde4, roughness: 0.04, metalness: 1 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.86, roughnessMap: rubberRough, metalness: 0 }),
    caliper: new THREE.MeshStandardMaterial({ color: 0x3a3b40, roughness: 0.45, metalness: 0.7 }),
    drum: new THREE.MeshStandardMaterial({ color: 0x111112, roughness: 0.7 }),
    visor: new THREE.MeshPhysicalMaterial({ color: 0x0d1118, roughness: 0.08, metalness: 0.65, clearcoat: 1, iridescence: 0.6, iridescenceIOR: 1.6 }),
    compound: {
      soft: new THREE.MeshStandardMaterial({ color: 0xe3262f, roughness: 0.6 }),
      medium: new THREE.MeshStandardMaterial({ color: 0xf2c230, roughness: 0.6 }),
      hard: new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.6 }),
    },
  };
}
export function sharedMaterials() { return (shared ??= makeShared()); }

// ── Decoración ─────────────────────────────────────────────────────────────

const W = 2048, H = 1024;

/** Ayudas para pintar en el atlas por coordenadas del coche (z, ángulo de la sección). */
function region(rect: [number, number, number, number], z0: number, z1: number) {
  const [u0, v0, u1, v1] = rect;
  const X = (z: number) => (u0 + (u1 - u0) * ((z0 - z) / (z0 - z1))) * W;
  /** f: fracción del perímetro (0 abajo, 0,25 costado +x, 0,5 arriba, 0,75 costado −x). */
  const Y = (f: number) => (1 - (v0 + (v1 - v0) * f)) * H;
  return { X, Y, pxPerMeterU: ((u1 - u0) * W) / (z0 - z1), vSpan: (v1 - v0) * H };
}

function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, rot: number, sx: number, sy: number, color: string, weight = 900) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.scale(sx, sy);
  g.font = `${weight} ${size}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(s, 0, 0);
  g.restore();
}

const liveryCache = new Map<string, THREE.Texture>();
/** Pinta la decoración en el atlas: carrocería arriba, pontones abajo. */
export function liveryTexture(l: Livery): THREE.Texture {
  const key = l.team;
  const hit = liveryCache.get(key);
  if (hit) return hit;
  const { c, g } = canvas(W, H);
  const base = css(l.base), second = css(l.second), accent = css(l.accent);
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  const body = region(ATLAS.body, BODY_Z[0], BODY_Z[1]);
  const pods = [region(ATLAS.podL, POD_Z[0], POD_Z[1]), region(ATLAS.podR, POD_Z[0], POD_Z[1])];

  // Dibujo de cada equipo (en coordenadas de la carrocería)
  const bandAcross = (z0: number, z1: number, color: string) => { g.fillStyle = color; g.fillRect(body.X(z0), body.Y(1), body.X(z1) - body.X(z0), body.vSpan); };
  const lineAlong = (f: number, half: number, color: string, z0 = BODY_Z[0], z1 = BODY_Z[1]) => { g.fillStyle = color; g.fillRect(body.X(z0), body.Y(f + half), body.X(z1) - body.X(z0), body.Y(f - half) - body.Y(f + half)); };
  switch (l.pattern) {
    case 'stripe':
      lineAlong(0.5, 0.045, second); lineAlong(0.5 + 0.055, 0.006, accent); lineAlong(0.5 - 0.055, 0.006, accent);
      for (const p of pods) { g.fillStyle = second; g.fillRect(0, p.Y(0.27), W, p.Y(0.23) - p.Y(0.27)); g.fillRect(0, p.Y(0.77), W, p.Y(0.73) - p.Y(0.77)); }
      break;
    case 'gradient': {
      const gr = g.createLinearGradient(0, 0, W, 0);
      gr.addColorStop(0, base); gr.addColorStop(0.45, base); gr.addColorStop(0.85, second);
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      lineAlong(0.33, 0.008, accent); lineAlong(0.67, 0.008, accent);
      break;
    }
    case 'split':
      // Mitad de abajo en el color secundario, con un filete
      g.fillStyle = second;
      g.fillRect(0, body.Y(0.31), W, body.Y(0) - body.Y(0.31));
      g.fillRect(0, body.Y(1), W, body.Y(0.69) - body.Y(1));
      lineAlong(0.32, 0.01, accent); lineAlong(0.68, 0.01, accent);
      for (const p of pods) { g.fillStyle = second; g.fillRect(0, p.Y(0.33), W, p.Y(0) - p.Y(0.33)); g.fillRect(0, p.Y(1), W, p.Y(0.67) - p.Y(1)); g.fillStyle = accent; g.fillRect(0, p.Y(0.345), W, 6); g.fillRect(0, p.Y(0.665), W, 6); }
      break;
    case 'chevron':
      g.fillStyle = second;
      for (let k = 0; k < 4; k++) {
        const z = 2.6 - k * 0.32, x = body.X(z), w = 0.12 * body.pxPerMeterU;
        g.beginPath();
        g.moveTo(x, body.Y(0.5)); g.lineTo(x + w * 2.6, body.Y(0.3)); g.lineTo(x + w * 3.6, body.Y(0.3)); g.lineTo(x + w, body.Y(0.5));
        g.lineTo(x + w * 3.6, body.Y(0.7)); g.lineTo(x + w * 2.6, body.Y(0.7)); g.closePath(); g.fill();
      }
      bandAcross(-1.0, -2.3, second);
      for (const p of pods) { g.fillStyle = accent; g.fillRect(0, p.Y(0.42), W, 10); g.fillRect(0, p.Y(0.58), W, 10); }
      break;
    case 'bands':
      bandAcross(2.2, 1.9, second); bandAcross(1.75, 1.62, accent); bandAcross(-0.5, -1.0, second); bandAcross(-1.12, -1.2, accent);
      for (const p of pods) { g.fillStyle = second; g.fillRect(p.X(0.2), 0, p.X(-0.4) - p.X(0.2), H); }
      break;
    case 'arrow':
      lineAlong(0.5, 0.03, second);
      for (const p of pods) {
        g.fillStyle = second;
        for (const f of [0.25, 0.75]) {
          const y = p.Y(f), h = p.vSpan * 0.18;
          g.beginPath(); g.moveTo(p.X(0.7), y); g.lineTo(p.X(-0.2), y - h); g.lineTo(p.X(-1.3), y - h * 0.4); g.lineTo(p.X(-1.3), y + h * 0.4); g.lineTo(p.X(-0.2), y + h); g.closePath(); g.fill();
        }
      }
      bandAcross(-1.5, -2.3, second);
      break;
  }

  // Bajos de carbono y hueco del cockpit oscuro
  g.fillStyle = '#16171a';
  g.fillRect(0, body.Y(0.1), W, body.Y(0) - body.Y(0.1));
  g.fillRect(0, body.Y(1), W, body.Y(0.9) - body.Y(1));
  for (const p of pods) { g.fillRect(0, p.Y(0.08), W, p.Y(0) - p.Y(0.08)); g.fillRect(0, p.Y(1), W, p.Y(0.92) - p.Y(1)); }
  const cockpit = g.createLinearGradient(body.X(1.02), 0, body.X(0.12), 0);
  g.fillStyle = '#0c0c0e';
  g.fillRect(body.X(0.97), body.Y(0.578), body.X(0.16) - body.X(0.97), body.Y(0.422) - body.Y(0.578));
  void cockpit;

  // Número en el morro (se lee desde el cockpit) y en los costados de la tapa motor
  const num = String(l.number);
  const pmNose = body.vSpan / perimeter(bodySection(2.3));
  text(g, num, body.X(2.3), body.Y(0.5), 0.16 * pmNose, -Math.PI / 2, 1, body.pxPerMeterU / pmNose, l.base === l.accent ? second : accent);
  const pmCover = body.vSpan / perimeter(bodySection(-0.75));
  for (const [f, rot] of [[0.31, 0], [0.69, Math.PI]] as const) {
    const sx = body.pxPerMeterU / pmCover;
    text(g, num, body.X(-0.72), body.Y(f + (rot ? -0.01 : 0.01)), 0.2 * pmCover, rot, sx, 1, accent);
  }
  // Nombre del equipo en los costados de los pontones
  const pmPod = pods[0].vSpan / perimeter(podSection(-0.2));
  pods.forEach((p, k) => {
    const sx = p.pxPerMeterU / pmPod;
    const f = k === 0 ? 0.28 : 0.72;
    text(g, l.team.toUpperCase(), p.X(-0.25), p.Y(f), 0.075 * pmPod, k === 0 ? 0 : Math.PI, sx, 1, l.pattern === 'split' ? accent : second, 800);
  });

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  liveryCache.set(key, t);
  return t;
}

/** Materiales propios de una decoración (pintura, color secundario, casco, mono). */
export interface LiveryMaterials {
  paint: THREE.MeshPhysicalMaterial; accent: THREE.MeshPhysicalMaterial;
  helmet: THREE.MeshPhysicalMaterial; suit: THREE.MeshStandardMaterial; gloves: THREE.MeshStandardMaterial;
}
const matCache = new Map<string, LiveryMaterials>();
export function liveryMaterials(l: Livery): LiveryMaterials {
  const hit = matCache.get(l.team);
  if (hit) return hit;
  const flakes = noiseTexture().clone();
  flakes.repeat.set(24, 12);
  flakes.needsUpdate = true;
  const m: LiveryMaterials = {
    paint: new THREE.MeshPhysicalMaterial({ map: liveryTexture(l), roughness: 0.42, roughnessMap: flakes, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 }),
    accent: new THREE.MeshPhysicalMaterial({ color: l.second, roughness: 0.4, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.06 }),
    helmet: new THREE.MeshPhysicalMaterial({ map: helmetTexture(l), roughness: 0.3, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.04 }),
    suit: new THREE.MeshStandardMaterial({ color: l.suit, roughness: 0.85 }),
    gloves: new THREE.MeshStandardMaterial({ color: l.helmet[1], roughness: 0.8 }),
  };
  matCache.set(l.team, m);
  return m;
}

/** Pintura del casco (UV de la esfera: u alrededor, frente en u = 0,25). */
function helmetTexture(l: Livery): THREE.Texture {
  const { c, g } = canvas(512, 256);
  g.fillStyle = css(l.helmet[0]);
  g.fillRect(0, 0, 512, 256);
  g.fillStyle = css(l.helmet[1]);
  // Franja de delante a atrás por arriba y aro a la altura de la visera
  for (const u of [0.25, 0.75]) g.fillRect(u * 512 - 22, 0, 44, 110);
  g.fillRect(0, 150, 512, 26);
  g.fillStyle = css(l.accent);
  for (const u of [0.25, 0.75]) { g.fillRect(u * 512 - 30, 0, 6, 110); g.fillRect(u * 512 + 24, 0, 6, 110); }
  // Barbilla oscura
  g.fillStyle = '#141414';
  g.fillRect(0, 210, 512, 46);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
