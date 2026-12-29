import type { Track } from '@v10/track';

export interface MapDot { x: number; z: number; color: string; me?: boolean }

/** Minimapa: el trazado con el color de cada sector temático y todos los coches. */
export class Minimap {
  readonly canvas = document.createElement('canvas');
  private readonly base = document.createElement('canvas');
  private readonly ctx = this.canvas.getContext('2d')!;
  private k = 1;
  private ox = 0;
  private oy = 0;

  constructor(private track: Track) {
    this.canvas.className = 'map';
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(2, devicePixelRatio), r = this.canvas.getBoundingClientRect();
    if (!r.width) return;
    const W = (this.canvas.width = this.base.width = Math.round(r.width * dpr)), H = (this.canvas.height = this.base.height = Math.round(r.height * dpr));
    const t = this.track, pad = 12 * dpr;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < t.n; i++) { x0 = Math.min(x0, t.px[i]); x1 = Math.max(x1, t.px[i]); z0 = Math.min(z0, t.pz[i]); z1 = Math.max(z1, t.pz[i]); }
    // El plano se ve desde arriba con el norte arriba: la X del mundo crece hacia la izquierda
    this.k = Math.min((W - 2 * pad) / (x1 - x0), (H - 2 * pad) / (z1 - z0));
    this.ox = W / 2 + ((x0 + x1) / 2) * this.k; this.oy = H / 2 + ((z0 + z1) / 2) * this.k;
    const g = this.base.getContext('2d')!;
    const path = (a: number, b: number) => {
      g.beginPath();
      for (let i = a; i <= b; i += 4) { const [x, y] = this.at(t.px[i % t.n], t.pz[i % t.n]); if (i === a) g.moveTo(x, y); else g.lineTo(x, y); }
      const [x, y] = this.at(t.px[b % t.n], t.pz[b % t.n]); g.lineTo(x, y);
      g.stroke();
    };
    g.lineCap = g.lineJoin = 'round';
    g.strokeStyle = 'rgba(8,10,16,0.8)'; g.lineWidth = 9 * dpr; path(0, t.n);
    g.strokeStyle = '#eef1f6'; g.lineWidth = 4 * dpr; path(0, t.n);
    for (const th of t.meta.themes ?? []) {
      g.strokeStyle = th.color; g.lineWidth = 4 * dpr;
      const a = t.indexAt(th.from), b = t.indexAt(th.to);
      path(a, b > a ? b : b + t.n);
    }
    // Meta
    const m = t.pointAt(0, 9).pos, n = t.pointAt(0, -9).pos, d = Math.hypot(m.x - n.x, m.z - n.z);
    const ex = ((m.x - n.x) / d) * (7 * dpr) / this.k, ez = ((m.z - n.z) / d) * (7 * dpr) / this.k, c = t.pointAt(0).pos;
    g.strokeStyle = '#fff'; g.lineWidth = 3 * dpr; g.beginPath(); g.moveTo(...this.at(c.x + ex, c.z + ez)); g.lineTo(...this.at(c.x - ex, c.z - ez)); g.stroke();
  }

  private at(x: number, z: number): [number, number] { return [this.ox - x * this.k, this.oy - z * this.k]; }

  draw(dots: MapDot[]) {
    if (!this.base.width || this.canvas.width !== this.base.width || this.k === 1) this.resize();
    const g = this.ctx, dpr = Math.min(2, devicePixelRatio);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.base.width) g.drawImage(this.base, 0, 0);
    for (const d of dots) {
      const [x, y] = this.at(d.x, d.z);
      g.beginPath(); g.arc(x, y, (d.me ? 7 : 5.5) * dpr, 0, Math.PI * 2);
      g.fillStyle = d.color; g.fill();
      g.lineWidth = (d.me ? 2.5 : 1.5) * dpr; g.strokeStyle = d.me ? '#fff' : '#0a0d14'; g.stroke();
    }
  }
}
