import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@v10/physics': r('../../packages/physics/src/index.ts'),
      '@v10/track': r('../../packages/track/src/index.ts'),
      '@v10/ai': r('../../packages/ai/src/index.ts'),
      '@v10/shared': r('../../packages/shared/src/index.ts'),
    },
  },
  server: {
    host: true,
    port: 5173,
    // El WebSocket del juego lo sirve apps/server (puerto 8787)
    proxy: { '/api': 'http://localhost:8787', '/ws': { target: 'ws://localhost:8787', ws: true } },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    // Dos páginas: el juego y el photobooth del coche (validación de la fase 4)
    rollupOptions: { input: { main: r('index.html'), photobooth: r('photobooth.html') } },
  },
});
