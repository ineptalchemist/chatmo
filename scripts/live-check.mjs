// On-demand live tier for the chatmo test harness. Never run from CI.
//
// Default run: public HTTP checks plus read-only signed-in checks when saved
// Playwright storageState files exist. `--mutating` opts into the scenarios
// that write to the two throwaway test accounts' spaces.
//
// This script never prints cookies, tokens, authorization codes or storage
// state contents, and never writes secrets anywhere.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  BLOB_SCOPES,
  CLIENT_KEY_ALG,
  CLIENT_KEY_ID,
  SCOPE,
  SPACE_SCOPES,
} from '../src/server/config.ts';

export const DEFAULT_ORIGIN = 'https://chatmo.space';
export const PROBE_DID = 'did:plc:000000000000000000000000';
export const PROBE_CID = 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku';
export const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mN4kR+DFTEMLQkAoT5swZgI26EAAAAASUVORK5CYII=',
  'base64',
);
export const SMALL_FORM_LIMIT = 64 * 1024;

const EXPECTED_SCOPE_TOKENS = SCOPE.split(/\s+/).filter(Boolean);
const SCOPE_HELP = `${EXPECTED_SCOPE_TOKENS.length} tokens (atproto, ${BLOB_SCOPES.length} blob, ${SPACE_SCOPES.length} space)`;

export function statePathFor(label, env = process.env) {
  const key = label === 'A' ? 'CHATMO_LIVE_STATE_A' : 'CHATMO_LIVE_STATE_B';
  if (env[key]) return env[key];
  const configHome = env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return join(configHome, 'chatmo', `live-state-${label.toLowerCase()}.json`);
}

export function normalizeOrigin(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new Error('origin is required (for example https://chatmo.space)');
  }
  const trimmed = raw.trim().replace(/\/+$/, '');
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`not a valid origin: ${raw}`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('origin must use https (or http only for a local test build)');
  }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('origin must be scheme://host[:port] with no path, query or credentials');
  }
  return url.origin;
}

function normalizeBaseUrl(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new Error('base URL is required');
  }
  const trimmed = raw.trim().replace(/\/+$/, '');
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`not a valid base URL: ${raw}`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('base URL must use http or https');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('base URL must not include credentials, query or hash');
  }
  return trimmed;
}

export function parseArgs(argv = process.argv.slice(2), env = process.env) {
  const opts = {
    origin: env.CHATMO_LIVE_ORIGIN ?? DEFAULT_ORIGIN,
    baseUrl: env.CHATMO_LIVE_BASE_URL ?? '',
    mutating: false,
    help: false,
    timeoutMs: Number(env.CHATMO_LIVE_TIMEOUT_MS ?? 20_000) || 20_000,
    inviteB: env.CHATMO_LIVE_ACCOUNT_B ?? env.CHATMO_LIVE_HANDLE_B ?? env.CHATMO_LIVE_DID_B ?? '',
    stateA: env.CHATMO_LIVE_STATE_A ?? '',
    stateB: env.CHATMO_LIVE_STATE_B ?? '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      const value = argv[++i];
      if (!value) throw new Error(`${arg} needs a value`);
      return value;
    };
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--mutating') opts.mutating = true;
    else if (arg === '--origin') opts.origin = next();
    else if (arg.startsWith('--origin=')) opts.origin = arg.slice('--origin='.length);
    else if (arg === '--base-url') opts.baseUrl = next();
    else if (arg.startsWith('--base-url=')) opts.baseUrl = arg.slice('--base-url='.length);
    else if (arg === '--invite-b') opts.inviteB = next();
    else if (arg.startsWith('--invite-b=')) opts.inviteB = arg.slice('--invite-b='.length);
    else throw new Error(`unknown argument: ${arg}`);
  }
  opts.origin = normalizeOrigin(opts.origin);
  opts.baseUrl = opts.baseUrl ? normalizeBaseUrl(opts.baseUrl) : opts.origin;
  if (!Number.isFinite(opts.timeoutMs) || opts.timeoutMs < 1000) opts.timeoutMs = 20_000;
  opts.stateA = opts.stateA || statePathFor('A', env);
  opts.stateB = opts.stateB || statePathFor('B', env);
  return opts;
}

export function usage() {
  return `Usage: pnpm live:check [options]

Checks a live chatmo origin. Default: public checks plus read-only signed-in
checks when saved test-account states exist. Never run from CI.

Options:
  --origin <url>      expected public origin (default $CHATMO_LIVE_ORIGIN or ${DEFAULT_ORIGIN})
  --base-url <url>    actual fetch target when it differs from the origin (for a local build)
  --mutating          enable scenarios that write to the two test accounts' spaces
  --invite-b <value>  account B handle or DID for mutating invite (or $CHATMO_LIVE_ACCOUNT_B)
  -h, --help          show this help

Environment:
  CHATMO_LIVE_ORIGIN, CHATMO_LIVE_BASE_URL, CHATMO_LIVE_TIMEOUT_MS
  CHATMO_LIVE_STATE_A, CHATMO_LIVE_STATE_B (Playwright storageState paths;
    default: $XDG_CONFIG_HOME/chatmo/live-state-a.json and live-state-b.json)
  CHATMO_LIVE_ACCOUNT_B (handle or DID of test account B, needed with --mutating)

Account states are captured once with: pnpm live:state A | B`;
}

