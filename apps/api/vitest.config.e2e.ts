import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Límite por IP (compartido en Postgres entre archivos paralelos) y restricción de
    // creación de cursos: se prueban en sus propios archivos.
    env: { RATE_LIMIT_DISABLED: 'true', COURSE_CREATION_OPEN: 'true' },
  },
});
