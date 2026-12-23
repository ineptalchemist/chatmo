// Capture a Playwright storageState file for a live test account once, after a
// human completes OAuth consent in the opened browser. Stored outside the repo
// with mode 0600; contents are never printed.
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DEFAULT_ORIGIN, normalizeOrigin, statePathFor } from './live-check.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function usage() {
  return `Usage: pnpm live:state <A|B> [--origin <url>] [--out <path>]

Opens Chromium at the live origin. Sign in as the test account, approve OAuth
consent, and wait until you land on /stories. The signed-in browser state is
then saved for pnpm live:check (outside the repo, mode 0600).

Defaults:
  origin  $CHATMO_LIVE_ORIGIN or ${DEFAULT_ORIGIN}
  out     $CHATMO_LIVE_STATE_A / _B, else $XDG_CONFIG_HOME/chatmo/live-state-<a|b>.json`;
}

function parse(argv) {
  let label = '';
  let origin = process.env.CHATMO_LIVE_ORIGIN ?? DEFAULT_ORIGIN;
  let out = '';
  let help = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      const value = argv[++i];
      if (!value) throw new Error(`${arg} needs a value`);
      return value;
    };
    if (arg === '--help' || arg === '-h') help = true;
    else if (arg === '--origin') origin = next();
    else if (arg.startsWith('--origin=')) origin = arg.slice('--origin='.length);
    else if (arg === '--out') out = next();
    else if (arg.startsWith('--out=')) out = arg.slice('--out='.length);
    else if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`);
    else if (!label) label = arg.toUpperCase();
    else throw new Error(`unexpected argument: ${arg}`);
  }
  if (help) return { help };
  if (label !== 'A' && label !== 'B') throw new Error('label must be A or B');
  origin = normalizeOrigin(origin);
  out = out || statePathFor(label, process.env);
  const dest = resolve(out);
  const rel = relative(REPO_ROOT, dest);
  if (rel === '' || (!rel.startsWith('..') && !rel.startsWith('/'))) {
    throw new Error('refusing to write storage state inside the repository; choose a path outside it');
  }
  return { label, origin, dest };
}

async function main() {
  let opts;
  try {
    opts = parse(process.argv.slice(2));
  } catch (error) {
    console.error(`live-state: ${error instanceof Error ? error.message : error}`);
    console.error(usage());
    process.exitCode = 2;
    return;
  }
  if (opts.help) {
    console.log(usage());
    return;
  }

  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    console.error('live-state: playwright is not installed (run pnpm install from the dev shell)');
    process.exitCode = 1;
    return;
  }

  const browser = await chromium.launch({
    headless: false,
    ...(process.env.CHROMIUM_BIN ? { executablePath: process.env.CHROMIUM_BIN } : {}),
    args: ['--ignore-certificate-errors'],
  });
  let context;
  try {
    context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    console.log(`[live:state] opening ${opts.origin}/`);
    await page.goto(`${opts.origin}/`, { waitUntil: 'domcontentloaded' });
    console.log(
      `[live:state] sign in as test account ${opts.label} in the browser; waiting for ${opts.origin}/stories (Ctrl-C to cancel, 15 min timeout)`,
    );
    const deadline = Date.now() + 15 * 60 * 1000;
    let signedIn = false;
    while (Date.now() < deadline) {
      let url = '';
      try {
        url = page.url();
      } catch {
        // The human closed the browser.
        break;
      }
      const cookies = await context.cookies(opts.origin).catch(() => []);
      const hasSid = cookies.some((cookie) => cookie.name === 'sid' && cookie.value);
      if (url.startsWith(`${opts.origin}/stories`) && hasSid) {
        signedIn = true;
        break;
      }
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 1000));
    }
    if (!signedIn) {
      throw new Error('did not reach a signed-in /stories session before timing out');
    }
    mkdirSync(dirname(opts.dest), { recursive: true, mode: 0o700 });
    await context.storageState({ path: opts.dest });
    chmodSync(opts.dest, 0o600);
    console.log(`[live:state] saved signed-in browser state for ${opts.label} to ${opts.dest} (mode 0600; keep it private)`);
  } finally {
    await context?.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main();
}
