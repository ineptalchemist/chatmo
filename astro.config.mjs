import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

// A confidential (BFF) OAuth client: everything runs on the server, the
// browser only ever sees rendered HTML. Development uses a local TLS
// certificate on port 443 because a confidential client's client_id must be an
// https: URL with no port. Astro's dev server ignores `server.https`, so the
// certificate goes through vite.
const certDir = process.env.YAPCHAT_DEV_CERT_DIR;

export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  server: { port: 443, host: '127.0.0.1' },
  // Keep dev pages deterministic (and the /dev/stories preview free of the
  // floating dev toolbar); e2e/screenshots and production are unaffected.
  devToolbar: { enabled: false },
  vite: {
    server: certDir
      ? { https: { cert: `${certDir}/dev.pem`, key: `${certDir}/dev-key.pem` } }
      : {},
  },
});
