/// <reference types="vitest/config" />
import { getViteConfig } from 'astro/config';

// Vitest runs only `*.unit.test.ts`. The node:test suites (`lexicons.test.ts`,
// `payload.test.ts`) run on `pnpm test:node` (`pnpm test:lex` is the lexicon-only alias).
export default getViteConfig({
  test: {
    include: ['src/**/*.unit.test.ts'],
  },
});
