// Starts the local PDS+PLC fixture and the Astro dev server. Meant to run inside
// the private network namespace set up by scripts/dev-netns.sh (which provides
// port 443, loopback, and the hosts entry for yapchat.localtest.me).
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

const args = process.argv.slice(2);
const seeded = args.includes('--seeded');
const origin = process.env.YAPCHAT_ORIGIN ?? 'https://yapchat.localtest.me';
const certDir = process.env.YAPCHAT_DEV_CERT_DIR;
const ca = process.env.YAPCHAT_DEV_CA; // the mkcert root CA, for the PDS's HTTPS fetches

const children = [];
function start(cmd, argv, opts = {}) {
  const child = spawn(cmd, argv, {
    stdio: opts.capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    env: { ...process.env, ...opts.env },
  });
  children.push(child);
  return child;
}
let stopping = false;
function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill('SIGTERM');
  setTimeout(() => process.exit(code), 500);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

function ready(port, host = '127.0.0.1', timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = connect({ port, host });
      socket.once('connect', () => { socket.end(); resolve(); });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() > deadline) reject(new Error(`nothing listening on ${host}:${port}`));
        else setTimeout(attempt, 300);
      });
    };
    attempt();
  });
}

// 1. the local PDS+PLC fixture
// @atproto/dev-env needs Node >= 24 (AsyncDisposableStack); the devShell is
// Node 24, so the fixture uses this process's own binary.
const pdsNode = process.env.YAPCHAT_PDS_NODE ?? process.execPath;
const pds = start(pdsNode, ['scripts/local-pds.mjs'], {
  capture: true,
  env: ca ? { NODE_EXTRA_CA_CERTS: ca } : {},
});
const fixture = await new Promise((resolve, reject) => {
  let buffer = '';
  pds.stdout.on('data', (chunk) => {
    buffer += chunk;
    const line = buffer.split('\n').find((l) => l.startsWith('{'));
    if (line) resolve(JSON.parse(line));
  });
  pds.on('exit', (code) => reject(new Error(`PDS fixture exited (${code}) before it was ready`)));
});
console.log('PDS fixture:', fixture);

try {
  // 1b. optional deterministic seed before the app starts (`pnpm dev:seeded`)
  if (seeded) {
    await new Promise((resolve, reject) => {
      const seed = start(process.execPath, ['scripts/seed.mjs'], {
        env: { YAPCHAT_FIXTURE: JSON.stringify(fixture) },
      });
      seed.on('error', reject);
      seed.on('exit', (code, signal) => {
        if (code === 0) resolve();
        else reject(new Error(`seed script exited (${code ?? signal})`));
      });
    });
    console.log('[dev] seeded community space');
  }

  // 2. the app
  start('pnpm', ['exec', 'astro', 'dev'], {
    env: {
      YAPCHAT_DEV_PLC_URL: fixture.plc,
      YAPCHAT_ORIGIN: origin,
      YAPCHAT_DEV_CERT_DIR: certDir,
    },
  });
  await ready(443);
} catch (err) {
  console.error('[dev]', err instanceof Error ? err.message : err);
  shutdown(1);
  await sleep(600);
  process.exit(1);
}
console.log('app ready at', origin);

// `pnpm dev` and `pnpm dev:seeded` serve until interrupted. `pnpm e2e` runs the
// Playwright test runner inside the same netns (see scripts/dev-netns.sh).
await new Promise(() => {});
