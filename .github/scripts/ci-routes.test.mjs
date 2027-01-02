// CI routing policy: classify changed paths into the same fast-green job routes used by every workflow.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  ROUTE_KEYS,
  classifyEvent,
  routesForPaths,
} from './ci-routes.mjs';

function expected(...enabled) {
  return Object.fromEntries(ROUTE_KEYS.map((key) => [key, enabled.includes(key)]));
}

test('docs path class: docs, plan, and root reference markdown route to docs only', () => {
  assert.deepEqual(
    routesForPaths(['docs/security.md', 'plan/2026-12-26-routing.md', 'README.md']),
    expected('docs'),
  );
});

test('native path class: native code routes native audit and CodeQL only', () => {
  assert.deepEqual(
    routesForPaths(['native/src/screens/home.ts']),
    expected('native', 'dependencies', 'codeql'),
  );
});

test('web runtime path class: web source runs web CI, CodeQL, and production deploy', () => {
  assert.deepEqual(
    routesForPaths(['src/pages/stories.astro']),
    expected('check', 'test', 'e2e', 'screenshots', 'codeql', 'deploy'),
  );
});

test('cloudflare worker path class: edge Worker runs checks, tests, CodeQL, and deploy', () => {
  assert.deepEqual(
    routesForPaths(['cloudflare/chatmo-assets-worker.mjs', 'cloudflare/chatmo-assets-worker.test.mjs']),
    expected('check', 'test', 'codeql', 'deploy'),
  );
});

test('cloudflare deploy script path class: cf-assets script routes checks, tests, and deploy', () => {
  assert.deepEqual(
    routesForPaths(['scripts/cf-assets.mjs']),
    expected('check', 'test', 'e2e', 'screenshots', 'codeql', 'deploy'),
  );
});

test('shared and generated lexicon path class: shared web and native validation runs', () => {
  assert.deepEqual(
    routesForPaths(['shared/payload.ts', 'lexicons/space/chatmo/story.json']),
    expected('check', 'test', 'native', 'e2e', 'screenshots', 'codeql', 'deploy'),
  );
});

test('numbered e2e-spec path class: functional e2e runs fast checks without screenshots', () => {
  assert.deepEqual(
    routesForPaths(['e2e/13-scroll-memory.spec.ts']),
    expected('check', 'test', 'e2e', 'codeql'),
  );
});

test('screenshot path class: baselines, screenshot specs, and design manifest avoid functional e2e', () => {
  assert.deepEqual(
    routesForPaths([
      'e2e/__screenshots__/profile-mobile-populated-light.png',
      'e2e/home.spec.ts',
      'design/manifest.json',
    ]),
    expected('check', 'screenshots'),
  );
});

test('workflow/classifier path class: full CI validation runs without production deploy', () => {
  assert.deepEqual(
    routesForPaths(['.github/workflows/ci.yml', '.github/scripts/ci-routes.mjs']),
    expected('check', 'test', 'native', 'e2e', 'screenshots', 'docs', 'dependencies', 'actions', 'codeql'),
  );
});

test('root dependency path class: manifests and lockfiles run full root runtime validation', () => {
  assert.deepEqual(
    routesForPaths(['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']),
    expected('check', 'test', 'native', 'e2e', 'screenshots', 'dependencies', 'codeql', 'deploy'),
  );
});

test('native dependency path class: native manifests and lockfiles stay native-only', () => {
  assert.deepEqual(
    routesForPaths(['native/package.json', 'native/pnpm-lock.yaml', 'native/pnpm-workspace.yaml']),
    expected('native', 'dependencies', 'codeql'),
  );
});

test('mixed path class: docs plus web enables the union of both routes', () => {
  assert.deepEqual(
    routesForPaths(['docs/architecture.md', 'src/server/config.ts']),
    expected('check', 'test', 'e2e', 'screenshots', 'docs', 'codeql', 'deploy'),
  );
});

test('manual and schedule events conservatively run everything', () => {
  const full = expected(...ROUTE_KEYS);
  assert.deepEqual(classifyEvent({ eventName: 'workflow_dispatch' }), full);
  assert.deepEqual(classifyEvent({ eventName: 'schedule' }), full);
  assert.deepEqual(classifyEvent({ eventName: 'manual' }), full);
});

test('unknown path class fails open to every route', () => {
  assert.deepEqual(
    routesForPaths(['docs/architecture.md', 'surprising/new-category.dat']),
    expected(...ROUTE_KEYS),
  );
});

test('absent refs and shallow or unavailable history fail open to every route', () => {
  const full = expected(...ROUTE_KEYS);
  assert.deepEqual(classifyEvent({ eventName: 'push', baseRef: '', headRef: 'abc' }), full);
  assert.deepEqual(
    classifyEvent({ eventName: 'pull_request', baseRef: 'abc', headRef: 'def', paths: null }),
    full,
  );
});

test('malformed event input fails open to every route', () => {
  const full = expected(...ROUTE_KEYS);
  assert.deepEqual(classifyEvent({ eventName: '', baseRef: 'abc', headRef: 'def', paths: [] }), full);
  assert.deepEqual(routesForPaths('README.md'), full);
  assert.deepEqual(routesForPaths([]), full);
  assert.deepEqual(routesForPaths(['README.md', 42]), full);
});

test('push and pull-request base/head refs compare real changed paths', () => {
  const directory = mkdtempSync(join(tmpdir(), 'chatmo-ci-routes-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: directory });
    execFileSync('git', ['config', 'user.email', 'ci@example.invalid'], { cwd: directory });
    execFileSync('git', ['config', 'user.name', 'CI Router'], { cwd: directory });
    writeFileSync(join(directory, 'README.md'), 'one\n');
    execFileSync('git', ['add', '.'], { cwd: directory });
    execFileSync('git', ['commit', '-qm', 'base'], { cwd: directory });
    const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: directory, encoding: 'utf8' }).trim();
    writeFileSync(join(directory, 'README.md'), 'two\n');
    execFileSync('git', ['commit', '-qam', 'head'], { cwd: directory });
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: directory, encoding: 'utf8' }).trim();

    for (const eventName of ['push', 'pull_request']) {
      assert.deepEqual(
        classifyEvent({ eventName, baseRef: base, headRef: head, cwd: directory }),
        expected('docs'),
      );
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