export function validateClientMetadata(metadata, origin) {
  const errors = [];
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return ['metadata is not a JSON object'];
  }
  const expectedClientId = `${origin}/client-metadata.json`;
  if (metadata.client_id !== expectedClientId) {
    errors.push(`client_id should be ${expectedClientId}`);
  }
  const expectedRedirect = `${origin}/oauth/callback`;
  if (
    !Array.isArray(metadata.redirect_uris) ||
    metadata.redirect_uris.length !== 1 ||
    metadata.redirect_uris[0] !== expectedRedirect
  ) {
    errors.push(`redirect_uris should be exactly [${expectedRedirect}]`);
  }
  const expectedJwks = `${origin}/jwks.json`;
  if (metadata.jwks_uri !== expectedJwks) {
    errors.push(`jwks_uri should be ${expectedJwks}`);
  }
  const expectedTos = `${origin}/terms`;
  if (metadata.tos_uri !== expectedTos) {
    errors.push(`tos_uri should be ${expectedTos}`);
  }
  const expectedPolicy = `${origin}/privacy`;
  if (metadata.policy_uri !== expectedPolicy) {
    errors.push(`policy_uri should be ${expectedPolicy}`);
  }
  if (typeof metadata.scope !== 'string') {
    errors.push('scope should be a string');
  } else {
    const actual = metadata.scope.split(/\s+/).filter(Boolean);
    const actualSet = new Set(actual);
    const expectedSet = new Set(EXPECTED_SCOPE_TOKENS);
    const missing = EXPECTED_SCOPE_TOKENS.filter((token) => !actualSet.has(token));
    const extra = actual.filter((token) => !expectedSet.has(token));
    if (missing.length > 0) errors.push(`scope missing ${missing.join(', ')}`);
    if (extra.length > 0) errors.push(`scope has unexpected ${extra.join(', ')}`);
  }
  return errors;
}

export function validateJwks(jwks, expectedKid = CLIENT_KEY_ID) {
  const errors = [];
  if (!jwks || typeof jwks !== 'object' || !Array.isArray(jwks.keys) || jwks.keys.length === 0) {
    return ['jwks has no keys array'];
  }
  for (const key of jwks.keys) {
    if (!key || typeof key !== 'object') {
      errors.push('jwks contains a non-object key');
      continue;
    }
    if ('d' in key) errors.push('jwks exposes a private key component (d)');
  }
  const matching = jwks.keys.find(
    (key) =>
      key &&
      key.kid === expectedKid &&
      key.kty === 'EC' &&
      key.crv === 'P-256' &&
      (key.alg === undefined || key.alg === CLIENT_KEY_ALG) &&
      typeof key.x === 'string' &&
      typeof key.y === 'string' &&
      key.x.length > 0 &&
      key.y.length > 0,
  );
  if (!matching) {
    errors.push(`jwks lacks a public ${CLIENT_KEY_ALG} P-256 key with kid ${expectedKid}`);
  }
  return errors;
}

function headerValue(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === 'function') return headers.get(name);
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) {
      return Array.isArray(value) ? value.join(', ') : value == null ? null : String(value);
    }
  }
  return null;
}

export function inspectSecurityHeaders(headers, { expectHtmlCache = false } = {}) {
  const errors = [];
  const csp = headerValue(headers, 'content-security-policy');
  const xfo = headerValue(headers, 'x-frame-options');
  const nosniff = headerValue(headers, 'x-content-type-options');
  const referrer = headerValue(headers, 'referrer-policy');
  const cache = headerValue(headers, 'cache-control');
  if (csp !== "frame-ancestors 'none'") {
    errors.push(`content-security-policy should be "frame-ancestors 'none'"`);
  }
  if (xfo !== 'DENY') errors.push('x-frame-options should be DENY');
  if (nosniff !== 'nosniff') errors.push('x-content-type-options should be nosniff');
  if (referrer !== 'same-origin') errors.push('referrer-policy should be same-origin');
  if (expectHtmlCache && cache !== 'private, no-store') {
    errors.push('cache-control should be "private, no-store"');
  }
  const evidence = `csp=${csp}; xfo=${xfo}; nosniff=${nosniff}; referrer=${referrer}${
    expectHtmlCache ? `; cache=${cache}` : ''
  }`;
  return { errors, evidence };
}

