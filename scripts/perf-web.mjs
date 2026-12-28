// Manual, read-only web responsiveness harness for issue #154. The runner is a
// Node/Playwright tool, not bundled into Astro; traces and reports stay ignored
// under test-results/perf/ and contain route shapes plus aggregate counters only.
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { get as httpsGet } from 'node:https';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';
import {
  dominantDelay,
  fixtureRuns,
  formatMarkdownReport,
  normalizePerfUrl,
  performanceDocumentTiming,
  parsePerfArgs,
  perfUsage,
  sanitizeReport,
} from './performance/core.mjs';

const ROOT = new URL('../', import.meta.url).pathname.replace(/\/$/, '');
const OUTPUT_ROOT = join(ROOT, 'test-results', 'perf');
const REQUEST_HEADER = 'x-chatmo-perf-req';
const TIMEOUT_MS = Number(process.env.CHATMO_PERF_TIMEOUT_MS ?? 45_000);
const START_TIMEOUT_MS = 120_000;
// Nix creates very long TMPDIR names; Chromium's Unix singleton socket exceeds
// its path limit before the browser can start. Keep the process temporary dir
// short for this manual harness (the project e2e acceptance does the same with
// TMPDIR=/tmp).
if ((process.env.TMPDIR ?? '').length > 40) process.env.TMPDIR = '/tmp';

function safeFailure(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message
    .replace(/did:[a-z0-9]+:[A-Za-z0-9._:%-]+/gi, ':did')
    .replace(/baf[a-z0-9]{10,}/gi, ':cid')
    .replace(/https?:\/\/[^\s]+/gi, ':origin')
    .slice(0, 500);
}

function randomRequestId() {
  return `perf-${Date.now().toString(36)}-${crypto.randomUUID().replaceAll('-', '').slice(0, 18)}`;
}

function commitId() {
  const result = spawnSync('jj', ['log', '-r', '@', '--no-graph', '-T', 'commit_id.short()'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (result.status === 0 && result.stdout.trim()) return result.stdout.trim();
  const git = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  return git.status === 0 ? git.stdout.trim() : 'unknown';
}

function statePathForA(env = process.env) {
  if (env.CHATMO_LIVE_STATE_A) return env.CHATMO_LIVE_STATE_A;
  const configHome = env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return join(configHome, 'chatmo', 'live-state-a.json');
}

async function developmentCa(env = process.env) {
  const path = env.CHATMO_DEV_CA || env.NODE_EXTRA_CA_CERTS;
  if (!path) {
    throw new Error('local mode requires CHATMO_DEV_CA or NODE_EXTRA_CA_CERTS to point to the mkcert root CA');
  }
  try {
    return { path, contents: await readFile(path) };
  } catch (error) {
    throw new Error(`local mode could not read the mkcert root CA at ${path}: ${safeFailure(error)}`);
  }
}

function browserLaunchOptions() {
  return {
    headless: true,
    ...(process.env.CHROMIUM_BIN ? { executablePath: process.env.CHROMIUM_BIN } : {}),
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  };
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function spawnChild(command, args, env = process.env) {
  const child = spawn(command, args, {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stdout.on('data', () => {});
  child.stderr.on('data', (chunk) => {
    stderr = `${stderr}${chunk.toString()}`.slice(-16_384);
  });
  child.stderrText = () => stderr;
  return child;
}

function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  child.kill('SIGTERM');
  return Promise.race([
    new Promise((resolve) => child.once('exit', () => resolve())),
    sleep(3_000).then(() => {
      if (child.exitCode === null) child.kill('SIGKILL');
    }),
  ]);
}

async function waitForHttp(url, secure = false) {
  const deadline = Date.now() + START_TIMEOUT_MS;
  const target = new URL(url);
  const ca = secure ? (await developmentCa()).contents : undefined;
  while (Date.now() < deadline) {
    try {
      if (secure) {
        await new Promise((resolve, reject) => {
          const request = httpsGet(
            target,
            { ca: ca, servername: target.hostname },
            (response) => {
              response.resume();
              response.once('end', resolve);
            },
          );
          request.setTimeout(2_000, () => request.destroy(new Error('timeout')));
          request.once('error', reject);
        });
      } else {
        const response = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(2_000) });
        if (response.status <= 0) throw new Error('no HTTP status');
      }
      return;
    } catch {
      await sleep(250);
    }
  }
  throw new Error(`server did not become ready (${safeFailure(secure ? target.pathname : 'local')})`);
}

async function waitForJsonLine(child) {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const onData = (chunk) => {
      buffer += chunk.toString();
      const line = buffer.split('\n').find((candidate) => candidate.startsWith('{'));
      if (!line) return;
      try {
        cleanup();
        resolve(JSON.parse(line));
      } catch (error) {
        cleanup();
        reject(error);
      }
    };
    const onExit = (code) => {
      cleanup();
      reject(new Error(`fixture process exited before ready (${code ?? 'signal'})`));
    };
    const cleanup = () => {
      child.stdout.off('data', onData);
      child.off('exit', onExit);
    };
    child.stdout.on('data', onData);
    child.once('exit', onExit);
    if (child.exitCode !== null) onExit(child.exitCode);
  });
}

