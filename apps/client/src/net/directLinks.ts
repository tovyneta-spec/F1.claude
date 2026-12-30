/**
 * Conexión directa entre los jugadores de una sala (WebRTC, canal de datos sin reenvíos ni orden).
 * El servidor solo presenta a los dos equipos (oferta y respuesta); después los estados van de uno a otro
 * sin pasar por él, y un paquete perdido no retiene a los siguientes. Si no se puede conectar, o se corta,
 * ese par sigue por el servidor, que nunca deja de mandar un respaldo.
 */
export interface Signal { kind: 'offer' | 'answer'; sdp: string }

/** Solo sirven para que cada equipo sepa su dirección pública; por ellos no pasa ningún dato de juego. */
const ICE: RTCIceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
/** Sin recibir nada en este tiempo, se deja de contar con la conexión (aunque puede volver sola). */
const QUIET_MS = 1800, BEAT_MS = 500, GATHER_MS = 1200, TRIES = 3;

interface Peer { pc: RTCPeerConnection; ch: RTCDataChannel | null; caller: boolean; answered: boolean; lastRx: number; good: boolean }

export class DirectLinks {
  private readonly peers = new Map<number, Peer>();
  private readonly tries = new Map<number, number>();
  private readonly beat: ReturnType<typeof setInterval>;
  /** Cambia el conjunto de jugadores de los que se recibe directamente. */
  onChange: ((ids: number[]) => void) | null = null;
  bytesOut = 0;

  constructor(
    private readonly myId: () => number,
    private readonly signal: (to: number, s: Signal) => void,
    private readonly receive: (from: number, data: ArrayBuffer) => void,
  ) {
    this.beat = setInterval(() => this.check(), BEAT_MS);
  }

  static get available() { return typeof RTCPeerConnection !== 'undefined'; }
  /** ¿Llegan ahora mismo los datos de este jugador sin pasar por el servidor? */
  isDirect(id: number) { return !!this.peers.get(id)?.good; }
  get direct(): number[] { return [...this.peers].filter(([, p]) => p.good).map(([id]) => id); }

  /** Llama a un jugador. Quien entra en la sala llama a los que ya estaban. */
  async call(id: number) {
    if (this.peers.get(id)?.good) return;
    const p = this.open(id, true);
    this.attach(id, p, p.pc.createDataChannel('estado', { ordered: false, maxRetransmits: 0 }));
    try {
      await p.pc.setLocalDescription(await p.pc.createOffer());
      await gathered(p.pc);
      if (this.peers.get(id) === p) this.signal(id, { kind: 'offer', sdp: p.pc.localDescription!.sdp });
    } catch { this.lost(id, p); }
  }

  async onSignal(from: number, s: Signal) {
    const old = this.peers.get(from);
    if (s.kind === 'answer') {
      if (!old?.caller || old.answered) return;
      old.answered = true;
      try { await old.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp }); } catch { this.lost(from, old); }
      return;
    }
    // Se han llamado a la vez: vale la llamada del que tiene el número más bajo
    if (old?.caller && !old.answered && this.myId() < from) return;
    const p = this.open(from, false);
    p.pc.ondatachannel = (e) => this.attach(from, p, e.channel);
    try {
      await p.pc.setRemoteDescription({ type: 'offer', sdp: s.sdp });
      await p.pc.setLocalDescription(await p.pc.createAnswer());
      await gathered(p.pc);
      if (this.peers.get(from) === p) this.signal(from, { kind: 'answer', sdp: p.pc.localDescription!.sdp });
    } catch { this.lost(from, p); }
  }

  /** Jugadores que siguen en la sala: el resto se cuelga. */
  keep(ids: Set<number>) { for (const id of [...this.peers.keys()]) if (!ids.has(id)) { this.hang(id); this.tries.delete(id); } }

  /** Manda un estado a todos los que tengan el canal abierto. Con la cola llena se salta: el siguiente ya es más nuevo. */
  send(data: ArrayBuffer) {
    for (const p of this.peers.values()) if (p.ch?.readyState === 'open' && p.ch.bufferedAmount < 8192) {
      try { p.ch.send(data); this.bytesOut += data.byteLength; } catch { /* se está cerrando */ }
    }
  }

  hangAll() { for (const id of [...this.peers.keys()]) this.hang(id); this.tries.clear(); }
  close() { clearInterval(this.beat); this.hangAll(); }

  private open(id: number, caller: boolean): Peer {
    this.hang(id);
    const pc = new RTCPeerConnection({ iceServers: ICE }), p: Peer = { pc, ch: null, caller, answered: false, lastRx: 0, good: false };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') this.lost(id, p); };
    this.peers.set(id, p);
    return p;
  }

  private attach(id: number, p: Peer, ch: RTCDataChannel) {
    p.ch = ch;
    ch.binaryType = 'arraybuffer';
    ch.onopen = () => { this.tries.delete(id); ch.send('.'); };
    ch.onclose = () => this.lost(id, p);
    ch.onmessage = (e) => {
      p.lastRx = performance.now();
      if (!p.good) { p.good = true; this.changed(); }
      if (e.data instanceof ArrayBuffer) this.receive(id, e.data);
    };
  }

  private check() {
    const now = performance.now();
    let moved = false;
    for (const p of this.peers.values()) {
      if (p.ch?.readyState === 'open') try { p.ch.send('.'); } catch { /* se está cerrando */ }
      if (p.good && now - p.lastRx > QUIET_MS) { p.good = false; moved = true; }
    }
    if (moved) this.changed();
  }

  /** Conexión perdida: quien llamó lo vuelve a intentar unas pocas veces. */
  private lost(id: number, p: Peer) {
    if (this.peers.get(id) !== p) return;
    this.hang(id);
    const n = (this.tries.get(id) ?? 0) + 1;
    this.tries.set(id, n);
    if (p.caller && n <= TRIES) setTimeout(() => { if (this.tries.get(id) === n && !this.peers.has(id)) void this.call(id); }, 3000 * n);
  }

  private hang(id: number) {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    if (p.ch) p.ch.onopen = p.ch.onclose = p.ch.onmessage = null;
    p.pc.onconnectionstatechange = p.pc.ondatachannel = null;
    p.pc.close();
    if (p.good) this.changed();
  }
  private changed() { this.onChange?.(this.direct); }
}

/** Espera a que el equipo conozca sus direcciones, para mandar un solo mensaje con todas. */
function gathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((done) => {
    const t = setTimeout(done, GATHER_MS);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); done(); } });
  });
}
