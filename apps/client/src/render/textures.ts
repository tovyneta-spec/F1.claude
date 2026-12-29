import * as THREE from 'three';

/** Texturas procedurales (canvas). Sin archivos externos. */

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!] as const;
}

function tex(c: HTMLCanvasElement, repeat = true, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function curbTexture() {
  const [c, ctx] = canvas(64, 256);
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 ? '#f2f2f2' : '#d4202a';
    ctx.fillRect(0, i * 64, 64, 64);
  }
  return tex(c);
}

/** Piano ancho: bandas más largas y una franja blanca exterior. */
export function wideCurbTexture() {
  const [c, ctx] = canvas(128, 256);
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 ? '#f2f2f2' : '#d4202a';
    ctx.fillRect(0, i * 64, 128, 64);
  }
  ctx.fillStyle = '#2a7a3a';
  ctx.fillRect(96, 0, 32, 256);
  return tex(c);
}

/** Malla de valla (con transparencia). */
export function fenceTexture() {
  const [c, ctx] = canvas(256, 256);
  ctx.strokeStyle = 'rgba(150,154,158,0.85)';
  ctx.lineWidth = 2.6;
  for (let k = -256; k < 512; k += 32) {
    ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k + 256, 256); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(k + 256, 0); ctx.lineTo(k, 256); ctx.stroke();
  }
  return tex(c, true, false);
}

/** Ajedrezado (línea de meta y plaza a cuadros). */
export function checkerTexture(cells = 8, a = '#172b36', b = '#f4f6f7') {
  const [c, ctx] = canvas(256, 256);
  const s = 256 / cells;
  for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) { ctx.fillStyle = (i + j) % 2 ? a : b; ctx.fillRect(i * s, j * s, s, s); }
  return tex(c);
}

/** Texto centrado sobre fondo de color (carteles y placas). */
export function labelTexture(text: string, bg: string, fg = '#ffffff', w = 256, h = 128, border?: string) {
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  if (border) { ctx.strokeStyle = border; ctx.lineWidth = h * 0.06; ctx.strokeRect(h * 0.04, h * 0.04, w - h * 0.08, h - h * 0.08); }
  ctx.fillStyle = fg;
  ctx.font = `800 ${Math.round(h * 0.62)}px Georgia, serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h * 0.54);
  return tex(c, false);
}
