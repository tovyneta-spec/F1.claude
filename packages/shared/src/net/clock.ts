/**
 * Sincronización de reloj tipo NTP. Cada ping mide (ida + vuelta) y el desfase
 * suponiendo trayectos simétricos. Se usa la mediana de las medidas con menor
 * ida y vuelta (las que menos retraso extra llevan). El desfase aplicado se
 * corrige poco a poco para que el tiempo de la carrera no dé saltos.
 */
export class ClockSync {
  private samples: { offset: number; rtt: number }[] = [];
  /** Desfase aplicado: servidor = local + offset (ms). */
  offset = 0;
  rtt = 0;
  synced = false;

  constructor(private localNow: () => number, private keep = 12) {}

  /** `receivedAt`: hora local de llegada del pong (si se conoce mejor que «ahora»). */
  onPong(clientSent: number, serverTime: number, receivedAt?: number): void {
    const now = receivedAt ?? this.localNow();
    const rtt = now - clientSent;
    if (rtt < 0) return;
    this.samples.push({ offset: serverTime - (clientSent + now) / 2, rtt });
    if (this.samples.length > this.keep) this.samples.shift();
    const best = [...this.samples].sort((a, b) => a.rtt - b.rtt).slice(0, Math.max(1, Math.ceil(this.samples.length / 2)));
    const offs = best.map((s) => s.offset).sort((a, b) => a - b);
    const est = offs[Math.floor(offs.length / 2)];
    this.rtt = best[0].rtt;
    if (!this.synced || Math.abs(est - this.offset) > 250) { this.offset = est; this.synced = this.samples.length >= 3; }
    else this.offset += Math.max(-3, Math.min(3, est - this.offset));
  }

  /** Hora del servidor estimada (ms). */
  now(): number { return this.localNow() + this.offset; }
}
