import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['./tests/setup.js'],
    globals: true,
    environment: 'node',
    // Authentication tests perform real bcrypt hashing/comparison.
    testTimeout: 15000,
    env: {
      VITEST: 'true',
    },
  },
});