const SECRET_PATTERNS = [
  [/\b(sid|oauth_bind|cookie|set-cookie|authorization|access_token|refresh_token|code|state)=([^;\s,]+)/gi, '$1=<redacted>'],
  [/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer <redacted>'],
];

export function safeEvidence(value, maxLength = 180) {
  let text = String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    text = text.replace(pattern, replacement);
  }
  if (text.length > maxLength) text = `${text.slice(0, maxLength - 3)}...`;
  return text;
}

export function formatTable(results) {
  const headers = ['GROUP', 'CHECK', 'RESULT', 'EVIDENCE'];
  const rows = results.map((r) => [
    r.group,
    r.name,
    r.status,
    safeEvidence(r.evidence, 220),
  ]);
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => String(row[index] ?? '').length)),
  );
  const line = (row) =>
    row
      .map((cell, index) => String(cell ?? '').padEnd(widths[index] ?? 0))
      .join('  ')
      .trimEnd();
  const separator = widths.map((width) => '-'.repeat(width)).join('  ');
  return [line(headers), separator, ...rows.map(line)].join('\n');
}

function statusCounts(results) {
  return {
    pass: results.filter((r) => r.status === 'PASS').length,
    fail: results.filter((r) => r.status === 'FAIL').length,
    skip: results.filter((r) => r.status === 'SKIP').length,
  };
}

function expectStatus(res, expected, label) {
  const actual = typeof res.status === 'function' ? res.status() : res.status;
  if (actual !== expected) {
    throw new Error(`${label}: expected HTTP ${expected}, got ${actual}`);
  }
}

function expectHeader(res, name, expected, label) {
  const actual = res.headers.get(name);
  if (actual !== expected) {
    throw new Error(`${label}: ${name} expected "${expected}", got "${actual}"`);
  }
}

function sameOriginPath(location, origin, expectedPath) {
  if (!location) return false;
  if (location === expectedPath) return true;
  try {
    const url = new URL(location);
    return url.origin === origin && url.pathname === expectedPath && url.search === '';
  } catch {
    return false;
  }
}

function fetchPath(opts, path, init = {}) {
  const url = new URL(path, opts.baseUrl).toString();
  return fetch(url, {
    redirect: 'manual',
    ...init,
    signal: AbortSignal.timeout(opts.timeoutMs),
  }).catch((error) => {
    const cause = error && typeof error === 'object' ? error.cause : undefined;
    const detail =
      cause && typeof cause === 'object'
        ? cause.code || cause.message
        : cause
          ? String(cause)
          : '';
    throw new Error(`fetch ${url} failed${detail ? ` (${detail})` : ''}`);
  });
}

