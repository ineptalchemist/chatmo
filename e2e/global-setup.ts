// Starts the local PDS+PLC fixture (scripts/local-pds.mjs) and seeds the
// deterministic community space (scripts/seed.mjs) before the app server and
// tests start. Runs in the Playwright runner process, so the env it sets
// (YAPCHAT_DEV_PLC_URL, YAPCHAT_E2E_DID) is inherited by the project
// webServer and the test workers.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

interface Fixture {
  plc: string;
  pds: string;
  handle: string;
  did: string;
  members: { handle: string; did: string; password: string }[];
}

function waitForFixture(pds: ChildProcess): Promise<Fixture> {
  return new Promise((resolve, reject) => {
    let buffer = '';
    pds.stdout?.on('data', (chunk: Buffer) => {
      buffer += chunk.toString();
      const line = buffer.split('\n').find((l) => l.startsWith('{'));
      if (line) resolve(JSON.parse(line) as Fixture);
    });
    pds.once('exit', (code) => {
      reject(new Error(`PDS fixture exited (${code}) before it was ready`));
    });
    pds.once('error', reject);
  });
}

function runSeed(fixture: Fixture): Promise<void> {
  return new Promise((resolve, reject) => {
    const seed = spawn(process.execPath, ['scripts/seed.mjs'], {
      stdio: 'inherit',
      env: { ...process.env, YAPCHAT_FIXTURE: JSON.stringify(fixture) },
    });
    seed.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`seed script exited (${code ?? signal})`));
    });
    seed.once('error', reject);
  });
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  const ca = process.env.YAPCHAT_DEV_CA;
  // Isolate app state (sessions, invitations, mutual edges) per e2e run so
  // stale local databases cannot leak into the fixture.
  const dataDir = mkdtempSync(join(tmpdir(), 'yapchat-e2e-data-'));
  process.env.YAPCHAT_DATA_DIR = dataDir;
  // @atproto/dev-env needs Node >= 24 (AsyncDisposableStack), so run the
  // fixture with this process's own binary; YAPCHAT_PDS_NODE can override it.
  const pdsNode = process.env.YAPCHAT_PDS_NODE ?? process.execPath;
  const pds = spawn(pdsNode, ['scripts/local-pds.mjs'], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, ...(ca ? { NODE_EXTRA_CA_CERTS: ca } : {}) },
  });
  const stopPds = async () => {
    if (pds.exitCode !== null) return;
    pds.kill('SIGTERM');
    await Promise.race([
      new Promise<void>((resolve) => pds.once('exit', () => resolve())),
      sleep(2000),
    ]);
    if (pds.exitCode === null) pds.kill('SIGKILL');
  };
  const stop = async () => {
    await stopPds();
    rmSync(dataDir, { recursive: true, force: true });
  };

  try {
    const fixture = await waitForFixture(pds);
    console.log('PDS fixture:', fixture.plc, fixture.pds);
    process.env.YAPCHAT_DEV_PLC_URL = fixture.plc;
    process.env.YAPCHAT_ORIGIN ??= 'https://yapchat.localtest.me';
    process.env.YAPCHAT_E2E_DID = fixture.did;
    process.env.YAPCHAT_E2E_HANDLE = fixture.handle;
    process.env.YAPCHAT_E2E_MEMBERS = JSON.stringify(fixture.members);
    await runSeed(fixture);
    console.log('[e2e] seeded personal story spaces and mutual edges');
  } catch (error) {
    await stopPds();
    rmSync(dataDir, { recursive: true, force: true });
    throw error;
  }
  return stop;
}
