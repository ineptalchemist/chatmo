import { describe, expect, it } from 'vitest';
import { CLIENT_KEY_ID, SCOPE } from './config';
import {
  DEFAULT_ORIGIN,
  formatTable,
  inspectSecurityHeaders,
  normalizeOrigin,
  parseArgs,
  safeEvidence,
  statePathFor,
  validateClientMetadata,
  validateJwks,
} from '../../scripts/live-check.mjs';

const ORIGIN = 'https://chatmo.example';

function validMetadata() {
  return {
    client_id: `${ORIGIN}/client-metadata.json`,
    redirect_uris: [`${ORIGIN}/oauth/callback`],
    jwks_uri: `${ORIGIN}/jwks.json`,
    tos_uri: `${ORIGIN}/terms`,
    policy_uri: `${ORIGIN}/privacy`,
    scope: SCOPE,
  };
}

function validJwks() {
  return {
    keys: [
      {
        kty: 'EC',
        crv: 'P-256',
        alg: 'ES256',
        kid: CLIENT_KEY_ID,
        x: 'abc',
        y: 'def',
      },
    ],
  };
}

describe('live-check argument and state configuration', () => {
  it('defaults to the documented origin and per-user state paths', () => {
    const opts = parseArgs([], {});
    expect(opts.origin).toBe(DEFAULT_ORIGIN);
    expect(opts.baseUrl).toBe(DEFAULT_ORIGIN);
    expect(opts.mutating).toBe(false);
    expect(opts.help).toBe(false);
    expect(opts.stateA.endsWith('chatmo/live-state-a.json')).toBe(true);
    expect(opts.stateB.endsWith('chatmo/live-state-b.json')).toBe(true);
  });

  it('reads env defaults and CLI overrides, normalizing trailing slashes', () => {
    const env = {
      XDG_CONFIG_HOME: '/tmp/chatmo-live-config',
      CHATMO_LIVE_ORIGIN: 'https://live.example/',
      CHATMO_LIVE_BASE_URL: 'http://127.0.0.1:8080/',
      CHATMO_LIVE_STATE_A: '/tmp/state-a.json',
      CHATMO_LIVE_ACCOUNT_B: 'bob.test',
    };
    const opts = parseArgs(['--mutating'], env);
    expect(opts.origin).toBe('https://live.example');
    expect(opts.baseUrl).toBe('http://127.0.0.1:8080');
    expect(opts.mutating).toBe(true);
    expect(opts.inviteB).toBe('bob.test');
    expect(opts.stateA).toBe('/tmp/state-a.json');
    expect(opts.stateB).toBe('/tmp/chatmo-live-config/chatmo/live-state-b.json');
    expect(statePathFor('A', env)).toBe('/tmp/state-a.json');
    expect(statePathFor('B', env)).toBe('/tmp/chatmo-live-config/chatmo/live-state-b.json');

    const overridden = parseArgs(
      ['--origin', 'https://other.example/', '--base-url=http://localhost:9000', '--invite-b=did:plc:abc'],
      env,
    );
    expect(overridden.origin).toBe('https://other.example');
    expect(overridden.baseUrl).toBe('http://localhost:9000');
    expect(overridden.inviteB).toBe('did:plc:abc');
  });

  it('rejects invalid origins, missing option values and unknown flags', () => {
    expect(() => normalizeOrigin('ftp://chatmo.example')).toThrow(/https/);
    expect(() => normalizeOrigin('https://chatmo.example/path')).toThrow(/no path/);
    expect(() => normalizeOrigin('not a url')).toThrow(/not a valid origin/);
    expect(() => parseArgs(['--origin'], {})).toThrow(/needs a value/);
    expect(() => parseArgs(['--bogus'], {})).toThrow(/unknown argument/);
    expect(() => parseArgs(['extra'], {})).toThrow(/unknown argument/);
  });
});

