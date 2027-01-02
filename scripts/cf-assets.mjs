#!/usr/bin/env node
// Build the Cloudflare Workers static-asset manifest from dist/client and deploy
// the chatmo-assets Worker, its assets and five routes idempotently.

import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCRIPT_NAME = 'chatmo-assets';
export const API_BASE = 'https://api.cloudflare.com/client/v4';
export const COMPATIBILITY_DATE = '2027-01-02';
export const ASSETS_CONFIG = Object.freeze({
  html_handling: 'none',
  not_found_handling: 'none',
  run_worker_first: true,
});

export const DEFAULT_DESIRED_ROUTES = Object.freeze(
  [
    'chatmo.space/_astro/*',
    'chatmo.space/fonts/*',
    'chatmo.space/icons/*',
    'chatmo.space/login/*',
    'chatmo.space/og.png',
  ].map((pattern) => Object.freeze({ pattern, script: SCRIPT_NAME })),
);

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const WORKER_PATH = join(REPO_ROOT, 'cloudflare', 'chatmo-assets-worker.mjs');
export const DIST_PATH = join(REPO_ROOT, 'dist', 'client');

const CONTENT_TYPES = Object.freeze({
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.map': 'application/json',
  '.jsonld': 'application/ld+json',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.xml': 'application/xml',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.gz': 'application/gzip',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
});

const USAGE = `Usage: node scripts/cf-assets.mjs [--dry-run]

Builds the asset manifest from dist/client and deploys the chatmo-assets Worker.
  --dry-run   print manifest summary and desired routes; no network requests`;

export function contentTypeForPath(path) {
  return CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
}

export function hashContent(bytes, extensionWithoutDot = '') {
  const base64 = Buffer.from(bytes).toString('base64');
  return createHash('sha256')
    .update(base64 + extensionWithoutDot)
    .digest('hex')
    .slice(0, 32);
}

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

async function walkFiles(directory, prefix = '') {
  const entries = await readdir(directory, { withFileTypes: true });
  entries.sort((left, right) => compareText(left.name, right.name));
  const files = [];
  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await walkFiles(fullPath, relativePath)));
    } else if (entry.isFile()) {
      files.push({ fullPath, relativePath });
    } else if (entry.isSymbolicLink()) {
      const target = await stat(fullPath).catch(() => null);
      if (target?.isFile()) files.push({ fullPath, relativePath });
    }
  }
  return files;
}

export async function buildManifest(distDir) {
  let rootStat;
  try {
    rootStat = await stat(distDir);
  } catch {
    throw new Error(`dist/client not found at ${distDir}; run pnpm build first`);
  }
  if (!rootStat.isDirectory()) {
    throw new Error(`dist/client is not a directory at ${distDir}`);
  }
  const records = (await walkFiles(distDir)).sort((left, right) =>
    compareText(left.relativePath, right.relativePath),
  );
  if (records.length === 0) {
    throw new Error(`dist/client is empty at ${distDir}; refusing to deploy`);
  }

  const manifestEntries = [];
  const files = new Map();
  const byHash = new Map();
  let totalBytes = 0;
  for (const { fullPath, relativePath } of records) {
    const bytes = await readFile(fullPath);
    const key = `/${relativePath.split('\\').join('/')}`;
    const extension = posix.extname(key).slice(1);
    const hash = hashContent(bytes, extension);
    const contentType = contentTypeForPath(key);
    const size = bytes.byteLength;
    totalBytes += size;
    manifestEntries.push([key, { hash, size }]);
    const record = {
      key,
      hash,
      size,
      bytes,
      base64: bytes.toString('base64'),
      contentType,
    };
    files.set(key, record);
    if (!byHash.has(hash)) byHash.set(hash, record);
  }

  return {
    manifest: Object.fromEntries(manifestEntries),
    files,
    byHash,
    count: files.size,
    totalBytes,
  };
}

export function requireConfig(env = process.env) {
  const names = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_ZONE_ID'];
  const missing = names.filter(
    (name) => typeof env[name] !== 'string' || env[name].trim() === '',
  );
  if (missing.length > 0) {
    throw new Error(`Missing required environment variable(s): ${missing.join(', ')}`);
  }
  return {
    token: env.CLOUDFLARE_API_TOKEN.trim(),
    accountId: env.CLOUDFLARE_ACCOUNT_ID.trim(),
    zoneId: env.CLOUDFLARE_ZONE_ID.trim(),
  };
}

