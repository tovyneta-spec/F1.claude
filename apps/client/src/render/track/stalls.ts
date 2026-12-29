import * as THREE from 'three';
import { box, mergeGeometries, placed } from './common';
import { canvasTex, decal } from './pits';
import { lum, type Batch } from './vault';

const STEEL = 0xb4babb, DARK = 0x1d2225, WOOD = 0x9a6b42, PALE = 0xe8e6de;
const NAMES = ['HELADOS', 'BOCATAS', 'CAFÉ Y TÉ', 'TACOS', 'ZUMOS', 'GOFRES', 'PAELLA', 'RECUERDOS'];

/** Rótulos (8), estantería con género y pizarra con precios. */
function atlas() {
  return canvasTex(1024, 1024, (g) => {
    const ink = ['#7b2d43', '#5a3312', '#2c1c12', '#7c1f1c', '#1f4d2b', '#5c3a10', '#6d3a08', '#17384a'], paper = ['#ffe9ee', '#f6d98a', '#ecd9bd', '#f7c65a', '#d6eeb4', '#ffe3b0', '#ffd873', '#cfe8ee'];
    NAMES.forEach((n, k) => {
      const x = (k % 2) * 512, y = Math.floor(k / 2) * 128;
      g.fillStyle = paper[k]; g.fillRect(x, y, 512, 128); g.strokeStyle = ink[k]; g.lineWidth = 7; g.strokeRect(x + 11, y + 11, 490, 106);
      g.fillStyle = ink[k]; g.font = "800 78px 'Barlow Condensed', sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, x + 256, y + 69);
    });
    let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const bg = g.createLinearGradient(0, 512, 0, 1024); bg.addColorStop(0, '#6d5a42'); bg.addColorStop(1, '#33291f'); g.fillStyle = bg; g.fillRect(0, 512, 640, 512);
    for (let j = 0; j < 4; j++) { // baldas con botes, botellas y cajas
      const y = 512 + 118 + j * 122; g.fillStyle = '#c69b6b'; g.fillRect(0, y, 640, 12); g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(0, y + 12, 640, 10);
      for (let x = 8; x < 620;) { const w = 18 + r() * 34, h = 40 + r() * 56; g.fillStyle = ['#d8483c', '#f2bd52', '#4fa36a', '#e9e4d6', '#3f8fb0', '#8a4f2a', '#e58a3a'][Math.floor(r() * 7)]; g.fillRect(x, y - h, w, h); g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(x + 3, y - h + 3, 4, h - 6); g.fillStyle = 'rgba(255,255,255,.75)'; if (h > 60) g.fillRect(x, y - h * 0.62, w, h * 0.26); x += w + 5 + r() * 9; }
    }
    g.fillStyle = '#5b3d24'; g.fillRect(640, 512, 384, 512); g.fillStyle = '#20262a'; g.fillRect(658, 530, 348, 476);
    g.fillStyle = '#f1ede0'; g.font = "700 60px 'Barlow Condensed', sans-serif"; g.textAlign = 'center'; g.fillText('CARTA', 832, 585);
    g.font = "600 34px 'Barlow Condensed', sans-serif";
    ['Bocadillo|6', 'Patatas|4', 'Refresco|3', 'Helado|4', 'Café|2', 'Agua|2', 'Fruta|3'].forEach((t, k) => { const [a, b] = t.split('|'); g.textAlign = 'left'; g.fillStyle = '#e9e4d3'; g.fillText(a, 684, 650 + k * 50); g.textAlign = 'right'; g.fillStyle = '#f2bd52'; g.fillText(`${b} €`, 980, 650 + k * 50); });
  });
}
const NAME_UV = (k: number): [number, number, number, number] => { const c = k % 2, r = Math.floor((k % 8) / 2); return [c / 2, 1 - (r + 1) / 8, (c + 1) / 2, 1 - r / 8]; };
const SHELF: [number, number, number, number] = [0, 0, 0.625, 0.5], MENU: [number, number, number, number] = [0.625, 0, 1, 0.5];

/** Camiones de comida y puestos: el mostrador mira a +z. Los rótulos de todos van en una sola malla. */
export class Stalls {
  private readonly art: THREE.BufferGeometry[] = [];
  private n = 0;
  constructor(private readonly batch: Batch) {}