async function runToExit(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: ROOT, env, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr = `${stderr}${chunk.toString()}`.slice(-8_192);
    });
    child.once('error', reject);
    child.once('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`setup command failed (${code ?? 'signal'})${stderr ? ': setup output withheld' : ''}`));
    });
  });
}

async function startAstro({ mode, origin, port, fixture, traceFile, dataDir }) {
  const env = { ...process.env };
  delete env.CHATMO_DATA;
  delete env.CHATMO_DEV_PLC_URL;
  delete env.CHATMO_DEV_CERT_DIR;
  delete env.CHATMO_DEV_CA;
  delete env.NODE_EXTRA_CA_CERTS;
  if (mode === 'fake') {
    env.CHATMO_DATA = 'fake';
  } else {
    const caPath = (await developmentCa()).path;
    env.CHATMO_DEV_PLC_URL = fixture.plc;
    env.CHATMO_DEV_CERT_DIR = process.env.CHATMO_DEV_CERT_DIR;
    env.CHATMO_DEV_CA = caPath;
    env.NODE_EXTRA_CA_CERTS = caPath;
  }
  env.CHATMO_ORIGIN = origin;
  env.CHATMO_DATA_DIR = dataDir;
  env.CHATMO_PERF_TRACE = '1';
  env.CHATMO_PERF_TRACE_FILE = traceFile;
  const args = ['exec', 'astro', 'dev', '--ignore-lock'];
  if (mode === 'fake') args.push('--host', '127.0.0.1', '--port', String(port));
  const child = spawnChild('pnpm', args, env);
  await waitForHttp(origin, mode === 'local');
  return child;
}

async function installPerfRuntime(page) {
  await page.addInitScript(() => {
    const lifecycle = [
      'astro:before-preparation',
      'astro:after-preparation',
      'astro:before-swap',
      'astro:after-swap',
      'astro:page-load',
    ];
    const win = window;
    const runtime = (win.__chatmoPerfRuntime ??= {
      phaseStart: performance.now(),
      selector: '',
      events: {},
      ackMs: null,
      contentReadyMs: null,
      observer: null,
    });
    function record(name) {
      const elapsed = Math.max(0, performance.now() - runtime.phaseStart);
      runtime.events[name] ??= [];
      runtime.events[name].push(elapsed);
    }
    function inspect() {
      if (!runtime.selector) {
        const path = location.pathname;
        if (path === '/stories') {
          runtime.selector = location.search.includes('story=')
            ? '.expanded-carousel'
            : '[data-stories-stage]';
        } else if (path === '/messages') runtime.selector = '[data-messages-stage]';
        else if (path.startsWith('/messages/')) runtime.selector = '[data-thread-stage]';
        else if (path === '/profile') runtime.selector = '.friends-layout';
        else if (path === '/profile/home') runtime.selector = '.home-editor-stage';
        else if (path.startsWith('/home/')) runtime.selector = '[data-home-stage]';
        else runtime.selector = '#main';
      }
      if (runtime.ackMs === null && document.querySelector('#main[aria-busy="true"]')) {
        runtime.ackMs = Math.max(0, performance.now() - runtime.phaseStart);
      }
      if (
        runtime.contentReadyMs === null &&
        runtime.selector &&
        document.querySelector(runtime.selector)
      ) {
        runtime.contentReadyMs = Math.max(0, performance.now() - runtime.phaseStart);
      }
    }
    for (const name of lifecycle) document.addEventListener(name, () => record(name));
    runtime.observer ??= new MutationObserver(inspect);
    const begin = () => {
      runtime.observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['aria-busy'],
      });
      inspect();
    };
    if (document.documentElement) begin();
    else document.addEventListener('DOMContentLoaded', begin, { once: true });
  });
}

function markerFor(path) {
  const pathname = new URL(path, 'https://performance.invalid').pathname;
  if (pathname === '/stories') return new URL(path, 'https://performance.invalid').searchParams.has('story')
    ? '.expanded-carousel'
    : '[data-stories-stage]';
  if (pathname === '/messages') return '[data-messages-stage]';
  if (pathname.startsWith('/messages/')) return '[data-thread-stage]';
  if (pathname === '/profile') return '.friends-layout';
  if (pathname === '/profile/home') return '.home-editor-stage';
  if (pathname.startsWith('/home/')) return '[data-home-stage]';
  return '#main';
}

async function resetBrowserMeasure(page, path) {
  await page.evaluate(({ selector }) => {
    const runtime = window.__chatmoPerfRuntime;
    if (!runtime) throw new Error('performance runtime missing');
    runtime.phaseStart = performance.now();
    runtime.selector = selector;
    runtime.events = {};
    runtime.ackMs = null;
    runtime.contentReadyMs = null;
  }, { selector: markerFor(path) });
}

