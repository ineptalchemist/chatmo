// Cloudflare asset deploy script: manifest, content types, route planning and offline dry-run.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  DEFAULT_DESIRED_ROUTES,
  SCRIPT_NAME,
  buildManifest,
  contentTypeForPath,
  hashContent,
  parseArgs,
  planRoutes,
  requireConfig,
  runCli,
  runDeploy,
  sanitizeErrorMessage,
} from './cf-assets.mjs';

const ENV = {
  CLOUDFLARE_API_TOKEN: 'api-token-secret-value',
  CLOUDFLARE_ACCOUNT_ID: 'account-id',
  CLOUDFLARE_ZONE_ID: 'zone-id',
};

async function withTempDir(fn) {
  const directory = mkdtempSync(join(tmpdir(), 'chatmo-cf-assets-'));
  try {
    return await fn(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function ownedRoute(pattern, id) {
  return { id, pattern, script: SCRIPT_NAME, request_limit_fail_open: false };
}

function writeFixtureFiles(directory) {
  mkdirSync(join(directory, '_astro'), { recursive: true });
  mkdirSync(join(directory, 'fonts'), { recursive: true });
  writeFileSync(join(directory, 'index.html'), '<!doctype html><title>chatmo</title>\n');
  writeFileSync(join(directory, '_astro', 'app.js'), 'console.log("hi");\n');
  writeFileSync(join(directory, 'fonts', 'site.woff2'), Buffer.from([0, 1, 2, 3]));
  writeFileSync(join(directory, 'notes.md'), '# notes\n');
  writeFileSync(join(directory, 'og.png'), Buffer.from([137, 80, 78, 71]));
  writeFileSync(join(directory, 'robots.txt'), 'User-agent: *\n');
}

test('hashContent uses the documented base64+extension SHA-256 prefix and stays deterministic', () => {
  const bytes = Buffer.from('console.log("hi");\n');
  const expected = createHash('sha256')
    .update(bytes.toString('base64') + 'js')
    .digest('hex')
    .slice(0, 32);
  const hash = hashContent(bytes, 'js');
  assert.match(hash, /^[a-f0-9]{32}$/u);
  assert.equal(hash, expected);
  assert.equal(hash, hashContent(bytes, 'js'));
  assert.notEqual(hash, hashContent(bytes, 'css'));
  assert.equal(
    hashContent(bytes, ''),
    createHash('sha256').update(bytes.toString('base64')).digest('hex').slice(0, 32),
  );
});

test('buildManifest records keys, hashes, sizes and content types deterministically', async () => {
  await withTempDir(async (directory) => {
    writeFixtureFiles(directory);
    const first = await buildManifest(directory);
    const second = await buildManifest(directory);
    assert.deepEqual(Object.keys(first.manifest), [
      '/_astro/app.js',
      '/fonts/site.woff2',
      '/index.html',
      '/notes.md',
      '/og.png',
      '/robots.txt',
    ]);
    assert.deepEqual(first.manifest, second.manifest);
    const htmlBytes = readFileSync(join(directory, 'index.html'));
    assert.deepEqual(first.manifest['/index.html'], {
      hash: hashContent(htmlBytes, 'html'),
      size: htmlBytes.byteLength,
    });
    assert.equal(first.count, 6);
    assert.equal(
      first.totalBytes,
      ['index.html', '_astro/app.js', 'fonts/site.woff2', 'notes.md', 'og.png', 'robots.txt']
        .map((name) => readFileSync(join(directory, name)).byteLength)
        .reduce((left, right) => left + right, 0),
    );
    assert.equal(first.files.get('/index.html').contentType, 'text/html');
    assert.equal(first.files.get('/fonts/site.woff2').contentType, 'font/woff2');
    const jsHash = first.files.get('/_astro/app.js').hash;
    assert.equal(
      first.byHash.get(jsHash).base64,
      readFileSync(join(directory, '_astro/app.js')).toString('base64'),
    );
  });
});

test('buildManifest rejects a missing or empty dist/client directory', async () => {
  await withTempDir(async (directory) => {
    const empty = join(directory, 'empty');
    mkdirSync(empty);
    await assert.rejects(buildManifest(empty), /empty/u);
    await assert.rejects(buildManifest(join(directory, 'missing')), /not found/u);
    const file = join(directory, 'not-a-directory');
    writeFileSync(file, 'x');
    await assert.rejects(buildManifest(file), /not a directory/u);
  });
});

test('contentTypeForPath maps build asset extensions and falls back to octet-stream', () => {
  const cases = [
    ['/index.html', 'text/html'],
    ['/a.css', 'text/css'],
    ['/a.js', 'text/javascript'],
    ['/a.mjs', 'text/javascript'],
    ['/a.json', 'application/json'],
    ['/a.txt', 'text/plain'],
    ['/a.md', 'text/markdown'],
    ['/a.woff2', 'font/woff2'],
    ['/a.WOFF2', 'font/woff2'],
    ['/a.png', 'image/png'],
    ['/a.jpg', 'image/jpeg'],
    ['/a.svg', 'image/svg+xml'],
    ['/a.webp', 'image/webp'],
    ['/a.ico', 'image/x-icon'],
    ['/a.wasm', 'application/wasm'],
    ['/a.unknown', 'application/octet-stream'],
  ];
  for (const [path, expected] of cases) {
    assert.equal(contentTypeForPath(path), expected, path);
  }
});

test('planRoutes leaves owned and unrelated routes untouched', () => {
  const unrelated = { id: 'u1', pattern: 'chatmo.space/api/*', script: 'prop1-site' };
  const existing = [
    ownedRoute('chatmo.space/_astro/*', 'r1'),
    ownedRoute('chatmo.space/fonts/*', 'r2'),
    ownedRoute('chatmo.space/login/*', 'r3'),
    ownedRoute('chatmo.space/og.png', 'r4'),
    ownedRoute('chatmo.space/icons/*', 'r5'),
    unrelated,
  ];
  const plan = planRoutes(existing);
  assert.equal(plan.conflicts.length, 0);
  assert.deepEqual(plan.creates, []);
  assert.deepEqual(plan.updates, []);
  assert.equal(plan.ok.length, 5);
  assert.deepEqual(
    plan.ok.map((route) => route.pattern),
    DEFAULT_DESIRED_ROUTES.map((route) => route.pattern),
  );
  assert.deepEqual(plan.untouched, [unrelated]);
});

test('planRoutes creates missing desired routes', () => {
  const existing = [
    ownedRoute('chatmo.space/_astro/*', 'r1'),
    ownedRoute('chatmo.space/fonts/*', 'r2'),
    ownedRoute('chatmo.space/og.png', 'r3'),
  ];
  const plan = planRoutes(existing);
  assert.deepEqual(
    plan.creates.map((route) => route.pattern),
    ['chatmo.space/icons/*', 'chatmo.space/login/*'],
  );
  assert.equal(plan.ok.length, 3);
  assert.equal(plan.conflicts.length, 0);
  assert.ok(plan.creates.every((route) => route.script === SCRIPT_NAME));
});

test('planRoutes updates owned routes only when the desired route differs', () => {
  const existing = [
    { id: 'r-login', pattern: 'chatmo.space/login/*', script: null },
    {
      id: 'r-fonts',
      pattern: 'chatmo.space/fonts/*',
      script: SCRIPT_NAME,
      request_limit_fail_open: true,
    },
  ];
  const plan = planRoutes(existing, [
    { pattern: 'chatmo.space/login/*', script: SCRIPT_NAME },
    { pattern: 'chatmo.space/fonts/*', script: SCRIPT_NAME, request_limit_fail_open: false },
  ]);
  assert.deepEqual(
    plan.updates.map((update) => ({ id: update.id, target: update.target })),
    [
      { id: 'r-login', target: { pattern: 'chatmo.space/login/*', script: SCRIPT_NAME } },
      {
        id: 'r-fonts',
        target: {
          pattern: 'chatmo.space/fonts/*',
          script: SCRIPT_NAME,
          request_limit_fail_open: false,
        },
      },
    ],
  );
  assert.equal(plan.creates.length, 0);
  assert.equal(plan.conflicts.length, 0);
});

test('planRoutes reports foreign and duplicate desired-pattern conflicts', () => {
  const foreign = planRoutes([
    { id: 'r1', pattern: 'chatmo.space/_astro/*', script: 'prop1-site' },
    ownedRoute('chatmo.space/fonts/*', 'r2'),
  ]);
  assert.deepEqual(foreign.conflicts, [
    {
      pattern: 'chatmo.space/_astro/*',
      reason: 'owned by another script',
      script: 'prop1-site',
    },
  ]);
  assert.equal(foreign.ok.length, 1);

  const duplicate = planRoutes([
    ownedRoute('chatmo.space/og.png', 'r1'),
    ownedRoute('chatmo.space/og.png', 'r2'),
  ]);
  assert.deepEqual(duplicate.conflicts, [
    { pattern: 'chatmo.space/og.png', reason: 'duplicate route records', script: null },
  ]);
});

test('requireConfig names missing environment variables without values', () => {
  assert.throws(
    () => requireConfig({ CLOUDFLARE_API_TOKEN: '  ' }),
    /CLOUDFLARE_API_TOKEN.*CLOUDFLARE_ACCOUNT_ID.*CLOUDFLARE_ZONE_ID/u,
  );
  assert.deepEqual(requireConfig({ ...ENV, CLOUDFLARE_API_TOKEN: ' token ' }), {
    token: 'token',
    accountId: 'account-id',
    zoneId: 'zone-id',
  });
});

test('sanitizeErrorMessage redacts bearer tokens, JWTs and long base64-like strings', () => {
  const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'signaturevalue'].join('.');
  const longSecret = 'A'.repeat(80);
  const cleaned = sanitizeErrorMessage(`Authorization: Bearer abc.def failed ${jwt} ${longSecret}`);
  assert.ok(!cleaned.includes('abc.def'));
  assert.ok(!cleaned.includes(jwt));
  assert.ok(!cleaned.includes(longSecret));
  assert.match(cleaned, /\[redacted\]/u);
});

test('dry-run is offline, needs no env, and summarizes manifest and desired routes', async () => {
  await withTempDir(async (directory) => {
    mkdirSync(join(directory, 'dist', 'client', '_astro'), { recursive: true });
    writeFileSync(join(directory, 'dist', 'client', '_astro', 'app.js'), 'console.log(1);');
    writeFileSync(join(directory, 'dist', 'client', 'og.png'), Buffer.from([1, 2, 3]));
    const logs = [];
    const summary = await runCli({
      args: ['--dry-run'],
      env: {},
      root: directory,
      fetchImpl: () => {
        throw new Error('network must not be used during dry-run');
      },
      log: (line) => logs.push(line),
    });
    assert.equal(summary.assetCount, 2);
    const output = logs.join('\n');
    assert.match(output, /Dry run \(offline\)/u);
    assert.match(output, /Assets from dist\/client: 2 file\(s\)/u);
    for (const route of DEFAULT_DESIRED_ROUTES) {
      assert.ok(output.includes(`${route.pattern} -> ${route.script}`));
    }
  });
});

test('parseArgs accepts dry-run and rejects unknown arguments', () => {
  assert.deepEqual(parseArgs(['--dry-run']), { dryRun: true, help: false });
  assert.throws(() => parseArgs(['--bogus']), /Unknown argument/u);
});

test('route conflict aborts before any Cloudflare write', async () => {
  await withTempDir(async (directory) => {
    writeFileSync(join(directory, 'index.html'), '<!doctype html>');
    const calls = [];
    const fetchImpl = async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method ?? 'GET' });
      if (String(url).endsWith('/zones/zone-id/workers/routes?page=1&per_page=100')) {
        return jsonResponse({
          success: true,
          result: [{ id: 'r1', pattern: 'chatmo.space/_astro/*', script: 'prop1-site' }],
        });
      }
      throw new Error(`unexpected network call: ${init.method ?? 'GET'} ${url}`);
    };
    await assert.rejects(
      runDeploy({
        env: ENV,
        distDir: directory,
        workerSource: 'export default { fetch() {} };',
        fetchImpl,
        log: () => {},
      }),
      /Route preflight failed; no Cloudflare changes were made: chatmo\.space\/_astro\/\* \(owned by another script: prop1-site\)/u,
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'GET');
  });
});

