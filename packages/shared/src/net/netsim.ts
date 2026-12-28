/**
 * Simulador de red: retardo, variación y un porcentaje de paquetes retrasados.
 * WebSocket va sobre TCP: no se pierden mensajes y llegan en orden, así que un
 * paquete retrasado retrasa también a los que vienen detrás (como en la red real).
 */
export interface NetSimConfig {
  latencyMs: number;
  jitterMs: number;
  /** Porcentaje de paquetes que sufren un retraso extra (0-100). */
  delayedPct: number;
  delayedExtraMs: number;
}

export function parseNetSim(spec: string | undefined | null): NetSimConfig | null {
  if (!spec) return null;
  const [lat, jit, pct, extra] = spec.split(',').map(Number);
  if (!Number.isFinite(lat)) return null;
  return { latencyMs: lat, jitterMs: jit || 0, delayedPct: pct || 0, delayedExtraMs: Number.isFinite(extra) ? extra : 200 };
}

export class DelayQueue<T> {
  private q: { at: number; item: T }[] = [];
  private lastAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private cfg: NetSimConfig | null,
    private deliver: (item: T) => void,
    private now: () => number = () => Date.now(),
    private rnd: () => number = Math.random,
  ) {}

  push(item: T): void {
    if (!this.cfg) { this.deliver(item); return; }
    const c = this.cfg;
    let d = c.latencyMs + (this.rnd() * 2 - 1) * c.jitterMs;
    if (this.rnd() * 100 < c.delayedPct) d += c.delayedExtraMs;
    const at = Math.max(this.now() + Math.max(0, d), this.lastAt); // en orden
    this.lastAt = at;
    this.q.push({ at, item });
    this.schedule();
  }

  private schedule(): void {
    if (this.timer || this.q.length === 0) return;
    this.timer = setTimeout(() => this.flush(), Math.max(0, this.q[0].at - this.now()));
  }

  private flush(): void {
    this.timer = null;
    const now = this.now();
    while (this.q.length && this.q[0].at <= now + 0.5) this.deliver(this.q.shift()!.item);
    this.schedule();
  }

  clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.q = [];
  }
}
