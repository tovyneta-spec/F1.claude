/** La web compilada: comprimida, con caché para los archivos con huella y sin salirse de su carpeta. */
import { afterAll, beforeAll, expect, test } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { createGameServer } from '../../apps/server/src/server';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v10-web-'));
const js = 'export const x = 1;\n'.repeat(500);
let server: ReturnType<typeof createGameServer>, port = 0;
beforeAll(async () => {
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html>portada');
  fs.writeFileSync(path.join(dir, 'assets', 'main-abc.js'), js);
  server = createGameServer({ port: 0, staticDir: dir });
  port = await server.listen();
});
afterAll(async () => { await server.close(); fs.rmSync(dir, { recursive: true }); });
const get = (p: string, enc = '') => new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((ok, ko) => {
  http.get({ port, path: p, headers: { 'accept-encoding': enc } }, (r) => { const c: Buffer[] = []; r.on('data', (d) => c.push(d)); r.on('end', () => ok({ status: r.statusCode!, headers: r.headers, body: Buffer.concat(c) })); }).on('error', ko);
});

test('la portada no se guarda en caché y los archivos con huella sí, comprimidos', async () => {
  const home = await get('/');
  expect(home.status).toBe(200);
  expect(home.headers['cache-control']).toBe('no-cache');
  const br = await get('/assets/main-abc.js', 'gzip, deflate, br');
  expect(br.headers['content-encoding']).toBe('br');
  expect(br.headers['cache-control']).toContain('immutable');
  expect(br.body.length).toBeLessThan(js.length / 10);
  expect(zlib.brotliDecompressSync(br.body).toString()).toBe(js);
  expect((await get('/assets/main-abc.js')).body.toString()).toBe(js);
});

test('un archivo que falta es un 404 y no se sale de la carpeta', async () => {
  expect((await get('/assets/viejo-123.js')).status).toBe(404);
  for (const p of ['/../package.json', '/%2e%2e/%2e%2e/package.json', '/%zz']) expect((await get(p)).body.toString()).toContain('portada');
});
