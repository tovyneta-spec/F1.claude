import * as THREE from 'three';
import { LIVERIES } from '@v10/shared';
import type { Track } from '@v10/track';
import { strip } from '../trackMesh';
import { groundMaterial, weathered } from '../pbr';
import { box, mergeGeometries, placeAt, placed, rng } from './common';

const CONCRETE = 0xa9aca8, GRAPHITE = 0x2b3135, WHITE = 0xe9ecec, PETROL = 0x1c5f78, STEEL = 0x8b9499;
const css = (v: number) => `#${v.toString(16).padStart(6, '0')}`;

export function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Plano (mirando a +z) con un recorte de la textura: u0, v0 (abajo), u1, v1. */
export function decal(w: number, h: number, u0: number, v0: number, u1: number, v1: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * (u1 - u0), v0 + uv.getY(k) * (v1 - v0));
  return g;
}

/** Rótulos de los diez equipos (filas) y, debajo, dos fondos de garaje y la persiana. */
function pitAtlas() {
  return canvasTex(1024, 1536, (g) => {
    const rand = rng(31);
    LIVERIES.forEach((l, k) => {
      const y = k * 64;
      g.fillStyle = css(l.base); g.fillRect(0, y, 1024, 64);
      g.fillStyle = css(l.second); g.fillRect(0, y, 90, 64); g.fillRect(934, y, 90, 64);
      g.fillStyle = css(l.accent); g.fillRect(90, y, 10, 64); g.fillRect(924, y, 10, 64);
      const c = new THREE.Color(l.base), light = c.r * 0.3 + c.g * 0.6 + c.b * 0.1 > 0.32;
      g.fillStyle = light ? '#14181b' : '#ffffff'; g.font = "800 46px 'Barlow Condensed', sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(l.team.toUpperCase(), 512, y + 35);
    });
    for (let v = 0; v < 2; v++) { // fondo del garaje: panel claro, estanterías, pantallas y herramientas
      const y0 = 640 + v * 320;
      const gr = g.createLinearGradient(0, y0, 0, y0 + 320); gr.addColorStop(0, '#f3f4f2'); gr.addColorStop(1, '#a8adac');
      g.fillStyle = gr; g.fillRect(0, y0, 1024, 320);
      g.strokeStyle = 'rgba(40,50,55,.35)'; g.lineWidth = 2; for (let x = 0; x <= 1024; x += 128) { g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y0 + 320); g.stroke(); }
      for (let q = 0; q < 4; q++) { // monitores
        const x = (v ? 90 : 330) + q * 96, y = y0 + 58; g.fillStyle = '#0c1216'; g.fillRect(x, y, 88, 52); g.fillStyle = '#123240'; g.fillRect(x + 4, y + 4, 80, 44);
        for (let j = 0; j < 4; j++) { g.strokeStyle = ['#52d6e0', '#f2bd52', '#ff7a5c', '#8fe07a'][j]; g.beginPath(); for (let i = 0; i <= 10; i++) g.lineTo(x + 6 + i * 7.6, y + 12 + j * 9 - rand() * 8); g.stroke(); }
      }
      for (const x of v ? [560, 780] : [30, 800]) for (let r = 0; r < 4; r++) { // estanterías con cajas
        g.fillStyle = '#59636a'; g.fillRect(x, y0 + 70 + r * 58, 200, 5);
        for (let q = x + 6; q < x + 180;) { const w = 14 + rand() * 30, h = 16 + rand() * 30; g.fillStyle = ['#b33a34', '#22465e', '#d9a83c', '#30363a', '#8a9296', '#c9cdca'][Math.floor(rand() * 6)]; g.fillRect(q, y0 + 70 + r * 58 - h, w, h); q += w + 4 + rand() * 10; }
      }
      for (let q = 0; q < 3; q++) { // carros de herramientas
        const x = (v ? 100 : 330) + q * 140, y = y0 + 190; g.fillStyle = ['#a8322c', '#23282c', '#a8322c'][q]; g.fillRect(x, y, 112, 112); g.fillStyle = 'rgba(255,255,255,.35)'; for (let j = 0; j < 5; j++) g.fillRect(x + 6, y + 14 + j * 20, 100, 3);
        g.fillStyle = '#15181a'; g.fillRect(x + 8, y + 112, 16, 10); g.fillRect(x + 88, y + 112, 16, 10);
      }
      const sh = g.createLinearGradient(0, y0 + 230, 0, y0 + 320); sh.addColorStop(0, 'rgba(20,24,26,0)'); sh.addColorStop(1, 'rgba(20,24,26,.6)'); g.fillStyle = sh; g.fillRect(0, y0 + 230, 1024, 90);
    }
    for (let y = 0; y < 256; y += 16) { // persiana de lamas
      const s = g.createLinearGradient(0, 1280 + y, 0, 1296 + y); s.addColorStop(0, '#eef0ef'); s.addColorStop(0.7, '#bcc3c5'); s.addColorStop(1, '#6f787c'); g.fillStyle = s; g.fillRect(0, 1280 + y, 1024, 16);
    }
    for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(70,62,50,${rand() * 0.12})`; g.fillRect(rand() * 1024, 1280 + rand() * 120, 3 + rand() * 14, 256); }
  });
}
const signUV = (team: number): [number, number, number, number] => [0, 1 - ((team + 1) * 64) / 1536, 1, 1 - (team * 64) / 1536];
const backUV = (v: number): [number, number, number, number] => [0, 1 - (640 + (v + 1) * 320) / 1536, 1, 1 - (640 + v * 320) / 1536];

/** Carril de boxes detrás del muro y edificio de garajes (solo decorado: las paradas quedan fuera del alcance). */
export function buildPits(track: Track, pits: { from: number; to: number; side: 1 | -1 }, group: THREE.Group) {
  const side = pits.side;
  const inPits = (i: number) => { const s = track.s[i]; return pits.from <= pits.to ? s >= pits.from && s <= pits.to : s >= pits.from || s <= pits.to; };
  const wall = (i: number) => (side > 0 ? track.barrierL[i] : track.barrierR[i]);
  const lane = strip(track, (i) => side * (wall(i) + 0.6), (i) => side * (wall(i) + 12), inPits, 0.02, 14, 14, undefined, false);
  const laneMesh = new THREE.Mesh(lane, groundMaterial('ASFALTO', 2.5, { color: new THREE.Color(1.2, 1.2, 1.2) }));
  laneMesh.receiveShadow = true;
  group.add(laneMesh);
  const line = strip(track, (i) => side * (wall(i) + 6.1), (i) => side * (wall(i) + 6.3), inPits, 0.03, 10, undefined, undefined, false);
  group.add(new THREE.Mesh(line, new THREE.MeshStandardMaterial({ color: WHITE, roughness: 0.6 })));

  const len = ((pits.to - pits.from) + track.length) % track.length, GW = 12, count = Math.floor(len / GW), rand = rng(77);
  const solid: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], pane: THREE.BufferGeometry[] = [], art: THREE.BufferGeometry[] = [], inside: THREE.BufferGeometry[] = [], light: THREE.BufferGeometry[] = [];
  for (let k = 0; k < count; k++) {
    const s = pits.from + (k + 0.5) * GW, i = track.indexAt(((s % track.length) + track.length) % track.length);
    const p = placeAt(track, s, side * (wall(i) + 20)), l = LIVERIES[Math.floor(k / 3) % LIVERIES.length];
    // Marco del edificio: +z hacia la pista, x a lo largo; el origen queda a 7 m de la fachada
    const yaw = p.yaw - (side * Math.PI) / 2, put = (g: THREE.BufferGeometry, c?: number) => placed(g, p.pos, yaw, c);
    const add = (c: number, w: number, h: number, d: number, x: number, y: number, z: number) => solid.push(put(box(w, h, d, x, y, z), c));
    const F = 7, W = GW + 0.03;
    // Planta baja: fondo, pilares y dintel dejan un garaje de 6 m de profundidad
    add(CONCRETE, W, 9.5, 8, 0, -1.5, -3);
    add(CONCRETE, 0.7, 9.5, 6.1, -GW / 2, -1.5, 4);
    if (k === count - 1) add(CONCRETE, 0.7, 9.5, 6.1, GW / 2, -1.5, 4);
    add(GRAPHITE, W, 2.6, 6, 0, 5.4, 4);
    add(PETROL, W, 0.12, 0.1, 0, 5.4, F + 0.03);
    add(0x6f7678, GW - 0.7, 0.05, 6.4, 0, 0.02, 4.1);
    add(l.base, GW - 0.7, 0.06, 0.12, 0, 0.03, F + 0.1);
    art.push(put(decal(8.4, 0.95, ...signUV(LIVERIES.indexOf(l))).translate(0, 6.75, F + 0.05)));
    inside.push(put(decal(GW - 0.7, 5.35, ...backUV(k % 2)).translate(0, 2.7, 1.06)));
    for (const z of [2.6, 5]) light.push(put(box(GW - 2.4, 0.06, 0.18, 0, 5.33, z), 0xffffff));
    // Persiana: cerrada en unos pocos garajes, a media altura en otros
    const r = rand(), open = r < 0.18 ? 0 : r < 0.36 ? 2.9 : 4.9;
    art.push(put(decal(GW - 0.72, 5.4 - open, 0, 0, 1, (256 / 1536) * ((5.4 - open) / 5.4)).translate(0, open + (5.4 - open) / 2, F - 0.35)));
    if (open) for (let q = 0; q < 3; q++) if (rand() < 0.75) { // pilas de ruedas y carro
      const x = -4.6 + rand() * 0.6 + q * (rand() < 0.5 ? 1 : 4), z = 2 + rand() * 2.6;
      for (let j = 0; j < 4; j++) solid.push(put(new THREE.CylinderGeometry(0.34, 0.34, 0.3, 14).translate(x, 0.24 + j * 0.33, z), 0x17181a), put(new THREE.CylinderGeometry(0.2, 0.2, 0.31, 10).translate(x, 0.24 + j * 0.33, z), l.second));
    }
    if (open) { add(l.base, 1.1, 0.95, 0.6, 3.4, 0.12, 2.2); add(0x24292c, 1.16, 0.06, 0.66, 3.4, 1.07, 2.2); }
    // Planta alta: balcón, cristalera con montantes y cubierta volada
    add(WHITE, W, 0.5, 16, 0, 8, 1.4);
    solid.push(put(box(W, 0.07, 0.07, 0, 9.6, 9.2), STEEL));
    for (let q = 0; q < 4; q++) add(STEEL, 0.05, 1.1, 0.05, -GW / 2 + 1.5 + q * 3, 8.5, 9.2);
    pane.push(put(new THREE.PlaneGeometry(W, 0.95).translate(0, 9.05, 9.2)));
    add(GRAPHITE, W, 4.7, 11.8, 0, 8.5, -0.9);
    glass.push(put(new THREE.PlaneGeometry(W, 4.1).translate(0, 10.75, 5.03)));
    for (let q = 0; q < 6; q++) add(0x3a4247, 0.09, 4.4, 0.16, -GW / 2 + q * 2, 8.6, 5.08);
    add(0x3a4247, W, 0.09, 0.14, 0, 11.6, 5.08);
    add(WHITE, W, 0.35, 19, 0, 13.1, 1.6); add(PETROL, W, 0.5, 0.12, 0, 13.02, 11.12);
    light.push(put(box(GW - 1, 0.05, 0.2, 0, 13.04, 7), 0xffe2b8));
    if (k % 3 === 1) { add(0xb9bfc0, 2.6, 1.3, 1.8, 2, 13.45, -3); add(0x4a5255, 2, 0.08, 1.4, 2, 14.75, -3); add(0xb9bfc0, 1.2, 0.8, 1.2, -3, 13.45, -4); }
    if (k % 5 === 2) add(STEEL, 0.08, 5, 0.08, -4, 13.4, -2);
    add(0x9aa09f, W, 0.3, 1.2, 0, 0, 9.1); // bordillo entre el garaje y el carril
  }
  const mesh = (l: THREE.BufferGeometry[], m: THREE.Material, cast = false) => { const o = new THREE.Mesh(mergeGeometries(l), m); o.castShadow = cast; o.receiveShadow = true; group.add(o); return o; };
  const map = pitAtlas();
  mesh(solid, weathered(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 }), 0.8), true);
  mesh(glass, new THREE.MeshStandardMaterial({ color: 0x7f9aa4, roughness: 0.07, metalness: 0.92 }));
  mesh(pane, new THREE.MeshStandardMaterial({ color: 0xbfe0e4, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false })).userData.sinAO = true;
  mesh(art, new THREE.MeshStandardMaterial({ map, roughness: 0.45, metalness: 0.15 }));
  // El fondo queda en sombra: su propia luz es la de los fluorescentes del garaje
  mesh(inside, new THREE.MeshStandardMaterial({ map, roughness: 0.7, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.32 }));
  mesh(light, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 1.65, 1.5), vertexColors: true }));
}
