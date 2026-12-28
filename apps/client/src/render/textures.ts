import * as THREE from 'three';

/** Texturas procedurales (canvas). Sin archivos externos. */

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!] as const;
}

function noiseFill(ctx: CanvasRenderingContext2D, w: number, h: number, base: [number, number, number], amp: number, grain = 1) {
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const n = (Math.random() - 0.5) * amp + (Math.random() < 0.02 * grain ? (Math.random() - 0.5) * amp * 2 : 0);
    img.data[i * 4] = base[0] + n; img.data[i * 4 + 1] = base[1] + n; img.data[i * 4 + 2] = base[2] + n; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

function tex(c: HTMLCanvasElement, repeat = true, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function asphaltTexture() {
  const [c, ctx] = canvas(512, 512);
  noiseFill(ctx, 512, 512, [62, 62, 66], 26, 3);
  // Marcas de goma tenues en el centro de la trazada
  const g = ctx.createLinearGradient(0, 0, 512, 0);
  g.addColorStop(0.3, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(10,10,10,0.25)'); g.addColorStop(0.7, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512);
  return tex(c);
}

export function grassTexture() {
  const [c, ctx] = canvas(256, 256);
  noiseFill(ctx, 256, 256, [70, 104, 48], 30);
  // Franjas de corte de césped
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  for (let y = 0; y < 256; y += 64) ctx.fillRect(0, y, 256, 32);
  return tex(c);
}

export function gravelTexture() {
  const [c, ctx] = canvas(256, 256);
  noiseFill(ctx, 256, 256, [176, 160, 132], 60, 6);
  return tex(c);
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

/** Hormigón de muro con juntas cada 4 m (u = recorrido / 4). */
export function concreteTexture() {
  const [c, ctx] = canvas(256, 128);
  noiseFill(ctx, 256, 128, [168, 168, 160], 18, 2);
  ctx.fillStyle = 'rgba(40,40,40,0.35)';
  ctx.fillRect(0, 0, 3, 128);
  return tex(c);
}

/** Piedra con vetas de cobre (muros del sector Cantil). */
export function stoneTexture() {
  const [c, ctx] = canvas(256, 128);
  noiseFill(ctx, 256, 128, [128, 112, 96], 34, 4);
  for (let k = 0; k < 9; k++) {
    ctx.strokeStyle = `rgba(${150 + Math.random() * 40},${90 + Math.random() * 20},50,0.55)`;
    ctx.lineWidth = 1 + Math.random() * 2;
    ctx.beginPath();
    let y = Math.random() * 128;
    ctx.moveTo(0, y);
    for (let x = 0; x <= 256; x += 16) { y += (Math.random() - 0.5) * 14; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(30,25,20,0.4)';
  for (let k = 0; k < 14; k++) { const x = Math.random() * 256, y = Math.random() * 128; ctx.strokeRect(x, y, 20 + Math.random() * 40, 10 + Math.random() * 20); }
  return tex(c);
}

/** Barrera de neumáticos apilados con cinta (u = recorrido / 4, v = altura). */
export function tyreWallTexture() {
  const [c, ctx] = canvas(256, 128);
  ctx.fillStyle = '#121214';
  ctx.fillRect(0, 0, 256, 128);
  for (let row = 0; row < 3; row++) for (let k = 0; k < 7; k++) {
    const cx = 18 + k * 37 + (row % 2) * 18, cy = 26 + row * 28;
    ctx.fillStyle = '#1d1d20'; ctx.beginPath(); ctx.ellipse(cx, cy, 17, 13, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#060607'; ctx.beginPath(); ctx.ellipse(cx, cy, 8, 6, 0, 0, Math.PI * 2); ctx.fill();
  }
  // Cinta transportadora (la franja superior se tiñe con el color del sector)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 96, 256, 32);
  return tex(c);
}

/** Malla de valla (con transparencia). */
export function fenceTexture() {
  const [c, ctx] = canvas(64, 64);
  ctx.clearRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(190,195,200,0.9)';
  ctx.lineWidth = 1.5;
  for (let k = -64; k < 128; k += 8) {
    ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k + 64, 64); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(k + 64, 0); ctx.lineTo(k, 64); ctx.stroke();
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
