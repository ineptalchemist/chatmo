/// <reference types="vitest/config" />
import { defineConfig } from 'vitest/config';

// Protocol tests start an in-process PDS+PLC (TestNetworkNoAppView) per suite,
// so they run separately from the unit suite: `pnpm test:protocol`.
export default defineConfig({
  test: {
    include: ['test/protocol/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
