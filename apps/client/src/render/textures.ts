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