export function sanitizeErrorMessage(message) {
  let text = String(message ?? '');
  text = text.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/giu, 'Bearer [redacted]');
  text = text.replace(/eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/gu, '[redacted]');
  text = text.replace(/[A-Za-z0-9+/_-]{64,}={0,2}/gu, '[redacted]');
  text = text.replace(/\s+/gu, ' ').trim();
  if (text.length > 500) text = `${text.slice(0, 500)}…`;
  return text;
}

function describeApiErrors(payload) {
  if (!payload || typeof payload !== 'object') return '';
  const errors = Array.isArray(payload.errors) ? payload.errors : [];
  return errors
    .map((error) => {
      if (!error || typeof error !== 'object') return '';
      const code = error.code === undefined ? '' : String(error.code);
      const message = typeof error.message === 'string' ? error.message : '';
      return [code, message].filter(Boolean).join(': ');
    })
    .filter(Boolean)
    .join('; ');
}

function cloudflareError(label, status, payload) {
  const detail = sanitizeErrorMessage(describeApiErrors(payload));
  return new Error(
    `Cloudflare ${label} failed (HTTP ${status})${detail ? `: ${detail}` : ''}`,
  );
}

async function readJsonQuietly(response) {
  let text = '';
  try {
    text = await response.text();
  } catch {
    return null;
  }
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function apiRequest(fetchImpl, url, init, label) {
  let response;
  try {
    response = await fetchImpl(url, init);
  } catch (error) {
    throw new Error(
      `Cloudflare ${label} request failed: ${sanitizeErrorMessage(error?.message ?? 'network error')}`,
    );
  }
  const payload = await readJsonQuietly(response);
  if (!response.ok || (payload && payload.success === false)) {
    throw cloudflareError(label, response.status, payload);
  }
  if (payload === null) {
    throw new Error(`Cloudflare ${label} returned a non-JSON response (HTTP ${response.status})`);
  }
  return payload;
}

export function planRoutes(existingRoutes, desiredRoutes = DEFAULT_DESIRED_ROUTES) {
  if (!Array.isArray(existingRoutes)) {
    throw new Error('Cloudflare routes response was not an array');
  }
  const desiredPatterns = new Set(desiredRoutes.map((route) => route.pattern));
  const byPattern = new Map();
  const untouched = [];
  for (const route of existingRoutes) {
    if (!route || typeof route.pattern !== 'string') continue;
    if (!desiredPatterns.has(route.pattern)) {
      untouched.push(route);
      continue;
    }
    const matches = byPattern.get(route.pattern) ?? [];
    matches.push(route);
    byPattern.set(route.pattern, matches);
  }

  const creates = [];
  const updates = [];
  const ok = [];
  const conflicts = [];
  for (const target of desiredRoutes) {
    const matches = byPattern.get(target.pattern) ?? [];
    if (matches.length > 1) {
      conflicts.push({
        pattern: target.pattern,
        reason: 'duplicate route records',
        script: null,
      });
      continue;
    }
    if (matches.length === 0) {
      creates.push({ ...target });
      continue;
    }
    const existing = matches[0];
    const existingScript = existing.script ?? existing.script_name ?? null;
    if (existingScript && existingScript !== target.script) {
      conflicts.push({
        pattern: target.pattern,
        reason: 'owned by another script',
        script: existingScript,
      });
      continue;
    }
    if (!existingScript) {
      updates.push({ id: existing.id ?? null, existing, target: { ...target } });
      continue;
    }
    const needsUpdate = Object.keys(target).some(
      (key) => key !== 'pattern' && target[key] !== existing[key],
    );
    if (needsUpdate) {
      updates.push({ id: existing.id ?? null, existing, target: { ...target } });
    } else {
      ok.push({ pattern: target.pattern, id: existing.id ?? null, script: existingScript });
    }
  }
  return { creates, updates, ok, conflicts, untouched };
}

function formatConflicts(conflicts) {
  return conflicts
    .map((conflict) => {
      const owner = conflict.script ? `: ${conflict.script}` : '';
      return `${conflict.pattern} (${conflict.reason}${owner})`;
    })
    .join('; ');
}

export function buildWorkerMetadata(completionToken) {
  return {
    main_module: 'worker.mjs',
    compatibility_date: COMPATIBILITY_DATE,
    compatibility_flags: [],
    bindings: [{ type: 'assets', name: 'ASSETS' }],
    assets: {
      jwt: completionToken,
      config: { ...ASSETS_CONFIG },
    },
  };
}

async function fetchRoutes(fetchImpl, config) {
  const routes = [];
  let page = 1;
  while (true) {
    if (page > 100) throw new Error('Cloudflare route listing exceeded 100 pages');
    const url =
      `${API_BASE}/zones/${encodeURIComponent(config.zoneId)}/workers/routes` +
      `?page=${page}&per_page=100`;
    const payload = await apiRequest(
      fetchImpl,
      url,
      { method: 'GET', headers: { Authorization: `Bearer ${config.token}` } },
      'list routes',
    );
    if (!Array.isArray(payload.result)) {
      throw new Error('Cloudflare list routes response did not include a route array');
    }
    routes.push(...payload.result);
    const totalPages = payload.result_info?.total_pages;
    if (typeof totalPages === 'number') {
      if (page >= totalPages) break;
      page += 1;
      continue;
    }
    if (payload.result.length < 100) break;
    page += 1;
  }
  return routes;
}

async function uploadAssets({ config, manifestData, fetchImpl, log }) {
  const sessionPayload = await apiRequest(
    fetchImpl,
    `${API_BASE}/accounts/${encodeURIComponent(config.accountId)}/workers/scripts/${SCRIPT_NAME}/assets-upload-session`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ manifest: manifestData.manifest }),
    },
    'create assets upload session',
  );
  const session = sessionPayload.result;
  if (!session || typeof session.jwt !== 'string' || session.jwt === '') {
    throw new Error('Cloudflare upload session response did not include a session token');
  }
  const buckets = Array.isArray(session.buckets) ? session.buckets : [];
  let completionToken = session.jwt;
  for (let index = 0; index < buckets.length; index += 1) {
    const bucket = buckets[index];
    if (!Array.isArray(bucket)) {
      throw new Error('Cloudflare upload session returned a malformed asset bucket');
    }
    const form = new FormData();
    for (const hash of bucket) {
      const entry = manifestData.byHash.get(hash);
      if (!entry) {
        throw new Error(`Cloudflare upload session referenced an unknown asset hash: ${String(hash)}`);
      }
      const blob = new Blob([entry.base64], { type: entry.contentType });
      form.append(hash, blob, hash);
    }
    const isFinal = index === buckets.length - 1;
    const uploadUrl = `${API_BASE}/accounts/${encodeURIComponent(config.accountId)}/workers/assets/upload?base64=true`;
    let response;
    try {
      response = await fetchImpl(uploadUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.jwt}` },
        body: form,
      });
    } catch (error) {
      throw new Error(
        `Cloudflare asset upload failed: ${sanitizeErrorMessage(error?.message ?? 'network error')}`,
      );
    }
    const payload = await readJsonQuietly(response);
    const expectedStatus = isFinal ? 201 : 202;
    if (
      !response.ok ||
      (payload && payload.success === false) ||
      response.status !== expectedStatus
    ) {
      throw cloudflareError(`asset upload (bucket ${index + 1}/${buckets.length})`, response.status, payload);
    }
    if (isFinal) {
      const token = payload?.result?.jwt;
      if (typeof token !== 'string' || token === '') {
        throw new Error('Cloudflare asset upload did not return a completion token');
      }
      completionToken = token;
    }
    if (buckets.length > 1) {
      log(`Uploaded asset bucket ${index + 1}/${buckets.length}`);
    }
  }
  return completionToken;
}

async function uploadWorker({ config, workerSource, completionToken, fetchImpl }) {
  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(buildWorkerMetadata(completionToken))], {
      type: 'application/json',
    }),
  );
  form.append(
    'worker.mjs',
    new Blob([workerSource], { type: 'application/javascript+module' }),
    'worker.mjs',
  );
  await apiRequest(
    fetchImpl,
    `${API_BASE}/accounts/${encodeURIComponent(config.accountId)}/workers/scripts/${SCRIPT_NAME}`,
    {
      method: 'PUT',
      headers: { Authorization: `Bearer ${config.token}` },
      body: form,
    },
    'upload worker script',
  );
}

async function applyRoutes({ config, plan, fetchImpl }) {
  const headers = {
    Authorization: `Bearer ${config.token}`,
    'Content-Type': 'application/json',
  };
  for (const update of plan.updates) {
    if (!update.id) {
      throw new Error(`Cannot update route ${update.target.pattern}: missing route id`);
    }
    await apiRequest(
      fetchImpl,
      `${API_BASE}/zones/${encodeURIComponent(config.zoneId)}/workers/routes/${encodeURIComponent(update.id)}`,
      {
        method: 'PUT',
        headers,
        body: JSON.stringify(update.target),
      },
      `update route ${update.target.pattern}`,
    );
  }
  for (const create of plan.creates) {
    await apiRequest(
      fetchImpl,
      `${API_BASE}/zones/${encodeURIComponent(config.zoneId)}/workers/routes`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(create),
      },
      `create route ${create.pattern}`,
    );
  }
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export async function dryRun({
  distDir = DIST_PATH,
  desiredRoutes = DEFAULT_DESIRED_ROUTES,
  log = console.log,
} = {}) {
  const manifestData = await buildManifest(distDir);
  const extensions = new Map();
  for (const record of manifestData.files.values()) {
    const extension = posix.extname(record.key) || '(none)';
    const current = extensions.get(extension) ?? { count: 0, bytes: 0 };
    current.count += 1;
    current.bytes += record.size;
    extensions.set(extension, current);
  }
  const extensionSummary = [...extensions.entries()]
    .sort(([left], [right]) => compareText(left, right))
    .map(([extension, value]) => `${extension}=${value.count}`)
    .join(', ');
  log('Dry run (offline): no Cloudflare requests will be made.');
  log(`Assets from dist/client: ${manifestData.count} file(s), ${formatBytes(manifestData.totalBytes)}`);
  log(`Extensions: ${extensionSummary}`);
  log(`Desired routes (${desiredRoutes.length}):`);
  for (const route of desiredRoutes) {
    log(`  ${route.pattern} -> ${route.script}`);
  }
  return {
    assetCount: manifestData.count,
    totalBytes: manifestData.totalBytes,
    manifest: manifestData.manifest,
    desiredRoutes,
  };
}

export async function runDeploy({
  env = process.env,
  distDir = DIST_PATH,
  workerPath = WORKER_PATH,
  workerSource,
  fetchImpl = globalThis.fetch,
  desiredRoutes = DEFAULT_DESIRED_ROUTES,
  log = console.log,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch is not available; Node 24 is required');
  }
  const config = requireConfig(env);
  const manifestData = await buildManifest(distDir);
  const source = workerSource ?? (await readFile(workerPath));

  const existingRoutes = await fetchRoutes(fetchImpl, config);
  const plan = planRoutes(existingRoutes, desiredRoutes);
  if (plan.conflicts.length > 0) {
    throw new Error(
      `Route preflight failed; no Cloudflare changes were made: ${formatConflicts(plan.conflicts)}`,
    );
  }
  log(`Manifest: ${manifestData.count} asset(s), ${formatBytes(manifestData.totalBytes)}`);
  log(
    `Routes preflight: ${plan.ok.length} unchanged, ${plan.creates.length} to create, ` +
      `${plan.updates.length} to update, ${plan.untouched.length} unrelated untouched`,
  );

  const completionToken = await uploadAssets({ config, manifestData, fetchImpl, log });
  log(`Uploaded ${manifestData.count} asset(s)`);
  await uploadWorker({ config, workerSource: source, completionToken, fetchImpl });
  log(`Uploaded Worker script ${SCRIPT_NAME}`);
  await applyRoutes({ config, plan, fetchImpl });
  log(
    `Routes: ${plan.creates.length} created, ${plan.updates.length} updated, ` +
      `${plan.ok.length} unchanged`,
  );
  return {
    assetCount: manifestData.count,
    totalBytes: manifestData.totalBytes,
    routes: {
      created: plan.creates.length,
      updated: plan.updates.length,
      unchanged: plan.ok.length,
      untouched: plan.untouched.length,
    },
    plan,
  };
}

export function parseArgs(argv) {
  const options = { dryRun: false, help: false };
  for (const argument of argv) {
    if (argument === '--dry-run') options.dryRun = true;
    else if (argument === '--help' || argument === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${argument}`);
  }
  return options;
}

export async function runCli({
  args = process.argv.slice(2),
  env = process.env,
  fetchImpl = globalThis.fetch,
  root = REPO_ROOT,
  log = console.log,
} = {}) {
  const options = parseArgs(args);
  if (options.help) {
    log(USAGE);
    return null;
  }
  const distDir = join(root, 'dist', 'client');
  if (options.dryRun) {
    return dryRun({ distDir, log });
  }
  requireConfig(env);
  return runDeploy({
    env,
    distDir,
    workerPath: join(root, 'cloudflare', 'chatmo-assets-worker.mjs'),
    fetchImpl,
    log,
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch((error) => {
    console.error(`cf-assets: ${sanitizeErrorMessage(error?.message ?? error)}`);
    process.exitCode = 1;
  });
}