  /** Toldo a rayas con caída y faldón ondulado; nace en (y, z) y sale hacia +z. */
  private awning(z: string, p: THREE.Vector3, yaw: number, col: number, w: number, y: number, z0: number, out: number, drop: number, x0 = 0) {
    const N = Math.round(w / 0.4), sw = w / N, a = Math.atan2(drop, out), len = Math.hypot(out, drop);
    for (let q = 0; q < N; q++) {
      const x = x0 - w / 2 + (q + 0.5) * sw, c = q % 2 ? 0xf3f1ea : col;
      const cloth = new THREE.PlaneGeometry(sw, len, 1, 4).rotateX(-Math.PI / 2), v = cloth.attributes.position;
      for (let k = 0; k < v.count; k++) { const f = v.getZ(k) / len; v.setY(k, -0.09 * (1 - 4 * f * f)); }
      cloth.computeVertexNormals();
      const hem = new THREE.Shape(); hem.moveTo(-sw / 2, 0); hem.lineTo(-sw / 2, -0.16); hem.absarc(0, -0.16, sw / 2, Math.PI, 0, false); hem.lineTo(sw / 2, 0);
      this.batch.add(z, placed(cloth.rotateX(a).translate(x, y - drop / 2, z0 + out / 2), p, yaw, c), placed(new THREE.ShapeGeometry(hem, 5).translate(x, y - drop, z0 + out), p, yaw, c));
    }
    this.batch.add(z, placed(box(w, 0.05, 0.05, x0, y - drop - 0.03, z0 + out - 0.02), p, yaw, STEEL));
  }

  truck(z: string, p: THREE.Vector3, yaw: number, col: number) {
    const add = (g: THREE.BufferGeometry, c: number) => this.batch.add(z, placed(g, p, yaw, c)), kind = this.n++;
    // Caja y cabina en una sola pieza de cantos redondeados
    const side = new THREE.Shape([[-3.05, 0.55], [4.5, 0.55], [4.62, 1.35], [4.05, 1.55], [3.5, 2.5], [3.15, 3.15], [-3.05, 3.15]].map(([x, y]) => new THREE.Vector2(x, y)));
    add(new THREE.ExtrudeGeometry(side, { depth: 2.2, bevelEnabled: true, bevelSize: 0.1, bevelThickness: 0.1, bevelSegments: 3 }).translate(0, 0, -1.1), col);
    add(box(7.5, 0.62, 2.43, 0.75, 0.42, 0), PALE); add(box(7.2, 0.24, 2.1, 0.7, 0.24, 0), DARK);
    for (const x of [-2, 3.3]) for (const s of [1, -1]) { // ruedas con llanta y paso de rueda
      const w = (r: number, h: number, c: number, o: number) => add(new THREE.CylinderGeometry(r, r, h, 20).rotateX(Math.PI / 2).translate(x, 0.42, s * (1.06 + o)), c);
      w(0.52, 0.32, DARK, 0.02); w(0.42, 0.3, 0x111315, 0.06); w(0.24, 0.31, STEEL, 0.07); w(0.07, 0.33, DARK, 0.08);
    }
    // Cabina: parabrisas inclinado, ventanillas, faros y parachoques
    add(new THREE.PlaneGeometry(2, 1.05).rotateY(Math.PI / 2).rotateZ(0.525).translate(3.92, 2.05, 0), 0x18262d);
    for (const s of [1, -1]) { add(box(0.85, 0.72, 0.03, 3.1, 1.75, s * 1.21), 0x18262d); add(box(0.05, 0.16, 0.34, 4.72, 1.0, s * 0.8), 0xfff3d6); add(box(0.08, 0.3, 0.2, 3.8, 1.75, s * 1.42), DARK); }
    add(box(0.16, 0.24, 2.4, 4.72, 0.5, 0), DARK);
    // Ventana de venta: hueco con género, marco, mostrador y trampilla abierta
    this.art.push(placed(decal(3.7, 1.25, ...SHELF).translate(-0.9, 2.12, 1.215), p, yaw), placed(decal(0.72, 0.95, ...MENU).translate(1.5, 2.1, 1.23), p, yaw), placed(decal(3, 0.7, ...NAME_UV(kind)).translate(-0.9, 3.72, 0.95), p, yaw), placed(decal(3.6, 0.85, ...NAME_UV(kind)).rotateY(Math.PI).translate(-0.6, 2.1, -1.215), p, yaw));
    add(box(3.1, 0.78, 0.08, -0.9, 3.33, 0.9), DARK);
    for (const [w, h, x, y] of [[3.9, 0.08, -0.9, 1.44], [3.9, 0.08, -0.9, 2.74], [0.08, 1.38, -2.81, 1.44], [0.08, 1.38, 1.01, 1.44]]) add(box(w, h, 0.12, x, y, 1.24), STEEL);
    add(box(3.9, 0.06, 0.55, -0.9, 1.38, 1.5), STEEL);
    this.awning(z, p, yaw, col, 4, 2.95, 1.2, 1.5, 0.35, -0.9);
    this.batch.glow(z, placed(box(3.5, 0.05, 0.06, -0.9, 2.66, 1.24), p, yaw, lum(0xffd9a0, 1.7)));
    add(box(1.1, 0.35, 0.9, -1.8, 3.24, -0.3), STEEL); add(new THREE.CylinderGeometry(0.14, 0.14, 0.6, 12).translate(0.9, 3.5, -0.4), STEEL);
  }

