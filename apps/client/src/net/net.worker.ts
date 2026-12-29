/// <reference lib="webworker" />
/**
 * Hilo de red. El WebSocket, el ping y la hora de llegada de cada mensaje viven
 * aquí, fuera del hilo principal: un fotograma lento o una pausa del recolector
 * de memoria no retrasan la lectura de los mensajes ni sesgan el reloj.
 */
import { ClockSync, DelayQueue, parseNetSim } from '@v10/shared';
import type { WorkerIn, WorkerOut } from './workerProtocol';

const post = (m: WorkerOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
const localNow = () => performance.timeOrigin + performance.now();
const clock = new ClockSync(localNow);
let ws: WebSocket | null = null;
let outq: DelayQueue<string | ArrayBuffer> | null = null;
let inq: DelayQueue<{ data: string | ArrayBuffer; at: number }> | null = null;
let netsimOn = false;
let pings = 0;
let pingTimer: ReturnType<typeof setTimeout> | null = null;

/** Sin respuesta en este tiempo, la conexión se da por muerta (wifi caída, portátil dormido…). */
const DEAD_MS = 6000;
let lastRx = 0;
let ticker: ReturnType<typeof setInterval> | null = null;

function ping() {
  if (localNow() - lastRx > DEAD_MS) { drop(); return; }
  outq?.push(JSON.stringify({ t: 'ping', c: localNow() }));
  pings++;
  pingTimer = setTimeout(ping, pings < 8 ? 100 : 1000);
}

/** Cierra la conexión actual y avisa (el navegador puede tardar minutos en hacerlo solo). */
function drop() {
  if (!ws) return;
  const old = ws;
  ws = null;
  old.onopen = old.onmessage = old.onclose = old.onerror = null;
  old.close();
  if (pingTimer) clearTimeout(pingTimer);
  outq?.clear(); inq?.clear();
  post({ type: 'close' });
}

function deliver(data: string | ArrayBuffer, at: number) {
  if (typeof data === 'string' && data.startsWith('{"t":"pong"')) {
    const m = JSON.parse(data) as { c: number; s: number };
    clock.onPong(m.c, m.s, at);
    post({ type: 'clock', offset: clock.offset, rtt: clock.rtt, synced: clock.synced });
    return;
  }
  if (typeof data === 'string') post({ type: 'msg', data, at });
  else post({ type: 'state', data, at }, [data]);
}

self.onmessage = (ev: MessageEvent<WorkerIn>) => {
  const m = ev.data;
  if (m.type === 'connect') {
    const netsim = parseNetSim(m.netsim);
    netsimOn = !!netsim;
    if (pingTimer) clearTimeout(pingTimer);
    pings = 0;
    lastRx = localNow();
    ws = new WebSocket(m.url);
    ws.binaryType = 'arraybuffer';
    outq = new DelayQueue(netsim, (x) => { if (ws?.readyState === WebSocket.OPEN) ws.send(x); });
    inq = new DelayQueue(netsim, (x) => deliver(x.data, netsimOn ? localNow() : x.at));
    ws.onopen = () => { post({ type: 'open' }); lastRx = localNow(); ping(); };
    ws.onmessage = (e) => { lastRx = localNow(); inq!.push({ data: e.data as string | ArrayBuffer, at: lastRx }); };
    ws.onclose = drop;
  } else if (m.type === 'tick') {
    if (ticker) clearInterval(ticker);
    ticker = m.on ? setInterval(() => post({ type: 'tick' }), 33) : null;
  } else if (m.type === 'send') {
    outq?.push(m.data);
  } else if (m.type === 'close') {
    // Deja salir lo pendiente (la despedida) antes de cerrar
    setTimeout(drop, 120);
  }
};
