/// <reference types="vitest/config" />
import { getViteConfig } from 'astro/config';

// Vitest runs only `*.unit.test.ts`. The node:test suites (`lexicons.test.ts`,
// `payload.test.ts`) stay on `pnpm test:lex` / `node --test`.
export default getViteConfig({
  test: {
    include: ['src/**/*.unit.test.ts'],
  },
});