async function browserMetrics(page, kind, routePath) {
  const metrics = await page.evaluate(({ navigationKind, path }) => {
    const runtime = window.__chatmoPerfRuntime;
    const navigation = performance.getEntriesByType('navigation').at(-1);
    const phaseStart = runtime?.phaseStart ?? 0;
    const resourceEntries = performance.getEntriesByType('resource')
      .filter((entry) => navigationKind === 'hard' || entry.startTime >= phaseStart);
    const firstAstro = Object.fromEntries(
      Object.entries(runtime?.events ?? {}).map(([name, values]) => [name, values[0] ?? null]),
    );
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null;
    const routeUrl = new URL(path, location.href);
    const softEntry = navigationKind === 'soft'
      ? resourceEntries
          .filter((entry) => {
            const entryUrl = new URL(entry.name, location.href);
            if (entryUrl.pathname !== routeUrl.pathname) return false;
            return [...routeUrl.searchParams.keys()].every(
              (key) => entryUrl.searchParams.has(key) &&
                entryUrl.searchParams.get(key) === routeUrl.searchParams.get(key),
            );
          })
          .at(-1)
      : null;
    const resources = resourceEntries
      .filter((entry) => navigationKind !== 'soft' || entry !== softEntry)
      .map((entry) => ({
        kind: entry.initiatorType || 'other',
        durationMs: entry.duration,
        bytes: entry.transferSize || entry.encodedBodySize || 0,
      }));
    const byType = {};
    for (const resource of resources) {
      const aggregate = (byType[resource.kind] ??= { count: 0, durationMs: 0, bytes: 0 });
      aggregate.count += 1;
      aggregate.durationMs += resource.durationMs;
      aggregate.bytes += resource.bytes;
    }
    const contentReadyMs = runtime?.contentReadyMs ?? (
      runtime?.selector && document.querySelector(runtime.selector)
        ? Math.max(0, performance.now() - phaseStart)
        : null
    );
    return {
      astro: {
        'before-preparation': firstAstro['astro:before-preparation'] ?? null,
        'after-preparation': firstAstro['astro:after-preparation'] ?? null,
        'before-swap': firstAstro['astro:before-swap'] ?? null,
        'after-swap': firstAstro['astro:after-swap'] ?? null,
        'page-load': firstAstro['astro:page-load'] ?? null,
      },
      acknowledgementMs: runtime?.ackMs ?? null,
      contentReadyMs,
      document: {
        hard: navigation ? {
          responseStart: Math.max(0, navigation.responseStart - navigation.requestStart),
          responseEnd: Math.max(0, navigation.responseEnd - navigation.requestStart),
          encodedBodySize: navigation.encodedBodySize,
          transferSize: navigation.transferSize,
          domContentLoadedEventEnd: navigation.domContentLoadedEventEnd,
          loadEventEnd: navigation.loadEventEnd,
        } : null,
        fcpMs: fcp,
        soft: softEntry ? {
          ttfbMs: Math.max(0, softEntry.responseStart - softEntry.startTime),
          durationMs: Math.max(0, softEntry.responseEnd - softEntry.startTime),
          bytes: softEntry.transferSize || softEntry.encodedBodySize || 0,
        } : null,
      },
      assets: {
        count: resources.length,
        durationMs: resources.reduce((total, entry) => total + entry.durationMs, 0),
        criticalMs: resources.reduce((maximum, entry) => Math.max(maximum, entry.durationMs), 0),
        bytes: resources.reduce((total, entry) => total + entry.bytes, 0),
        byType,
      },
    };
  }, { navigationKind: kind, path: routePath });
  metrics.document = performanceDocumentTiming({
    kind,
    soft: metrics.document.soft,
    hard: metrics.document.hard,
    fcpMs: metrics.document.fcpMs,
  });
  return metrics;
}
async function traceForRequest(traceFile, req, path, method = 'GET') {
  if (!traceFile || !existsSync(traceFile)) return null;
  const wanted = normalizePerfUrl(path);
  const deadline = Date.now() + 2_000;
  while (Date.now() < deadline) {
    const lines = (await readFile(traceFile, 'utf8')).trim().split('\n').filter(Boolean);
    const records = lines.flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
    const record = records
      .filter((item) => item.req === req && item.method === method && item.route === wanted)
      .at(-1);
    if (record) return record;
    await sleep(25);
  }
  return null;
}