test('Cloudflare error responses never leak JWTs or response bodies', async () => {
  await withTempDir(async (directory) => {
    writeFileSync(join(directory, 'index.html'), '<!doctype html>');
    const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'signaturevalue'].join('.');
    const rawBodySecret = 'session-jwt-raw-body-secret-0123456789';
    const fetchImpl = async () =>
      new Response(
        JSON.stringify({
          success: false,
          errors: [{ code: 1000, message: `bad credential ${jwt}` }],
          result: { jwt: rawBodySecret },
        }),
        { status: 500, headers: { 'content-type': 'application/json' } },
      );
    let caught;
    try {
      await runDeploy({
        env: ENV,
        distDir: directory,
        workerSource: 'export default { fetch() {} };',
        fetchImpl,
        log: () => {},
      });
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof Error);
    assert.match(caught.message, /HTTP 500/u);
    assert.ok(!caught.message.includes(jwt));
    assert.ok(!caught.message.includes(rawBodySecret));
    assert.ok(!caught.message.includes(ENV.CLOUDFLARE_API_TOKEN));
    assert.match(caught.message, /\[redacted\]/u);
  });
});

test('deploy uploads assets, Worker metadata and routes in order without logging secrets', async () => {
  await withTempDir(async (directory) => {
    mkdirSync(join(directory, '_astro'), { recursive: true });
    const jsBytes = Buffer.from('console.log("hi");\n');
    const pngBytes = Buffer.from([137, 80, 78, 71]);
    writeFileSync(join(directory, '_astro', 'app.js'), jsBytes);
    writeFileSync(join(directory, 'og.png'), pngBytes);
    const workerSource = 'export default { fetch() {} };\n';
    const sessionJwt = 'eyJzZXNzaW9uIjoiMSJ9.eyJleHAiOjF9.session-signature';
    const completionJwt = 'eyJjb21wbGV0aW9uIjoiMSJ9.eyJleHAiOjJ9.completion-signature';
    const existingRoutes = [
      ownedRoute('chatmo.space/_astro/*', 'r1'),
      ownedRoute('chatmo.space/fonts/*', 'r2'),
      { id: 'r-login', pattern: 'chatmo.space/login/*', script: null },
      ownedRoute('chatmo.space/og.png', 'r4'),
      { id: 'u1', pattern: 'chatmo.space/api/*', script: 'prop1-site' },
    ];
    const calls = [];
    const uploads = [];
    let sessionManifest = null;
    let bucketCount = 0;
    const fetchImpl = async (url, init = {}) => {
      const parsed = new URL(String(url));
      const method = init.method ?? 'GET';
      const call = { path: parsed.pathname, search: parsed.search, method, headers: init.headers, body: init.body };
      calls.push(call);
      if (parsed.pathname === '/client/v4/zones/zone-id/workers/routes' && method === 'GET') {
        assert.equal(init.headers.Authorization, `Bearer ${ENV.CLOUDFLARE_API_TOKEN}`);
        return jsonResponse({ success: true, result: existingRoutes });
      }
      if (
        parsed.pathname.endsWith('/workers/scripts/chatmo-assets/assets-upload-session') &&
        method === 'POST'
      ) {
        assert.equal(init.headers.Authorization, `Bearer ${ENV.CLOUDFLARE_API_TOKEN}`);
        sessionManifest = JSON.parse(init.body).manifest;
        const hashes = [...new Set(Object.values(sessionManifest).map((entry) => entry.hash))];
        assert.equal(hashes.length, 2);
        const buckets = [[hashes[0]], [hashes[1]]];
        bucketCount = buckets.length;
        return jsonResponse({ success: true, result: { buckets, jwt: sessionJwt } });
      }
      if (parsed.pathname.endsWith('/workers/assets/upload') && method === 'POST') {
        assert.equal(parsed.search, '?base64=true');
        assert.equal(init.headers.Authorization, `Bearer ${sessionJwt}`);
        assert.ok(init.body instanceof FormData);
        const parts = [];
        for (const [name, value] of init.body.entries()) {
          assert.ok(value instanceof Blob);
          parts.push({ name, type: value.type, text: await value.text() });
        }
        uploads.push(parts);
        if (uploads.length < bucketCount) {
          return jsonResponse({ success: true, result: {} }, 202);
        }
        return jsonResponse({ success: true, result: { jwt: completionJwt } }, 201);
      }
      if (parsed.pathname.endsWith('/workers/scripts/chatmo-assets') && method === 'PUT') {
        assert.equal(init.headers.Authorization, `Bearer ${ENV.CLOUDFLARE_API_TOKEN}`);
        assert.ok(init.body instanceof FormData);
        const metadataPart = init.body.get('metadata');
        const workerPart = init.body.get('worker.mjs');
        assert.equal(metadataPart.type, 'application/json');
        assert.equal(workerPart.type, 'application/javascript+module');
        assert.equal(await workerPart.text(), workerSource);
        assert.deepEqual(JSON.parse(await metadataPart.text()), {
          main_module: 'worker.mjs',
          compatibility_date: '2027-01-02',
          compatibility_flags: [],
          bindings: [{ type: 'assets', name: 'ASSETS' }],
          assets: {
            jwt: completionJwt,
            config: { html_handling: 'none', not_found_handling: 'none', run_worker_first: true },
          },
        });
        return jsonResponse({ success: true, result: { id: SCRIPT_NAME } });
      }
      if (parsed.pathname.endsWith('/workers/routes/r-login') && method === 'PUT') {
        assert.equal(init.headers.Authorization, `Bearer ${ENV.CLOUDFLARE_API_TOKEN}`);
        assert.deepEqual(JSON.parse(init.body), {
          pattern: 'chatmo.space/login/*',
          script: SCRIPT_NAME,
        });
        return jsonResponse({ success: true, result: { id: 'r-login' } });
      }
      if (parsed.pathname.endsWith('/workers/routes') && method === 'POST') {
        assert.equal(init.headers.Authorization, `Bearer ${ENV.CLOUDFLARE_API_TOKEN}`);
        assert.deepEqual(JSON.parse(init.body), {
          pattern: 'chatmo.space/icons/*',
          script: SCRIPT_NAME,
        });
        return jsonResponse({ success: true, result: { id: 'r-icons' } });
      }
      throw new Error(`unexpected request ${method} ${parsed.pathname}`);
    };

    const logs = [];
    const summary = await runDeploy({
      env: ENV,
      distDir: directory,
      workerSource,
      fetchImpl,
      log: (line) => logs.push(line),
    });
    assert.equal(summary.assetCount, 2);
    assert.deepEqual(summary.routes, { created: 1, updated: 1, unchanged: 3, untouched: 1 });
    assert.deepEqual(
      calls.map((call) => `${call.method} ${call.path}`),
      [
        'GET /client/v4/zones/zone-id/workers/routes',
        'POST /client/v4/accounts/account-id/workers/scripts/chatmo-assets/assets-upload-session',
        'POST /client/v4/accounts/account-id/workers/assets/upload',
        'POST /client/v4/accounts/account-id/workers/assets/upload',
        'PUT /client/v4/accounts/account-id/workers/scripts/chatmo-assets',
        'PUT /client/v4/zones/zone-id/workers/routes/r-login',
        'POST /client/v4/zones/zone-id/workers/routes',
      ],
    );
    assert.equal(uploads.length, 2);
    assert.deepEqual(uploads[0], [
      {
        name: hashContent(jsBytes, 'js'),
        type: 'text/javascript',
        text: jsBytes.toString('base64'),
      },
    ]);
    assert.deepEqual(uploads[1], [
      {
        name: hashContent(pngBytes, 'png'),
        type: 'image/png',
        text: pngBytes.toString('base64'),
      },
    ]);
    assert.ok(sessionManifest);
    const output = logs.join('\n');
    for (const secret of [
      ENV.CLOUDFLARE_API_TOKEN,
      sessionJwt,
      completionJwt,
      jsBytes.toString('base64'),
      pngBytes.toString('base64'),
    ]) {
      assert.ok(!output.includes(secret), 'logs must not contain secrets or base64 content');
    }
    assert.match(output, /Uploaded 2 asset\(s\)/u);
    assert.match(output, /Routes: 1 created, 1 updated, 3 unchanged/u);
  });
});