async function checkPublic(opts, record) {
  await record('public', '/client-metadata.json values', async () => {
    const res = await fetchPath(opts, '/client-metadata.json');
    expectStatus(res, 200, 'metadata');
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      throw new Error(`metadata: content-type expected application/json, got ${contentType}`);
    }
    const headerCheck = inspectSecurityHeaders(res.headers);
    if (headerCheck.errors.length > 0) throw new Error(headerCheck.errors.join('; '));
    const body = await res.json();
    const errors = validateClientMetadata(body, opts.origin);
    if (errors.length > 0) throw new Error(errors.join('; '));
    return `200 application/json; client_id, redirect_uris, jwks_uri ok; scope ${SCOPE_HELP}; security headers ok`;
  });

  await record('public', '/jwks.json public ES256 key', async () => {
    const res = await fetchPath(opts, '/jwks.json');
    expectStatus(res, 200, 'jwks');
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      throw new Error(`jwks: content-type expected application/json, got ${contentType}`);
    }
    const headerCheck = inspectSecurityHeaders(res.headers);
    if (headerCheck.errors.length > 0) throw new Error(headerCheck.errors.join('; '));
    const body = await res.json();
    const errors = validateJwks(body);
    if (errors.length > 0) throw new Error(errors.join('; '));
    return `200 application/json; ${body.keys.length} key(s), kid=${CLIENT_KEY_ID} ${CLIENT_KEY_ALG} P-256, no private d; security headers ok`;
  });

  await record('public', '/ HTML security headers + no-store', async () => {
    const res = await fetchPath(opts, '/');
    expectStatus(res, 200, 'home');
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().startsWith('text/html')) {
      throw new Error(`home: content-type expected text/html, got ${contentType}`);
    }
    const headerCheck = inspectSecurityHeaders(res.headers, { expectHtmlCache: true });
    if (headerCheck.errors.length > 0) throw new Error(headerCheck.errors.join('; '));
    const body = await res.text();
    if (!body.includes('create your space')) throw new Error('home: sign-in heading missing');
    return `200 text/html; ${headerCheck.evidence}`;
  });

  for (const path of ['/stories', '/profile']) {
    await record('public', `anonymous ${path} redirects to /`, async () => {
      const res = await fetchPath(opts, path);
      await res.text();
      if (res.status < 300 || res.status >= 400) {
        throw new Error(`${path}: expected a redirect, got HTTP ${res.status}`);
      }
      const location = res.headers.get('location') ?? '';
      if (!sameOriginPath(location, opts.origin, '/')) {
        throw new Error(`${path}: redirect location should be / on ${opts.origin}, got ${location}`);
      }
      const headerCheck = inspectSecurityHeaders(res.headers);
      if (headerCheck.errors.length > 0) throw new Error(headerCheck.errors.join('; '));
      return `${res.status} ${location}; security headers ok`;
    });
  }

  await record('public', 'anonymous /media blob -> 401', async () => {
    const res = await fetchPath(opts, `/media/${PROBE_DID}/${PROBE_CID}`);
    expectStatus(res, 401, 'media');
    const body = await res.text();
    if (body !== 'sign in first') throw new Error(`media: unexpected body ${JSON.stringify(body)}`);
    const headerCheck = inspectSecurityHeaders(res.headers);
    if (headerCheck.errors.length > 0) throw new Error(headerCheck.errors.join('; '));
    return '401 text/plain "sign in first"; security headers ok';
  });

  await record('public', 'styled 404', async () => {
    const res = await fetchPath(opts, '/this-page-does-not-exist');
    expectStatus(res, 404, '404');
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().startsWith('text/html')) {
      throw new Error(`404: content-type expected text/html, got ${contentType}`);
    }
    const headerCheck = inspectSecurityHeaders(res.headers, { expectHtmlCache: true });
    if (headerCheck.errors.length > 0) throw new Error(headerCheck.errors.join('; '));
    const body = await res.text();
    if (!body.includes('Lost in the circle')) {
      throw new Error('404: styled page heading "Lost in the circle" missing');
    }
    return `404 text/html; heading "Lost in the circle"; ${headerCheck.evidence}`;
  });

  await record('public', '/dev/* blocked in production', async () => {
    for (const path of ['/dev/gallery', '/dev/stories', '/dev/create-space']) {
      const res = await fetchPath(opts, path);
      await res.text();
      expectStatus(res, 404, path);
    }
    return '404 on /dev/gallery, /dev/stories, /dev/create-space';
  });

  await record('public', 'oversized small-form POST -> 413', async () => {
    const body = 'handle='.padEnd(SMALL_FORM_LIMIT + 6 * 1024, 'a');
    for (const path of ['/login', '/logout', '/profile']) {
      const res = await fetchPath(opts, path, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body,
      });
      expectStatus(res, 413, path);
      expectHeader(res, 'content-type', 'text/plain; charset=utf-8', path);
      const text = await res.text();
      if (text !== 'payload too large') {
        throw new Error(`${path}: unexpected 413 body ${JSON.stringify(text)}`);
      }
    }
    return '413 "payload too large" on /login, /logout, /profile';
  });

  await record('public', 'origin-based auth redirects', async () => {
    const logout = await fetchPath(opts, '/logout', { method: 'POST' });
    await logout.text();
    expectStatus(logout, 302, 'logout');
    expectHeader(logout, 'location', `${opts.origin}/?signedout=1`, 'logout');

    const callback = await fetchPath(opts, '/oauth/callback?state=bad&code=bad');
    await callback.text();
    expectStatus(callback, 302, 'callback');
    expectHeader(callback, 'location', `${opts.origin}/?error=signin`, 'callback');

    return `logout -> ${opts.origin}/?signedout=1; callback error -> ${opts.origin}/?error=signin`;
  });
}

function submitForm(page, locator, path, timeoutMs) {
  return Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === path,
      { timeout: timeoutMs },
    ),
    locator.click(),
  ]).then(() => page.waitForLoadState('domcontentloaded'));
}

function visible(locator) {
  return locator.waitFor({ state: 'visible' });
}