function categoryForSample(sample) {
  const trace = sample.server;
  const externalMs = trace
    ? Object.entries(trace.spans ?? {})
        .filter(([name]) => name.startsWith('external.'))
        .reduce((total, [, span]) => total + (span.totalMs ?? 0), 0)
    : 0;
  const requestMs = trace?.requestMs ?? 0;
  const routerMs = Math.max(
    0,
    (sample.browser?.astro?.['page-load'] ?? 0) - (sample.document?.durationMs ?? 0),
  );
  return dominantDelay({
    browserMs: sample.navigation === 'soft' ? routerMs : Math.max(0, (sample.totalMs ?? 0) - requestMs),
    assetsMs: sample.assets?.criticalMs ?? sample.assets?.durationMs ?? 0,
    serverLocalMs: Math.max(0, requestMs - externalMs),
    externalMs,
    mutationMs: sample.mutation?.totalMs ?? 0,
  });
}

async function waitForContent(page, path) {
  await page.locator(markerFor(path)).first().waitFor({ state: 'attached', timeout: TIMEOUT_MS });
}

async function measureNavigation(page, path, { kind, traceFile, state, processState }) {
  const req = randomRequestId();
  await page.setExtraHTTPHeaders({ [REQUEST_HEADER]: req });
  const started = performance.now();
  let response;
  let actionMs = 0;
  if (kind === 'hard') {
    response = await page.goto(path, { waitUntil: 'commit', timeout: TIMEOUT_MS });
    actionMs = performance.now() - started;
  } else {
    await resetBrowserMeasure(page, path);
    const target = new URL(path, page.url());
    const clickStart = performance.now();
    const existingTarget = page.locator(`a[href="${path}"]`).first();
    if (await existingTarget.count() && await existingTarget.isVisible()) {
      await existingTarget.click();
    } else {
      await page.evaluate((href) => {
        const anchor = document.createElement('a');
        anchor.href = href;
        anchor.dataset.perfNav = '';
        anchor.textContent = 'measure';
        anchor.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;z-index:2147483647';
        document.body.append(anchor);
      }, path);
      await page.locator('[data-perf-nav]').click({ force: true });
    }
    actionMs = performance.now() - clickStart;
    try {
      await page.waitForURL(
        (url) => url.pathname === target.pathname &&
          [...target.searchParams.keys()].every(
            (key) => url.searchParams.has(key) &&
              url.searchParams.get(key) === target.searchParams.get(key),
          ),
        { timeout: TIMEOUT_MS },
      );
    } catch (error) {
      throw new Error(`soft navigation did not reach ${normalizePerfUrl(path)}: ${safeFailure(error)}`);
    }
    await page.waitForFunction(
      () => window.__chatmoPerfRuntime?.events?.['astro:page-load']?.length > 0,
      { timeout: TIMEOUT_MS },
    );
  }
  if (kind === 'hard') {
    if (!response) throw new Error('navigation produced no document response');
    await response.finished();
    await page.waitForLoadState('load', { timeout: TIMEOUT_MS });
  }
  await waitForContent(page, path);
  await page.waitForTimeout(20);
  const totalMs = performance.now() - started;
  const browser = await browserMetrics(page, kind, path);
  const trace = await traceForRequest(traceFile, req, path);
  const sample = {
    state,
    processState,
    navigation: kind,
    route: normalizePerfUrl(page.url()),
    totalMs: Math.round(totalMs * 100) / 100,
    actionMs: Math.round(actionMs * 100) / 100,
    document: browser.document,
    browser: {
      astro: browser.astro,
      acknowledgementMs: browser.acknowledgementMs,
      contentReadyMs: browser.contentReadyMs,
    },
    assets: browser.assets,
    server: trace,
  };
  sample.dominant = categoryForSample(sample);
  return sample;
}

function storyPath(repo, rkey) {
  const anchor = `${repo}-${rkey}`.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return `/stories?story=${encodeURIComponent(`${repo}/${rkey}`)}&carousel=1#story-slide-${anchor}`;
}

async function discoverTargets(page, fixture) {
  await page.goto('/stories', { waitUntil: 'domcontentloaded', timeout: TIMEOUT_MS });
  await waitForContent(page, '/stories');
  const storyHref = await page.locator('a.story-card').first().getAttribute('href').catch(() => null);
  await page.goto('/messages', { waitUntil: 'domcontentloaded', timeout: TIMEOUT_MS });
  await waitForContent(page, '/messages');
  const threadHref = await page.locator('a[href^="/messages/"]').first().getAttribute('href').catch(() => null);
  const homeHref = fixture.homeDid ? `/home/${fixture.homeDid}` : null;
  return {
    stories: '/stories',
    story: storyHref,
    messages: '/messages',
    thread: threadHref,
    profile: '/profile',
    builder: '/profile/home',
    home: homeHref,
  };
}

function scenarioKey(path) {
  const url = new URL(path, 'https://performance.invalid');
  if (url.pathname === '/stories' && url.searchParams.has('story')) return '/stories?story=:redacted&carousel=1';
  return normalizePerfUrl(path);
}