test('an empty upload session bucket list uses the session token as the completion token', async () => {
  await withTempDir(async (directory) => {
    writeFileSync(join(directory, 'index.html'), '<!doctype html>');
    const sessionJwt = 'session-jwt-completion-fallback';
    let metadata = null;
    const fetchImpl = async (url, init = {}) => {
      const parsed = new URL(String(url));
      const method = init.method ?? 'GET';
      if (parsed.pathname.endsWith('/workers/routes') && method === 'GET') {
        return jsonResponse({ success: true, result: [] });
      }
      if (parsed.pathname.endsWith('/assets-upload-session')) {
        return jsonResponse({ success: true, result: { buckets: [], jwt: sessionJwt } });
      }
      if (parsed.pathname.endsWith('/workers/scripts/chatmo-assets') && method === 'PUT') {
        const metadataPart = init.body.get('metadata');
        metadata = JSON.parse(await metadataPart.text());
        return jsonResponse({ success: true, result: { id: SCRIPT_NAME } });
      }
      if (parsed.pathname.endsWith('/workers/routes') && method === 'POST') {
        return jsonResponse({ success: true, result: { id: 'new-route' } });
      }
      throw new Error(`unexpected request ${method} ${parsed.pathname}`);
    };
    await runDeploy({
      env: ENV,
      distDir: directory,
      workerSource: 'export default { fetch() {} };',
      fetchImpl,
      log: () => {},
    });
    assert.equal(metadata.assets.jwt, sessionJwt);
  });
});
