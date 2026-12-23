// Production preflight for `pnpm start`: validate the origin and client key
// before the built server listens, then load the Astro standalone entry.
// Failing here never prints key material or writes a dev key.
try {
  const { loadConfig } = await import('../src/server/config.ts');
  loadConfig(process.env, false);
} catch (error) {
  console.error(`chatmo: ${error instanceof Error ? error.message : 'invalid configuration'}`);
  process.exit(1);
}
await import('../dist/server/entry.mjs');