async function runRouteMatrix({ browser, baseURL, storageState, fixtureLabel, fixtureState, samples, targets, traceFile, prepareSample }) {
  const { routes, runs } = fixtureRuns({ samples, targets });
  const grouped = new Map();
  for (const run of runs) {
    for (const route of routes) {
      if (prepareSample) await prepareSample({ state: run.state, route });
      const warmupPath = routes.find((candidate) => candidate.path !== route.path)?.path ?? routes[0].path;
      if (run.warmup && run.warmupScope === 'separate-browser-context') {
        const warmupContext = await browser.newContext({
          baseURL,
          ...(storageState ? { storageState } : {}),
        });
        const warmupPage = await warmupContext.newPage();
        warmupPage.setDefaultTimeout(TIMEOUT_MS);
        await warmupPage.goto(warmupPath, { waitUntil: 'domcontentloaded', timeout: TIMEOUT_MS });
        await waitForContent(warmupPage, warmupPath);
        await warmupPage.waitForLoadState('load', { timeout: TIMEOUT_MS });
        await warmupContext.close();
      }
      const processState = {
        browser: run.state === 'warm-browser-warm-bff'
          ? 'warm browser context/modules retained after excluded warm-up'
          : run.state === 'cold-browser-warm-bff'
            ? 'fresh browser context with cold HTTP/module cache after separate BFF warm-up'
            : 'fresh browser context with cold HTTP/module cache',
        bff: run.state === 'cold-browser-cold-bff'
          ? 'freshly restarted BFF before this sample'
          : run.state === 'cold-browser-warm-bff'
            ? 'BFF warmed by load in a separate disposable browser context'
            : 'BFF warmed by excluded load in the measurement browser context',
        pds: fixtureState.pds,
        fixture: fixtureState.fixture,
      };
      const context = await browser.newContext({
        baseURL,
        ...(storageState ? { storageState } : {}),
      });
      const page = await context.newPage();
      page.setDefaultTimeout(TIMEOUT_MS);
      await installPerfRuntime(page);
      if (run.warmup && run.warmupScope === 'measurement-browser-context') {
        await page.goto(warmupPath, { waitUntil: 'domcontentloaded', timeout: TIMEOUT_MS });
        await waitForContent(page, warmupPath);
        await page.waitForLoadState('load', { timeout: TIMEOUT_MS });
        await page.waitForTimeout(20);
      }
      const sample = await measureNavigation(page, route.path, {
        kind: run.kind,
        traceFile,
        state: run.state,
        processState,
      });
      const key = `${run.state}\0${scenarioKey(route.path)}`;
      const existing = grouped.get(key) ?? {
        route: scenarioKey(route.path),
        state: run.state,
        fixture: fixtureLabel,
        processState: fixtureState,
        samples: [],
      };
      existing.samples.push(sample);
      grouped.set(key, existing);
      await context.close();
    }
  }
  return [...grouped.values()].map((scenario) => ({
    ...scenario,
    dominant: dominantDelay({
      browserMs: percentileTotal(scenario.samples, (sample) => sample.navigation === 'soft'
        ? sample.browser.astro['page-load'] ?? 0
        : Math.max(0, sample.totalMs - (sample.server?.requestMs ?? 0))),
      assetsMs: percentileTotal(scenario.samples, (sample) => sample.assets.criticalMs ?? sample.assets.durationMs),
      serverLocalMs: percentileTotal(scenario.samples, (sample) =>
        Math.max(0, (sample.server?.requestMs ?? 0) - externalTime(sample.server))),
      externalMs: percentileTotal(scenario.samples, (sample) => externalTime(sample.server)),
      mutationMs: 0,
    }),
  }));
}

function externalTime(trace) {
  const total = Object.entries(trace?.spans ?? {})
    .filter(([name]) => name.startsWith('external.'))
    .reduce((sum, [, value]) => sum + (value.totalMs ?? 0), 0);
  return Math.min(total, trace?.requestMs ?? total);
}

function percentileTotal(samples, select) {
  const values = samples.map(select).filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (values.length === 0) return 0;
  return values[Math.max(0, Math.ceil(values.length / 2) - 1)] ?? 0;
}

