import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseNetSim } from '@v10/shared';
import { createGameServer } from './server';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, '../../client/dist');
const port = Number(process.env.PORT ?? 8787);
const netsim = parseNetSim(process.env.NETSIM);

const server = createGameServer({
  port,
  staticDir: fs.existsSync(dist) ? dist : undefined,
  netsim,
  warm: true,
  log: (m) => console.log(new Date().toISOString().slice(11, 19), m),
});
server.listen().then((p) => {
  console.log(`Sierra 125 · servidor en http://localhost:${p} (WebSocket en /ws)`);
  if (netsim) console.log(`simulador de red: ${netsim.latencyMs} ms ± ${netsim.jitterMs} ms, ${netsim.delayedPct} % retrasados +${netsim.delayedExtraMs} ms (en cada sentido)`);
  if (!fs.existsSync(dist)) console.log('(sin web compilada: usa npm run dev para el cliente con Vite)');
});
