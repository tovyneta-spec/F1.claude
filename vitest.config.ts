import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@v10/physics': r('./packages/physics/src/index.ts'),
      '@v10/track': r('./packages/track/src/index.ts'),
      '@v10/ai': r('./packages/ai/src/index.ts'),
      '@v10/shared': r('./packages/shared/src/index.ts'),
      '@v10/config': r('./config'),
    },
  },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 120000 },
});