async function measureMutation(page, threadPath, traceFile) {
  const req = randomRequestId();
  await page.setExtraHTTPHeaders({ [REQUEST_HEADER]: req });
  await page.goto(threadPath, { waitUntil: 'domcontentloaded', timeout: TIMEOUT_MS });
  await waitForContent(page, threadPath);
  const chain = [];
  const capture = (response) => {
    const request = response.request();
    if (request.method() !== 'POST' && request.resourceType() !== 'document') return;
    const started = response.request().timing().startTime;
    const timing = response.request().timing();
    const finished = Number.isFinite(timing.responseEnd) ? timing.responseEnd : started;
    chain.push({
      method: request.method(),
      route: normalizePerfUrl(response.url()),
      status: response.status(),
      durationMs: Math.max(0, finished - started),
    });
  };
  page.on('response', capture);
  const messageText = `performance sample ${Date.now().toString(36)}`;
  await page.locator('#message-text').fill(messageText);
  const started = performance.now();
  await page.locator('button[aria-label="Send message"]').click();
  await page.getByText(messageText, { exact: true }).waitFor({ state: 'visible', timeout: TIMEOUT_MS });
  await page.waitForLoadState('domcontentloaded');
  await waitForContent(page, threadPath);
  await page.waitForTimeout(20);
  const totalMs = performance.now() - started;
  page.off('response', capture);
  const serverPost = await traceForRequest(traceFile, req, threadPath, 'POST');
  const serverReread = await traceForRequest(traceFile, req, threadPath, 'GET');
  return {
    state: 'isolated-after-reads',
    route: normalizePerfUrl(threadPath),
    totalMs: Math.round(totalMs * 100) / 100,
    navigation: 'post-redirect-reread',
    mutation: {
      totalMs: Math.round(totalMs * 100) / 100,
      chain,
    },
    server: { post: serverPost, reread: serverReread },
    dominant: { category: 'post-redirect-reread', totalMs: Math.round(totalMs * 100) / 100 },
  };
}

async function signIn(page, member) {
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: TIMEOUT_MS });
  await page.locator('input[name=handle]').fill(member.did);
  await page.locator('form[action="/login"] button[type=submit]').click();
  const identifier = page.locator('input[name=identifier]');
  try {
    await identifier.waitFor({ state: 'visible', timeout: TIMEOUT_MS });
  } catch (error) {
    const path = normalizePerfUrl(page.url());
    throw new Error(`fixture sign-in reached ${path} without the PDS identifier field: ${safeFailure(error)}`);
  }
  if (await identifier.isEditable()) await identifier.fill(member.did);
  await page.locator('input[name=password]').fill(member.password);
  await page.getByRole('button', { name: /^sign in$/i }).click();
  const trust = page.locator('input[type=checkbox]');
  const authorize = page.getByRole('button', { name: /authorize/i });
  await authorize.waitFor({ state: 'visible', timeout: TIMEOUT_MS });
  if (await trust.count()) await trust.first().check();
  await authorize.click();
  await page.waitForURL((url) => url.pathname === '/stories', { timeout: TIMEOUT_MS });
  await waitForContent(page, '/stories');
}

async function runFake({ browser, samples, traceFile, runId }) {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const dataDir = join(OUTPUT_ROOT, `${runId}-fake-data`);
  let child = await startAstro({ mode: 'fake', origin, port, traceFile, dataDir });
  try {
    const profiles = JSON.parse(await readFile(join(ROOT, 'fixtures', 'profiles.json'), 'utf8')).profiles;
    const stories = JSON.parse(await readFile(join(ROOT, 'fixtures', 'stories.json'), 'utf8')).stories;
    const alice = profiles.find((profile) => profile.displayName === 'Alice');
    const bob = profiles.find((profile) => profile.displayName === 'Bob');
    const story = stories.find((item) => item.repo === alice?.did) ?? stories[0];
    const targets = {
      stories: '/stories',
      story: story ? storyPath(story.repo, story.rkey) : null,
      messages: '/messages',
      thread: alice && bob ? `/messages/${alice.did}` : null,
      profile: '/profile',
      builder: '/profile/home',
      home: alice ? `/home/${alice.did}` : null,
    };
    const processState = {
      browserCache: 'cold on first two runs; modules/CSS retained only in warm run',
      bffCache: 'cold at process start, warm after first measured route',
      oauthSpaceCredential: 'fake mode: absent',
      pds: 'absent; fake mode is not PDS evidence',
      fixture: '6 mutuals + 1 seeded thread; viewer is the fixture Bob account',
    };
    const scenarios = await runRouteMatrix({
      browser,
      baseURL: origin,
      fixtureLabel: 'fake-6-mutual-1-thread',
      fixtureState: processState,
      samples,
      targets,
      traceFile,
      prepareSample: async ({ state }) => {
        if (state !== 'cold-browser-cold-bff') return;
        await stopChild(child);
        child = await startAstro({ mode: 'fake', origin, port, traceFile, dataDir });
      },
    });
    const mutationContext = await browser.newContext({ baseURL: origin });
    const mutationPage = await mutationContext.newPage();
    const mutation = targets.thread ? await measureMutation(mutationPage, targets.thread, traceFile) : null;
    if (mutation) mutation.actorRole = 'Bob viewer sends to Alice peer (fixed fake fixture)';
    await mutationContext.close();
    return { origin, scenarios, mutations: mutation ? [mutation] : [] };
  } finally {
    await stopChild(child);
  }
}