async function checkSignedInReadOnly(context, label, opts, record) {
  const page = await context.newPage();
  page.setDefaultTimeout(opts.timeoutMs);
  try {
    await record('account', `${label} /stories signed in`, async () => {
      const res = await page.goto('/stories', { waitUntil: 'domcontentloaded' });
      if (!res) throw new Error('no response');
      expectStatus(res, 200, `${label} /stories`);
      if (new URL(page.url()).pathname !== '/stories') {
        throw new Error(`ended at ${new URL(page.url()).pathname}; state may be expired`);
      }
      const heading = await page.locator('h1').first().textContent();
      if (!heading || !heading.includes('Stories')) {
        throw new Error(`unexpected heading ${JSON.stringify(heading)}`);
      }
      const headerCheck = inspectSecurityHeaders(res.headers(), { expectHtmlCache: true });
      if (headerCheck.errors.length > 0) throw new Error(headerCheck.errors.join('; '));
      return `200 /stories; heading "Stories"; ${headerCheck.evidence}`;
    });

    await record('account', `${label} /profile signed in`, async () => {
      const res = await page.goto('/profile', { waitUntil: 'domcontentloaded' });
      if (!res) throw new Error('no response');
      expectStatus(res, 200, `${label} /profile`);
      if (new URL(page.url()).pathname !== '/profile') {
        throw new Error(`ended at ${new URL(page.url()).pathname}; state may be expired`);
      }
      await visible(page.getByRole('heading', { name: 'your circle', level: 2 }));
      const headerCheck = inspectSecurityHeaders(res.headers(), { expectHtmlCache: true });
      if (headerCheck.errors.length > 0) throw new Error(headerCheck.errors.join('; '));
      return `200 /profile; heading "your circle"; ${headerCheck.evidence}`;
    });

    await record('account', `${label} feed media via /media`, async () => {
      const res = await page.goto('/stories', { waitUntil: 'domcontentloaded' });
      if (!res) throw new Error('no response');
      expectStatus(res, 200, `${label} /stories`);
      const sources = await page
        .locator('img.story-image')
        .evaluateAll((images) =>
          Array.from(
            new Set(
              images
                .map((img) => img.getAttribute('src') ?? '')
                .filter((src) => src.startsWith('/media/')),
            ),
          ),
        );
      if (sources.length === 0) {
        return { status: 'SKIP', evidence: 'no active story images in the feed' };
      }
      const media = await page.request.get(sources[0]);
      expectStatus(media, 200, 'media');
      const contentType = media.headers()['content-type'] ?? '';
      if (!contentType.startsWith('image/')) {
        throw new Error(`media content-type expected image/*, got ${contentType}`);
      }
      const bytes = (await media.body()).byteLength;
      if (bytes === 0) throw new Error('media body was empty');
      const cache = media.headers()['cache-control'];
      if (cache !== 'private, no-cache') {
        throw new Error(`media cache-control expected "private, no-cache", got ${cache}`);
      }
      return `200 ${contentType} ${bytes} bytes; cache=${cache}`;
    });
  } finally {
    await page.close();
  }
}

async function uploadStory(page, caption, timeoutMs) {
  await page.goto('/stories', { waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: 'Share a story' }).click();
  await page.waitForURL((url) => url.pathname === '/stories' && url.searchParams.get('compose') === '1', {
    timeout: timeoutMs,
  });
  await page.locator('#story-image').setInputFiles({
    name: 'live-check.png',
    mimeType: 'image/png',
    buffer: PNG_BYTES,
  });
  await page.locator('#story-caption').fill(caption);
  await submitForm(page, page.getByRole('button', { name: 'Post story' }), '/stories', timeoutMs);
  await page.waitForURL(
    (url) => url.pathname === '/stories' && url.searchParams.get('carousel') === '1',
    { timeout: timeoutMs },
  );
  const storyKey = new URL(page.url()).searchParams.get('story');
  if (!storyKey) throw new Error('story upload left no story key in the URL');
  const slide = page.locator('.expanded-slide--selected');
  await visible(slide.locator('.story-card--expanded'));
  const cardText = await slide.locator('.story-card--expanded').innerText();
  if (!cardText.includes(caption)) throw new Error('uploaded story caption missing from expanded card');
  await page.waitForFunction(
    () => {
      const img = document.querySelector('.expanded-slide--selected img.story-image');
      return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0;
    },
    undefined,
    { timeout: timeoutMs },
  );
  const mediaSrc = await slide.locator('img.story-image').getAttribute('src');
  if (!mediaSrc || !mediaSrc.startsWith('/media/')) {
    throw new Error('uploaded story image did not use /media/...');
  }
  return { storyKey, mediaSrc };
}

