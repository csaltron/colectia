import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // El límite vive en Postgres y lo comparten todos los archivos; se prueba aparte.
    env: { RATE_LIMIT_DISABLED: 'true' },
  },
});
