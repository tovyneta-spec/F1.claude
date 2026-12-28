import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@v10/physics': r('../../packages/physics/src/index.ts'),
      '@v10/track': r('../../packages/track/src/index.ts'),
      '@v10/shared': r('../../packages/shared/src/index.ts'),
    },
  },
  server: { host: true, port: 5173 },
  build: { target: 'es2022', sourcemap: true },
});
