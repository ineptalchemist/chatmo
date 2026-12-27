// scripts/start.mjs preflights this in production for `pnpm start` before the
// server listens, then starts the Astro standalone server and attaches the
// public-asset cache policy. Failing here never prints key material or writes
// a dev key; production session-cipher key configuration is also validated.
import { attachPublicAssetCacheHeaders } from '../src/server/static-assets.ts';

try {
  const { loadConfig } = await import('../src/server/config.ts');
  loadConfig(process.env, false);
} catch (error) {
  console.error(`chatmo: ${error instanceof Error ? error.message : 'invalid configuration'}`);
  process.exit(1);
}

// Capture the standalone server instead of letting entry.mjs autostart it, so
// its request listener can be prepended with the static-asset cache header
// (#107). Everything else (PORT/HOST, TLS env, logging) stays with the adapter.
process.env.ASTRO_NODE_AUTOSTART = 'disabled';
const { startServer } = await import('../dist/server/entry.mjs');
const { server, done } = startServer();
attachPublicAssetCacheHeaders(server.server);
done.catch((error) => {
  console.error(error);
  process.exit(1);
});