describe('live-check pure validators', () => {
  it('accepts client metadata matching the origin and configured scope, and explains mismatches', () => {
    const metadata = validMetadata();
    expect(validateClientMetadata(metadata, ORIGIN)).toEqual([]);

    const wrongOrigin = validateClientMetadata(metadata, 'https://other.example');
    expect(wrongOrigin.join('\n')).toMatch(/client_id should be https:\/\/other\.example\/client-metadata\.json/);
    expect(wrongOrigin.join('\n')).toMatch(/redirect_uris should be exactly/);
    expect(wrongOrigin.join('\n')).toMatch(/jwks_uri should be https:\/\/other\.example\/jwks\.json/);
    expect(wrongOrigin.join('\n')).toMatch(/tos_uri should be https:\/\/other\.example\/terms/);
    expect(wrongOrigin.join('\n')).toMatch(/policy_uri should be https:\/\/other\.example\/privacy/);

    const missingPolicy = validateClientMetadata({ ...metadata, policy_uri: undefined }, ORIGIN);
    expect(missingPolicy).toContain(`policy_uri should be ${ORIGIN}/privacy`);

    const missing = validateClientMetadata(
      { ...metadata, scope: SCOPE.replace('atproto', '').trim() },
      ORIGIN,
    );
    expect(missing).toContain('scope missing atproto');

    const extra = validateClientMetadata({ ...metadata, scope: `${SCOPE} extra:scope` }, ORIGIN);
    expect(extra).toContain('scope has unexpected extra:scope');

    expect(validateClientMetadata(null, ORIGIN)).toEqual(['metadata is not a JSON object']);
    expect(validateClientMetadata({ ...metadata, redirect_uris: [] }, ORIGIN)).toEqual([
      `redirect_uris should be exactly [${ORIGIN}/oauth/callback]`,
    ]);
  });

  it('accepts a public ES256 JWKS and rejects wrong keys or private material', () => {
    const jwks = validJwks();
    expect(validateJwks(jwks)).toEqual([]);

    expect(
      validateJwks({ keys: [{ ...jwks.keys[0], kid: 'someone-else' }] }).join('\n'),
    ).toMatch(/lacks a public ES256 P-256 key/);
    const alg = jwks.keys[0] && typeof jwks.keys[0] === 'object' ? jwks.keys[0].alg : undefined;
    // `alg` is optional in a JWKS entry; when present it must be ES256.
    expect(
      validateJwks({ keys: [{ kty: 'EC', crv: 'P-256', kid: CLIENT_KEY_ID, x: 'abc', y: 'def' }] }),
    ).toEqual([]);
    expect(alg).toBe('ES256');
    expect(validateJwks({ keys: [{ ...jwks.keys[0], alg: 'RS256' }] }).join('\n')).toMatch(
      /lacks a public ES256 P-256 key/,
    );
    expect(validateJwks({ keys: [{ ...jwks.keys[0], d: 'private' }] }).join('\n')).toMatch(
      /exposes a private key component/,
    );
    expect(validateJwks({ keys: [] })).toEqual(['jwks has no keys array']);
  });

  it('checks exact security headers and optional HTML cache-control', () => {
    const headers = new Headers({
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': "frame-ancestors 'none'",
      'x-frame-options': 'DENY',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin',
      'cache-control': 'private, no-store',
    });
    const html = inspectSecurityHeaders(headers, { expectHtmlCache: true });
    expect(html.errors).toEqual([]);
    expect(html.evidence).toContain('csp=frame-ancestors \'none\'');
    expect(html.evidence).toContain('cache=private, no-store');

    const json = inspectSecurityHeaders(
      new Headers({
        'content-security-policy': "frame-ancestors 'none'",
        'x-frame-options': 'DENY',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'same-origin',
      }),
    );
    expect(json.errors).toEqual([]);

    const missing = inspectSecurityHeaders(new Headers(), { expectHtmlCache: true });
    expect(missing.errors).toHaveLength(5);
    expect(missing.errors.join('\n')).toMatch(/content-security-policy/);
    expect(missing.errors.join('\n')).toMatch(/cache-control/);

    const wrong = inspectSecurityHeaders(
      new Headers({
        'content-security-policy': "frame-ancestors 'self'",
        'x-frame-options': 'SAMEORIGIN',
        'x-content-type-options': 'sniff',
        'referrer-policy': 'no-referrer',
        'cache-control': 'public, max-age=60',
      }),
      { expectHtmlCache: true },
    );
    expect(wrong.errors).toHaveLength(5);
  });

  it('redacts credential-shaped values in evidence and strips control characters', () => {
    const raw =
      'failed sid=secret-sid\n oauth_bind=secret-bind cookie=secret-cookie code=secret-code Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig';
    const safe = safeEvidence(raw);
    expect(safe).not.toContain('secret-sid');
    expect(safe).not.toContain('secret-bind');
    expect(safe).not.toContain('secret-cookie');
    expect(safe).not.toContain('secret-code');
    expect(safe).not.toContain('eyJhbGci');
    expect(safe).toContain('<redacted>');
    expect(safe).not.toContain('\n');

    expect(safeEvidence('x'.repeat(40), 12)).toHaveLength(12);
    expect(safeEvidence('x'.repeat(40), 12).endsWith('...')).toBe(true);
  });

  it('formats a pass/fail/skip table with redacted evidence', () => {
    const table = formatTable([
      { group: 'public', name: 'a check', status: 'PASS', evidence: '200 ok' },
      { group: 'account', name: 'b check', status: 'SKIP', evidence: 'missing state' },
      { group: 'public', name: 'c check', status: 'FAIL', evidence: 'sid=secret-value' },
    ]);
    expect(table).toContain('GROUP');
    expect(table).toContain('CHECK');
    expect(table).toContain('RESULT');
    expect(table).toContain('EVIDENCE');
    expect(table).toContain('PASS');
    expect(table).toContain('SKIP');
    expect(table).toContain('FAIL');
    expect(table).toContain('a check');
    expect(table).not.toContain('secret-value');
  });
});