async function runLocal({ browser, samples, traceFile, runId }) {
  const caPath = (await developmentCa()).path;
  if (!process.env.CHATMO_DEV_CERT_DIR) throw new Error('local mode requires the mkcert dev certificate');
  if (!process.env.CHATMO_PERF_IN_NETNS) {
    const argv = ['--perf', '--mode', 'local', '--samples', String(samples)];
    const child = spawn('scripts/dev-netns.sh', argv, {
      cwd: ROOT,
      env: { ...process.env },
      stdio: 'inherit',
    });
    const code = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', resolve);
    });
    if (code !== 0) throw new Error(`local netns harness exited (${code ?? 'signal'})`);
    return null;
  }
  const dataDir = join(OUTPUT_ROOT, `${runId}-local-data`);
  const pds = spawnChild(
    process.env.CHATMO_PDS_NODE ?? process.execPath,
    ['scripts/local-pds.mjs'],
    {
      ...process.env,
      NODE_EXTRA_CA_CERTS: caPath,
    },
  );
  let astro = null;
  try {
    const fixture = await waitForJsonLine(pds);
    await runToExit(process.execPath, ['scripts/seed.mjs'], {
      ...process.env,
      CHATMO_FIXTURE: JSON.stringify(fixture),
    });
    const origin = 'https://chatmo.localtest.me';
    astro = await startAstro({ mode: 'local', origin, fixture, traceFile, dataDir });
    const members = Object.fromEntries(fixture.members.map((member) => [member.handle.replace(/\.test$/, ''), member]));
    const scenarios = [];
    const mutations = [];
    const states = {};
    for (const name of ['alice', 'dave']) {
      const setupContext = await browser.newContext({ baseURL: origin });
      const page = await setupContext.newPage();
      try {
        await signIn(page, members[name]);
      } catch (error) {
        const authLines = astro.stderrText()
          .split('\n')
          .filter((line) => line.includes('auth failure'))
          .slice(-3)
          .join('; ');
        throw new Error(`${safeFailure(error)}${authLines ? `; ${safeFailure(authLines)}` : ''}`);
      }
      states[name] = await setupContext.storageState();
      await setupContext.close();
    }

    // A dev BFF restart clears process caches while retaining the seeded PDS and
    // SQLite OAuth session. This is the cold-BFF axis; PDS process state is named
    // explicitly because fixture auth necessarily precedes measurement.
    await stopChild(astro);
    astro = await startAstro({ mode: 'local', origin, fixture, traceFile, dataDir });

    const aliceTargets = {
      stories: '/stories',
      story: storyPath(members.bob.did, '3n4tvsdxz2222'),
      messages: '/messages',
      thread: `/messages/${members.bob.did}`,
      profile: '/profile',
      builder: '/profile/home',
      home: `/home/${members.alice.did}`,
    };
    const daveTargets = {
      stories: '/stories',
      story: null,
      messages: '/messages',
      thread: null,
      profile: '/profile',
      builder: '/profile/home',
      home: `/home/${members.dave.did}`,
    };
    for (const [name, targets] of [['alice', aliceTargets], ['dave', daveTargets]]) {
      const processState = {
        browserCache: 'cold on first two runs; modules/CSS retained only in warm run',
        bffCache: 'cold after BFF restart for first Alice route; warm for later routes',
        oauthSpaceCredential: 'OAuth restored from seeded login; process space-credential cache cold after BFF restart',
        pds: 'warm seeded in-memory PDS (fixture login precedes browser measurement)',
        fixture: name === 'alice'
          ? '2 mutuals, Bob DM thread, active Bob/Carol stories, Alice home'
          : '0 mutuals, no stories/thread/home record',
      };
      if (name === 'dave') {
        await stopChild(astro);
        astro = await startAstro({ mode: 'local', origin, fixture, traceFile, dataDir });
        processState.bffCache = 'cold after BFF restart for first Dave route; warm for later routes';
      }
      scenarios.push(
        ...(await runRouteMatrix({
          browser,
          baseURL: origin,
          storageState: states[name],
          fixtureLabel: `local-${name}-${name === 'alice' ? '2-mutual-1-thread' : '0-mutual'}`,
          fixtureState: processState,
          samples,
          targets,
          traceFile,
          prepareSample: async ({ state }) => {
            if (state !== 'cold-browser-cold-bff') return;
            await stopChild(astro);
            astro = await startAstro({ mode: 'local', origin, fixture, traceFile, dataDir });
          },
        })),
      );
      if (name === 'alice') {
        const context = await browser.newContext({
          baseURL: origin,
          storageState: states.alice,
        });
        const page = await context.newPage();
        const mutation = await measureMutation(page, targets.thread, traceFile);
        mutation.actorRole = 'Alice viewer sends to Bob peer (local seeded fixture)';
        mutations.push(mutation);
        await context.close();
      }
    }
    return { origin, scenarios, mutations };
  } finally {
    if (astro) await stopChild(astro);
    await stopChild(pds);
  }
}