  stall(z: string, p: THREE.Vector3, yaw: number, col: number) {
    const add = (g: THREE.BufferGeometry, c: number) => this.batch.add(z, placed(g, p, yaw, c)), kind = this.n++;
    for (const x of [-1.95, 1.95]) for (const [dz, h] of [[-1, 3], [1.15, 2.6]]) add(box(0.09, h, 0.09, x, 0, dz), WOOD);
    // Mostrador de tablas con encimera, trasera con baldas y lateral de lona
    for (let q = 0; q < 8; q++) add(box(0.47, 0.92, 0.06, -1.74 + q * 0.497, 0.06, 1.1), q % 2 ? WOOD : 0x8a5e38);
    add(box(4.15, 0.07, 0.75, 0, 0.98, 0.9), 0xc79a6a); add(box(4, 2.5, 0.06, 0, 0.2, -1.03), col);
    for (const s of [1, -1]) add(box(0.04, 1.5, 1, s * 1.95, 1, -0.5), 0xf3f1ea);
    this.art.push(placed(decal(3.8, 1.75, ...SHELF).translate(0, 1.7, -0.98), p, yaw), placed(decal(2.6, 0.55, ...NAME_UV(kind)).translate(0, 3.27, 0.32), p, yaw), placed(decal(2.8, 0.6, ...NAME_UV(kind)).rotateY(Math.PI).translate(0, 1.8, -1.07), p, yaw), placed(decal(0.6, 0.8, ...MENU).translate(1.5, 0.5, 1.15), p, yaw));
    add(box(2.7, 0.62, 0.06, 0, 2.96, 0.28), DARK);
    // Género sobre el mostrador
    for (let q = 0; q < 6; q++) { const x = -1.6 + q * 0.55; if (q % 3 === 2) add(new THREE.CylinderGeometry(0.11, 0.09, 0.26, 10).translate(x, 1.18, 0.95), 0xdfe6e4); else { add(box(0.42, 0.12, 0.36, x, 1.05, 0.95), WOOD); for (let j = 0; j < 4; j++) add(new THREE.IcosahedronGeometry(0.075, 1).translate(x - 0.1 + (j % 2) * 0.2, 1.2, 0.87 + Math.floor(j / 2) * 0.16), [0xd8483c, 0xe58a3a, 0xf2bd52, 0x7fa648][(q + kind) % 4]); } }
    this.awning(z, p, yaw, col, 4.4, 2.98, -1.05, 3, 0.62);
    this.batch.glow(z, placed(box(3.4, 0.04, 0.05, 0, 2.62, -0.4), p, yaw, lum(0xffd9a0, 1.5)));
  }

  /** Mesa redonda con sombrilla de gajos y dos taburetes. */
  parasol(z: string, p: THREE.Vector3, col: number) {
    const add = (g: THREE.BufferGeometry, c: number) => this.batch.add(z, placed(g, p, 0, c));
    add(new THREE.CylinderGeometry(0.03, 0.03, 2.6, 8).translate(0, 1.3, 0), STEEL); add(new THREE.CylinderGeometry(0.26, 0.3, 0.08, 14).translate(0, 0.04, 0), 0x6c7274); add(new THREE.CylinderGeometry(0.55, 0.55, 0.04, 20).translate(0, 0.76, 0), 0xc79a6a);
    for (let q = 0; q < 8; q++) add(new THREE.ConeGeometry(1.5, 0.55, 1, 2, true, (q * Math.PI) / 4, Math.PI / 4).translate(0, 2.42, 0), q % 2 ? 0xf3f1ea : col);
    for (const a of [0.6, 3.6]) { const x = Math.cos(a) * 0.95, zz = Math.sin(a) * 0.95; add(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 14).translate(x, 0.46, zz), 0xc79a6a); add(new THREE.CylinderGeometry(0.03, 0.12, 0.45, 8).translate(x, 0.22, zz), DARK); }
  }

  build(group: THREE.Group) {
    if (!this.art.length) return;
    const m = new THREE.Mesh(mergeGeometries(this.art), new THREE.MeshStandardMaterial({ map: atlas(), roughness: 0.7 }));
    m.receiveShadow = true; m.userData.sinAO = true; m.name = 'rótulos de puestos';
    group.add(m);
  }
}
