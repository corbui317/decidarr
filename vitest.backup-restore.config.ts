import { defineConfig } from 'vitest/config';
import path from 'path';

// Separate from vitest.config.ts: this suite drives real `docker compose`
// containers and a real built server, so it needs a long timeout and must
// not run as part of the default `npm run test`.
export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
    tsconfigPaths: true,
  },
  test: {
    globals: true,
    include: ['tests/backup-restore/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 180000,
    hookTimeout: 180000,
  },
});