async function openStory(page, storyKey, timeoutMs) {
  await page.goto(`/stories?story=${encodeURIComponent(storyKey)}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForURL(
    (url) => url.pathname === '/stories' && url.searchParams.get('carousel') === '1',
    { timeout: timeoutMs },
  );
  await visible(page.locator('.expanded-slide--selected .story-card--expanded'));
}

async function clearPairState(page, otherDid, timeoutMs) {
  // Cancel/decline any pending invite and unfriend any existing edge between
  // the two test accounts, so a previous failed run does not poison this one.
  await page.goto('/profile', { waitUntil: 'domcontentloaded' });
  let changed = false;
  for (let i = 0; i < 4; i += 1) {
    const outgoing = page
      .locator('.person-row--pending')
      .filter({ has: page.locator(`.person__did[title="${otherDid}"]`) });
    if ((await outgoing.count()) > 0) {
      await submitForm(page, outgoing.getByRole('button', { name: 'cancel' }), '/profile', timeoutMs);
      changed = true;
      continue;
    }
    const incoming = page
      .locator('.person-row--invite')
      .filter({ has: page.locator(`.person__handle[title="${otherDid}"]`) });
    if ((await incoming.count()) > 0) {
      await submitForm(page, incoming.getByRole('button', { name: 'decline' }), '/profile', timeoutMs);
      changed = true;
      continue;
    }
    const mutual = page
      .locator('.person-row--mutual')
      .filter({ has: page.locator(`.person__handle[title="${otherDid}"]`) });
    if ((await mutual.count()) > 0) {
      await submitForm(page, mutual.getByRole('button', { name: 'remove' }), '/profile', timeoutMs);
      changed = true;
      continue;
    }
    break;
  }
  return changed;
}

function isDid(value) {
  return /^did:[a-z]+:[A-Za-z0-9._:%-]+$/.test(value.trim());
}

async function checkMutating(contextA, contextB, opts, record) {
  if (opts.baseUrl !== opts.origin) {
    await record('mutating', 'prerequisites', () =>
      Promise.reject(
        new Error('mutating scenarios need CHATMO_LIVE_BASE_URL to equal the origin (cookie scope)'),
      ),
    );
    return;
  }
  if (!opts.inviteB.trim()) {
    await record('mutating', 'prerequisites', () =>
      Promise.reject(
        new Error('set CHATMO_LIVE_ACCOUNT_B (handle or DID of test account B) or pass --invite-b'),
      ),
    );
    return;
  }
  const timeoutMs = Math.max(opts.timeoutMs, 45_000);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  pageA.setDefaultTimeout(opts.timeoutMs);
  pageB.setDefaultTimeout(opts.timeoutMs);
  const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const captionA = `live check a ${runId}`;
  const captionB = `live check b ${runId}`;
  const commentText = `live check comment ${runId}`;
  let storyA;
  let storyB;
  try {
    await record('mutating', 'A uploads a story and reads media via /media/...', async () => {
      storyA = await uploadStory(pageA, captionA, timeoutMs);
      const res = await pageA.request.get(storyA.mediaSrc);
      expectStatus(res, 200, 'A media');
      const contentType = res.headers()['content-type'] ?? '';
      const bytes = (await res.body()).byteLength;
      if (!contentType.startsWith('image/') || bytes === 0) {
        throw new Error(`A media: ${contentType || 'no content-type'}, ${bytes} bytes`);
      }
      return `story ${storyA.storyKey.split('/').pop()}; 200 ${contentType} ${bytes} bytes`;
    });

    await record('mutating', 'B uploads a story and reads media via /media/...', async () => {
      storyB = await uploadStory(pageB, captionB, timeoutMs);
      const res = await pageB.request.get(storyB.mediaSrc);
      expectStatus(res, 200, 'B media');
      const contentType = res.headers()['content-type'] ?? '';
      const bytes = (await res.body()).byteLength;
      if (!contentType.startsWith('image/') || bytes === 0) {
        throw new Error(`B media: ${contentType || 'no content-type'}, ${bytes} bytes`);
      }
      return `story ${storyB.storyKey.split('/').pop()}; 200 ${contentType} ${bytes} bytes`;
    });

    if (!storyA || !storyB) {
      await record('mutating', 'remaining scenarios', () =>
        Promise.reject(new Error('story upload failed; skipped the rest of the mutating flow')),
      );
      return;
    }
    const aDid = storyA.storyKey.split('/')[0];
    const bDid = storyB.storyKey.split('/')[0];

    await record('mutating', 'A and B start non-mutual', async () => {
      const changedA = await clearPairState(pageA, bDid, timeoutMs);
      const changedB = await clearPairState(pageB, aDid, timeoutMs);
      await clearPairState(pageA, bDid, timeoutMs);
      await pageA.goto('/stories', { waitUntil: 'domcontentloaded' });
      const feedA = await pageA.locator('body').innerText();
      if (feedA.includes(captionB)) throw new Error('A feed still shows B story after cleanup');
      return changedA || changedB ? 'removed an existing A-B edge/invite' : 'already clean';
    });

    await record('mutating', 'non-mutual media is denied (404)', async () => {
      const res = await pageB.request.get(storyA.mediaSrc);
      expectStatus(res, 404, 'non-mutual media');
      const body = await res.text();
      if (body !== 'not found') throw new Error(`unexpected body ${JSON.stringify(body)}`);
      return '404 "not found" for B reading A media before mutual';
    });

    await record('mutating', `A invites B by ${isDid(opts.inviteB) ? 'DID' : 'handle'}`, async () => {
      await pageA.goto('/profile', { waitUntil: 'domcontentloaded' });
      await pageA.locator('#invite-handle').fill(opts.inviteB.trim());
      await submitForm(pageA, pageA.getByRole('button', { name: 'Send invite' }), '/profile', timeoutMs);
      await pageA.getByRole('heading', { name: 'Pending invites', level: 2 }).waitFor({
        state: 'visible',
      });
      if ((await pageA.locator(`.person-row--pending .person__did[title="${bDid}"]`).count()) === 0) {
        throw new Error('B is not listed as a pending invite');
      }
      return 'pending invite visible in A outgoing list';
    });

    await record('mutating', 'B accepts; B roster includes A', async () => {
      await pageB.goto('/profile', { waitUntil: 'domcontentloaded' });
      const incoming = pageB
        .locator('.person-row--invite')
        .filter({ has: pageB.locator(`.person__handle[title="${aDid}"]`) });
      if ((await incoming.count()) === 0) throw new Error('A invite not in B incoming list');
      await submitForm(pageB, incoming.getByRole('button', { name: 'accept' }), '/profile', timeoutMs);
      await visible(pageB.locator(`.person-row--mutual .person__handle[title="${aDid}"]`));
      return 'B mutual row includes A';
    });

    await record('mutating', 'A next visit shows B mutual (queued half applied if any)', async () => {
      await pageA.goto('/profile', { waitUntil: 'domcontentloaded' });
      await visible(pageA.locator(`.person-row--mutual .person__handle[title="${bDid}"]`));
      return 'A mutual row includes B';
    });

    await record('mutating', 'mutual stories appear in both feeds', async () => {
      await pageA.goto('/stories', { waitUntil: 'domcontentloaded' });
      const textA = await pageA.locator('body').innerText();
      if (!textA.includes(captionB)) throw new Error('A feed does not show B story');
      await pageB.goto('/stories', { waitUntil: 'domcontentloaded' });
      const textB = await pageB.locator('body').innerText();
      if (!textB.includes(captionA)) throw new Error('B feed does not show A story');
      return 'A sees B story; B sees A story';
    });

    await record('mutating', 'mutual media loads through /media/...', async () => {
      const resA = await pageB.request.get(storyA.mediaSrc);
      expectStatus(resA, 200, 'B reads A media');
      const resB = await pageA.request.get(storyB.mediaSrc);
      expectStatus(resB, 200, 'A reads B media');
      const typeA = resA.headers()['content-type'] ?? '';
      const typeB = resB.headers()['content-type'] ?? '';
      if (!typeA.startsWith('image/') || !typeB.startsWith('image/')) {
        throw new Error(`unexpected media types ${typeA}, ${typeB}`);
      }
      return `A->B media 200 ${typeA}; B->A media 200 ${typeB}`;
    });

    await record('mutating', 'comment created and listed for the owner', async () => {
      await openStory(pageB, storyA.storyKey, timeoutMs);
      await pageB.locator('#comment-text').fill(commentText);
      await submitForm(
        pageB,
        pageB.locator('.expanded-slide--selected').getByRole('button', { name: 'Send comment' }),
        '/stories',
        timeoutMs,
      );
      await visible(
        pageB.locator('.expanded-slide--selected .stories-comments').getByText(commentText),
      );
      await openStory(pageA, storyA.storyKey, timeoutMs);
      await visible(
        pageA.locator('.expanded-slide--selected .stories-comments').getByText(commentText),
      );
      return 'B comment visible to both B and owner A';
    });

    await record('mutating', 'A unfriends B: own roster and feed clear, comment hidden', async () => {
      await pageA.goto('/profile', { waitUntil: 'domcontentloaded' });
      const row = pageA
        .locator('.person-row--mutual')
        .filter({ has: pageA.locator(`.person__handle[title="${bDid}"]`) });
      if ((await row.count()) === 0) throw new Error('B mutual row missing before unfriend');
      await submitForm(pageA, row.getByRole('button', { name: 'remove' }), '/profile', timeoutMs);
      if ((await pageA.locator(`.person-row--mutual .person__handle[title="${bDid}"]`).count()) > 0) {
        throw new Error('B still listed in A mutuals immediately after remove');
      }
      await pageA.goto('/stories', { waitUntil: 'domcontentloaded' });
      const feedA = await pageA.locator('body').innerText();
      if (feedA.includes(captionB)) throw new Error('A feed still shows B story after unfriend');
      await openStory(pageA, storyA.storyKey, timeoutMs);
      const comments = pageA.locator('.expanded-slide--selected .stories-comments');
      if ((await comments.getByText(commentText).count()) > 0) {
        throw new Error('B comment still listed on A story after unfriend');
      }
      return 'A roster cleared immediately; feed and comments hide B';
    });

    await record('mutating', 'B next visit clears roster and feed; media denied', async () => {
      await pageB.goto('/profile', { waitUntil: 'domcontentloaded' });
      if ((await pageB.locator(`.person-row--mutual .person__handle[title="${aDid}"]`).count()) > 0) {
        throw new Error('A still listed in B mutuals after next visit');
      }
      await pageB.goto('/stories', { waitUntil: 'domcontentloaded' });
      const feedB = await pageB.locator('body').innerText();
      if (feedB.includes(captionA)) throw new Error('B feed still shows A story after unfriend');
      const media = await pageB.request.get(storyA.mediaSrc);
      expectStatus(media, 404, 'non-mutual media after unfriend');
      return 'B roster/feed cleared; A media 404';
    });
  } finally {
    await pageA.close().catch(() => {});
    await pageB.close().catch(() => {});
  }
}

async function runAccountChecks(opts, record) {
  const hasA = existsSync(opts.stateA);
  const hasB = existsSync(opts.stateB);
  if (!hasA) {
    record('account', 'A signed-in checks', {
      status: 'SKIP',
      evidence: 'CHATMO_LIVE_STATE_A not found (capture with: pnpm live:state A)',
    });
  }
  if (!hasB) {
    record('account', 'B signed-in checks', {
      status: 'SKIP',
      evidence: 'CHATMO_LIVE_STATE_B not found (capture with: pnpm live:state B)',
    });
  }
  if (opts.mutating && (!hasA || !hasB)) {
    record('mutating', 'prerequisites', {
      status: 'FAIL',
      evidence: 'both storage states are required for --mutating',
    });
    return;
  }
  if (!hasA && !hasB) return;
  if (opts.baseUrl !== opts.origin) {
    record('account', 'signed-in browser checks', {
      status: 'SKIP',
      evidence: 'browser session cookies need CHATMO_LIVE_BASE_URL to equal the origin',
    });
    return;
  }
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    record('account', 'signed-in browser checks', {
      status: 'FAIL',
      evidence: 'playwright is not installed',
    });
    return;
  }
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      ...(process.env.CHROMIUM_BIN ? { executablePath: process.env.CHROMIUM_BIN } : {}),
      args: ['--ignore-certificate-errors'],
    });
  } catch (error) {
    record('account', 'signed-in browser launch', {
      status: 'FAIL',
      evidence: error instanceof Error ? error.message : String(error),
    });
    return;
  }
  try {
    const openContext = (statePath) =>
      browser.newContext({
        storageState: statePath,
        baseURL: opts.origin,
        ignoreHTTPSErrors: true,
      });
    const contextA = hasA ? await openContext(opts.stateA) : null;
    const contextB = hasB ? await openContext(opts.stateB) : null;
    try {
      if (contextA) await checkSignedInReadOnly(contextA, 'A', opts, record);
      if (contextB) await checkSignedInReadOnly(contextB, 'B', opts, record);
      if (opts.mutating && contextA && contextB) {
        await checkMutating(contextA, contextB, opts, record);
      }
    } finally {
      await contextA?.close().catch(() => {});
      await contextB?.close().catch(() => {});
    }
  } finally {
    await browser.close().catch(() => {});
  }
}

async function main() {
  let opts;
  try {
    opts = parseArgs();
  } catch (error) {
    console.error(`live-check: ${error instanceof Error ? error.message : error}`);
    console.error(usage());
    process.exitCode = 2;
    return;
  }
  if (opts.help) {
    console.log(usage());
    return;
  }

  const results = [];
  const record = (group, name, fnOrResult) => {
    if (typeof fnOrResult === 'object' && fnOrResult !== null) {
      results.push({ group, name, status: fnOrResult.status, evidence: fnOrResult.evidence });
      return Promise.resolve();
    }
    return (async () => {
      try {
        const outcome = await fnOrResult();
        if (outcome && typeof outcome === 'object') {
          results.push({ group, name, status: outcome.status, evidence: outcome.evidence });
        } else {
          results.push({ group, name, status: 'PASS', evidence: outcome ?? 'ok' });
        }
      } catch (error) {
        results.push({
          group,
          name,
          status: 'FAIL',
          evidence: error instanceof Error ? error.message : String(error),
        });
      }
    })();
  };

  console.log(
    `chatmo live check: origin=${opts.origin} base=${opts.baseUrl} mutating=${
      opts.mutating ? 'yes' : 'no (default read-only)'
    }`,
  );
  await checkPublic(opts, record);
  await runAccountChecks(opts, record);
  console.log(formatTable(results));
  const counts = statusCounts(results);
  console.log(
    `summary: ${counts.pass} passed, ${counts.fail} failed, ${counts.skip} skipped (no secrets were printed)`,
  );
  if (opts.mutating && counts.fail === 0) {
    console.log(
      'mutating note: the two uploaded stories remain until their 24h expiry; the comment record remains in A\'s space after unfriend but is no longer listed; unfriend removed both memberships/rosters.',
    );
  }
  if (counts.fail > 0) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main();
}
