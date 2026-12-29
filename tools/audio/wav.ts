// Genera los WAV del motor y comprueba su espectro. Uso: npx tsx tools/audio/wav.ts CARPETA
import fs from 'node:fs';
import path from 'node:path';
import { V10Synth } from '../../apps/client/src/audio/v10Synth';
import { spectrumPeak } from './spectrum';

const SR = 48000, out = process.argv[2] ?? 'wav-out';
fs.mkdirSync(out, { recursive: true });

export function render(seconds: number, f: (t: number, i: V10Synth['input']) => void): Float32Array {
  const s = new V10Synth(SR), buf = new Float32Array(Math.round(seconds * SR)), B = 128;
  for (let n = 0; n + B <= buf.length; n += B) { f(n / SR, s.input); s.process(buf.subarray(n, n + B)); }
  return buf;
}
function wav(name: string, x: Float32Array) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  let peak = 0, sum = 0;
  x.forEach((v, i) => { peak = Math.max(peak, Math.abs(v)); sum += v * v; b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2); });
  fs.writeFileSync(path.join(out, name), b);
  console.log(name, `${(x.length / SR).toFixed(1)} s · pico ${peak.toFixed(2)} · RMS ${Math.sqrt(sum / x.length).toFixed(2)}`);
}

// Aceleración de 1.ª a 8.ª y reducciones hasta 2.ª, con corte al subir y golpe de gas al bajar
const up = 1.25, gears = 7;
wav('v10-aceleracion-y-reducciones.wav', render(gears * up + 5.5, (t, i) => {
  if (t < gears * up) {
    const g = Math.floor(t / up), u = (t % up) / up;
    i.cut = g > 0 && u < 0.04; i.load = 1;
    i.rpm = g === 0 ? 7000 + 11600 * u : 15600 + 3000 * Math.pow(u, 0.8);
  } else {
    const q = t - gears * up, k = Math.floor(q / 0.42), u = (q % 0.42) / 0.42;
    i.cut = false;
    if (k < 6) { i.rpm = 18000 - 3600 * u; i.load = u < 0.12 ? 0.6 : 0; }
    else { i.rpm = Math.max(4500, 14400 - (q - 2.52) * 4500); i.load = 0; }
  }
}));
wav('v10-19000rpm.wav', render(3, (_t, i) => { i.rpm = 18900; i.load = 1; }));
for (const rpm of [6000, 12000, 18900]) {
  const x = render(2, (_t, i) => { i.rpm = rpm; i.load = 1; }), f0 = (rpm / 60) * 5;
  const p = spectrumPeak(x.subarray(SR), SR, f0 * 0.8, f0 * 1.2);
  console.log(`${rpm} rpm: encendido teórico ${f0.toFixed(0)} Hz, pico medido ${p.toFixed(0)} Hz`);
}
