// Serves the app in fake data mode on http://127.0.0.1:4321 outside the private
// netns for host-reachable design previews (/dev/* and fake-mode pages).
// Usage: pnpm dev:preview (no PDS fixture, no TLS certificate, no OAuth login).
import { spawn } from 'node:child_process';

const env = { ...process.env, CHATMO_DATA: 'fake' };
delete env.CHATMO_DEV_CERT_DIR;
delete env.CHATMO_DEV_CA;
delete env.CHATMO_DEV_PLC_URL;

const args = [
  'exec',
  'astro',
  'dev',
  '--host',
  '127.0.0.1',
  '--port',
  '4321',
  '--ignore-lock',
  ...process.argv.slice(2),
];

const child = spawn('pnpm', args, { stdio: 'inherit', env });

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (child.exitCode === null) child.kill(signal);
  });
}

child.on('error', (error) => {
  console.error('[dev:preview]', error instanceof Error ? error.message : error);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  process.exit(code ?? (signal ? 1 : 0));
});