async function runLive({ browser, samples }) {
  const statePath = statePathForA();
  if (!existsSync(statePath)) {
    return { status: 'SKIP', reason: 'missing CHATMO_LIVE_STATE_A; live timing was not run', scenarios: [] };
  }
  const origin = process.env.CHATMO_LIVE_ORIGIN ?? 'https://chatmo.space';
  const baseURL = process.env.CHATMO_LIVE_BASE_URL ?? origin;
  const context = await browser.newContext({ baseURL, storageState: statePath });
  const page = await context.newPage();
  page.setDefaultTimeout(TIMEOUT_MS);
  try {
    const targets = await discoverTargets(page, {});
    await context.close();
    const scenarios = await runRouteMatrix({
      browser,
      baseURL,
      storageState: statePath,
      fixtureLabel: 'live-saved-account-A-read-only',
      fixtureState: {
        browserCache: 'cold on first two runs; modules/CSS retained only in warm run',
        bffCache: 'external live process state unknown and not traced',
        oauthSpaceCredential: 'saved live state; credential/cache state not observable',
        pds: 'external live PDS process/state unknown',
        fixture: 'owner-provided saved account cardinality (not printed)',
      },
      samples,
      targets,
      traceFile: null,
    });
    return { origin, scenarios, mutations: [], readOnly: true, skipped: targets.thread ? [] : ['/messages/:did'] };
  } finally {
    if (context.pages().length > 0) await context.close().catch(() => {});
  }
}

async function main() {
  const options = parsePerfArgs();
  if (options.help) {
    process.stdout.write(`${perfUsage()}\n`);
    return;
  }
  const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${options.mode}-${commitId()}`;
  await mkdir(OUTPUT_ROOT, { recursive: true });
  const rawPath = join(OUTPUT_ROOT, `${runId}.json`);
  const markdownPath = join(OUTPUT_ROOT, `${runId}.md`);
  const traceFile = join(OUTPUT_ROOT, `${runId}.trace.ndjson`);

  if (options.mode === 'live' && !existsSync(statePathForA())) {
    const report = {
      status: 'SKIP',
      reason: 'missing CHATMO_LIVE_STATE_A; live mode is read-only and made no request',
      mode: 'live',
      commit: commitId(),
      serverBuild: 'live',
      fixture: 'live-saved-account-A-read-only',
      browser: 'not-started',
      processState: { browser: 'not-started', bff: 'unknown', oauthSpaceCredential: 'unknown', pds: 'unknown' },
      samplesRequested: options.samples,
      scenarios: [],
      mutations: [],
    };
    const safe = sanitizeReport(report);
    await writeFile(rawPath, `${JSON.stringify(safe, null, 2)}\n`);
    await writeFile(markdownPath, `# Web performance — live\n\nSKIP — missing CHATMO_LIVE_STATE_A. No server or browser was contacted.\n`);
    process.stdout.write(`SKIP live — saved state absent; no requests made\nraw ${rawPath}\nreport ${markdownPath}\n`);
    return;
  }

  if (options.mode === 'local' && !process.env.CHATMO_PERF_IN_NETNS) {
    const rerun = await runLocal({ samples: options.samples, browser: null, traceFile, runId });
    return rerun;
  }

  const browser = await chromium.launch(browserLaunchOptions());
  try {
    const result = options.mode === 'fake'
      ? await runFake({ browser, samples: options.samples, traceFile, runId })
      : options.mode === 'local'
        ? await runLocal({ browser, samples: options.samples, traceFile, runId })
        : await runLive({ browser, samples: options.samples, runId });
    const browserName = `Chromium ${browser.version()}`;
    const report = {
      status: result.status ?? 'PASS',
      mode: options.mode,
      commit: commitId(),
      serverBuild: options.mode === 'live' ? 'live' : 'dev',
      fixture: options.mode === 'fake'
        ? 'fake-6-mutual-1-thread'
        : options.mode === 'local'
          ? 'local-seeded-dave-0-mutual-alice-2-mutual-1-thread'
          : 'live-saved-account-A-read-only',
      browser: browserName,
      processState: {
        browser: 'cache/modules explicitly named per scenario sample',
        bff: options.mode === 'live' ? 'unknown external' : 'dev process; cold/warm restart state per scenario',
        oauthSpaceCredential: options.mode === 'fake' ? 'absent' : 'explicit per fixture scenario',
        pds: options.mode === 'fake' ? 'absent — not PDS evidence' : options.mode === 'local' ? 'in-memory seeded PDS' : 'external unknown',
      },
      samplesRequested: options.samples,
      scenarios: result.scenarios ?? [],
      mutations: result.mutations ?? [],
      skipped: result.skipped ?? [],
      ...(result.reason ? { reason: result.reason } : {}),
    };
    const safe = sanitizeReport(report);
    const markdown = formatMarkdownReport(safe);
    await writeFile(rawPath, `${JSON.stringify(safe, null, 2)}\n`);
    await writeFile(markdownPath, markdown);
    process.stdout.write(`${markdown}\nraw ${rawPath}\nreport ${markdownPath}\n`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  process.stderr.write(`[perf:web] ${safeFailure(error)}\n`);
  process.exitCode = 1;
});
