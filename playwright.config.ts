import { defineConfig } from '@playwright/test';

// The app's public origin. It is served on port 443 inside the private network
// namespace created by scripts/dev-netns.sh; the Playwright runner itself runs
// there (pnpm e2e) so it can resolve yapchat.localtest.me and reach port 443.
const ORIGIN = process.env.YAPCHAT_ORIGIN ?? 'https://yapchat.localtest.me';

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  // Stories screenshot baselines live next to the specs in e2e/__screenshots__/
  // with deterministic names (no project/platform suffix): they are generated
  // and compared only in the Linux CI `screenshots` job, see e2e/stories.spec.ts.
  snapshotPathTemplate: '{testDir}/__screenshots__/{arg}{ext}',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  // A first retry records the trace and a failing test keeps its trace file
  // under test-results/<test-title>/trace.zip (preserveOutput: failures-only).
  retries: 1,
  reporter: 'list',
  preserveOutput: 'failures-only',
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: ORIGIN,
    ignoreHTTPSErrors: true,
    trace: 'on-first-retry',
    launchOptions: {
      // The Nix devShell provides Chromium; fall back to Playwright's browser
      // when CHROMIUM_BIN is unset.
      ...(process.env.CHROMIUM_BIN ? { executablePath: process.env.CHROMIUM_BIN } : {}),
      args: ['--ignore-certificate-errors'],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium' },
      // Project-level webServer starts after globalSetup (the top-level one
      // starts before it), so astro inherits YAPCHAT_DEV_PLC_URL pointing at
      // the PDS+PLC fixture that globalSetup started and seeded.
      webServer: {
        // `--ignore-lock` lets e2e start its own dev server inside the private
        // network namespace even when a local demo server is already running
        // on the workspace (e.g. 127.0.0.1:4322); it neither replaces nor
        // writes the shared lock file.
        command: 'pnpm exec astro dev --ignore-lock',
        url: ORIGIN,
        ignoreHTTPSErrors: true,
        reuseExistingServer: false,
        timeout: 120_000,
        stdout: 'pipe',
        stderr: 'pipe',
      },
    },
  ],
});
