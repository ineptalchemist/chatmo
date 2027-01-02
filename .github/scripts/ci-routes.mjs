#!/usr/bin/env node
// Shared CI routing policy for push and pull-request events. Unknown or unreadable changes fail open.
import { execFileSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROUTE_KEYS = Object.freeze([
  'check',
  'test',
  'native',
  'e2e',
  'screenshots',
  'docs',
  'dependencies',
  'actions',
  'codeql',
  'deploy',
]);

const FULL_COVERAGE_EVENTS = new Set(['manual', 'schedule', 'workflow_dispatch']);
const CHANGE_EVENTS = new Set(['pull_request', 'push']);
const SCREENSHOT_SPECS = new Set([
  'e2e/stories.spec.ts',
  'e2e/messages.spec.ts',
  'e2e/profile.spec.ts',
  'e2e/home.spec.ts',
  'e2e/landing.spec.ts',
  'e2e/errors.spec.ts',
]);

function routeObject(...enabled) {
  return Object.fromEntries(ROUTE_KEYS.map((key) => [key, enabled.includes(key)]));
}

export function fullRoutes() {
  return routeObject(...ROUTE_KEYS);
}

function mergeRoutes(target, source) {
  for (const key of ROUTE_KEYS) target[key] ||= source[key];
}

// Path classes are intentionally explicit. The final unknown-path branch enables every route.
const POLICY = Object.freeze([
  {
    matches: (path) =>
      path.startsWith('docs/') || path.startsWith('plan/') || /^[^/]+\.md$/u.test(path),
    routes: ['docs'],
  },
  {
    matches: (path) => path.startsWith('native/'),
    routes: ['native', 'dependencies', 'codeql'],
  },
  {
    matches: (path) => path.startsWith('cloudflare/'),
    routes: ['check', 'test', 'codeql', 'deploy'],
  },
  {
    matches: (path) =>
      path.startsWith('.github/workflows/') ||
      path === '.github/scripts/ci-routes.mjs' ||
      path === '.github/scripts/ci-routes.test.mjs',
    routes: ROUTE_KEYS.filter((key) => key !== 'deploy'),
  },
  {
    matches: (path) =>
      path.startsWith('e2e/__screenshots__/') ||
      SCREENSHOT_SPECS.has(path) ||
      path === 'design/manifest.json',
    routes: ['check', 'screenshots'],
  },
  {
    matches: (path) => /^e2e\/[0-9]{2}-[^/]+\.spec\.ts$/u.test(path),
    routes: ['check', 'test', 'e2e', 'codeql'],
  },
  {
    matches: (path) =>
      path === 'package.json' ||
      path === 'pnpm-lock.yaml' ||
      path === 'pnpm-workspace.yaml',
    routes: ['check', 'test', 'native', 'e2e', 'screenshots', 'dependencies', 'codeql', 'deploy'],
  },
  {
    matches: (path) =>
      path.startsWith('shared/') ||
      path.startsWith('lexicons/') ||
      path.startsWith('src/lexicons/'),
    routes: ['check', 'test', 'native', 'e2e', 'screenshots', 'codeql', 'deploy'],
  },
  {
    matches: (path) =>
      path.startsWith('src/') ||
      path.startsWith('fixtures/') ||
      path.startsWith('public/') ||
      path.startsWith('scripts/') ||
      path === 'e2e/helpers.ts' ||
      path === 'e2e/global-setup.ts' ||
      path === 'astro.config.mjs' ||
      path === 'playwright.config.ts' ||
      path === 'vitest.config.ts' ||
      path === 'vitest.protocol.config.ts' ||
      path === 'tsconfig.json' ||
      path === '.env.example' ||
      path === 'flake.nix' ||
      path === 'flake.lock' ||
      path === 'design/tokens.json',
    routes: ['check', 'test', 'e2e', 'screenshots', 'codeql', 'deploy'],
  },
]);

export function routesForPaths(paths) {
  if (!Array.isArray(paths) || paths.length === 0) return fullRoutes();
  const routes = routeObject();

  for (const path of paths) {
    if (typeof path !== 'string' || path.length === 0 || path.includes('\0')) return fullRoutes();
    const policy = POLICY.find((candidate) => candidate.matches(path));
    if (!policy) return fullRoutes();
    mergeRoutes(routes, routeObject(...policy.routes));
  }

  return routes;
}

function validRef(ref) {
  return typeof ref === 'string' && ref.length > 0 && ref.length <= 200 && !/[\s\0]/u.test(ref) && !ref.startsWith('-');
}

export function changedPaths({ baseRef, headRef, cwd = process.cwd() }) {
  if (!validRef(baseRef) || !validRef(headRef)) throw new Error('missing or malformed base/head refs');

  for (const ref of [baseRef, headRef]) {
    execFileSync('git', ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], {
      cwd,
      stdio: 'ignore',
    });
  }

  const output = execFileSync(
    'git',
    ['diff', '--name-only', '--no-renames', '--diff-filter=ACDMRTUXB', '-z', baseRef, headRef],
    { cwd },
  );
  return output.toString('utf8').split('\0').filter(Boolean);
}

export function classifyEvent({ eventName, baseRef, headRef, paths, cwd = process.cwd() } = {}) {
  if (FULL_COVERAGE_EVENTS.has(eventName)) return fullRoutes();
  if (!CHANGE_EVENTS.has(eventName) || !validRef(baseRef) || !validRef(headRef)) return fullRoutes();

  try {
    const changed = paths === undefined ? changedPaths({ baseRef, headRef, cwd }) : paths;
    return routesForPaths(changed);
  } catch {
    return fullRoutes();
  }
}

function parseArguments(args) {
  const result = {};
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    const value = args[index + 1];
    if (!['--event', '--base', '--head', '--cwd'].includes(argument)) {
      throw new Error(`unrecognized argument: ${argument}`);
    }
    if (value === undefined) throw new Error(`missing value for ${argument}`);
    result[argument.slice(2)] = value;
    index += 1;
  }
  return result;
}

export function writeGitHubOutputs(routes, outputPath = process.env.GITHUB_OUTPUT) {
  const lines = ROUTE_KEYS.map((key) => `${key}=${routes[key] ? 'true' : 'false'}`);
  if (outputPath) {
    appendFileSync(outputPath, `${lines.join('\n')}\n`);
  } else {
    writeFileSync(process.stdout.fd, `${lines.join('\n')}\n`);
  }
  return routes;
}

export function main(args = process.argv.slice(2), env = process.env) {
  let parsed;
  try {
    parsed = parseArguments(args);
  } catch {
    return writeGitHubOutputs(fullRoutes(), env.GITHUB_OUTPUT);
  }

  const routes = classifyEvent({
    eventName: parsed.event ?? env.CI_EVENT_NAME ?? env.GITHUB_EVENT_NAME,
    baseRef: parsed.base ?? env.CI_BASE_REF,
    headRef: parsed.head ?? env.CI_HEAD_REF,
    cwd: parsed.cwd ?? env.CI_REPO_DIR ?? process.cwd(),
  });
  return writeGitHubOutputs(routes, env.GITHUB_OUTPUT);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
