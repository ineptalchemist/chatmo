import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

// A confidential (BFF) OAuth client: everything runs on the server, the
// browser only ever sees rendered HTML. Development uses a local TLS
// certificate on port 443 because a confidential client's client_id must be an
// https: URL with no port. Astro's dev server ignores `server.https`, so the
// certificate goes through vite.
const certDir = process.env.CHATMO_DEV_CERT_DIR;

export default defineConfig({
  output: 'server',
  adapter: node({
    mode: 'standalone',
    // A maximum-size story image (10 MiB) plus multipart overhead; small form
    // routes are capped to 64 KiB in src/middleware.ts (request-limits.ts).
    bodySizeLimit: 12 * 1024 * 1024,
  }),
  server: { port: 443, host: '127.0.0.1' },
  // D41: app HTML is `private, no-store`; the ClientRouter's hover/tap
  // prefetch would fan out full personalized renders/PDS reads with no cache
  // reuse, so disable it (router navigation still works; no prefetch script).
  prefetch: false,
  // Keep dev pages deterministic (and the /dev/stories preview free of the
  // floating dev toolbar); e2e/screenshots and production are unaffected.
  devToolbar: { enabled: false },
  vite: {
    server: certDir
      ? { https: { cert: `${certDir}/dev.pem`, key: `${certDir}/dev-key.pem` } }
      : {},
  },
});
