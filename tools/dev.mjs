// Desarrollo: servidor de juego (8787, se reinicia al cambiar) + cliente con Vite (5173).
import { spawn } from 'node:child_process';

const run = (name, args) => {
  const p = spawn('npm', args, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
  const out = (d) => process.stdout.write(d.toString().split('\n').filter(Boolean).map((l) => `[${name}] ${l}\n`).join(''));
  p.stdout.on('data', out); p.stderr.on('data', out);
  p.on('exit', (code) => { console.log(`[${name}] terminado (${code})`); process.exit(code ?? 0); });
  return p;
};
const kids = [run('servidor', ['run', 'dev', '-w', '@v10/server']), run('cliente', ['run', 'dev', '-w', '@v10/client'])];
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { for (const k of kids) k.kill(); process.exit(0); });
