import { describe, expect, it } from 'vitest';
import {
  ANDROID_PACKAGE_NAME,
  ASSET_LINKS_CACHE_CONTROL,
  ANDROID_SIGNING_SHA256_ENV,
  assetLinksDocumentForEnv,
  assetLinksResponse,
  normalizeSigningFingerprint,
  parseSigningFingerprints,
} from './assetlinks';

const HEX = '0123456789abcdef'.repeat(4);
const COLON = HEX.toUpperCase().match(/../g)!.join(':');

describe('Android App Links assetlinks.json (#96)', () => {
  it('returns the empty placeholder when no signing fingerprint is configured', async () => {
    for (const value of [undefined, '', '   ', ' , ']) {
      const env = value === undefined ? {} : { [ANDROID_SIGNING_SHA256_ENV]: value };
      expect(assetLinksDocumentForEnv(env)).toEqual([]);
      const res = assetLinksResponse('GET', env);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(res.headers.get('cache-control')).toBe(ASSET_LINKS_CACHE_CONTROL);
      expect(await res.json()).toEqual([]);
    }
  });

  it('normalizes colon and no-colon SHA-256 fingerprints', () => {
    expect(normalizeSigningFingerprint(HEX)).toBe(COLON);
    expect(normalizeSigningFingerprint(COLON)).toBe(COLON);
    expect(normalizeSigningFingerprint(COLON.toLowerCase())).toBe(COLON);
    expect(normalizeSigningFingerprint(` ${HEX} `)).toBe(COLON);
    expect(normalizeSigningFingerprint('not-a-fingerprint')).toBeNull();
    expect(normalizeSigningFingerprint(HEX.slice(0, 63))).toBeNull();
    expect(normalizeSigningFingerprint(`${HEX}00`)).toBeNull();
    expect(normalizeSigningFingerprint(COLON.replaceAll(':', '').slice(0, 63))).toBeNull();
    expect(normalizeSigningFingerprint(COLON.replace(':', '-'))).toBeNull();
  });

  it('emits the Digital Asset Links entry for space.chatmo with normalized fingerprints', async () => {
    const second = 'f'.repeat(64);
    const secondColon = 'FF'.repeat(32).match(/../g)!.join(':');
    const env = { [ANDROID_SIGNING_SHA256_ENV]: `${HEX}, ${second}` };
    expect(parseSigningFingerprints(env[ANDROID_SIGNING_SHA256_ENV])).toEqual({
      fingerprints: [COLON, secondColon],
      invalid: [],
    });
    expect(ANDROID_PACKAGE_NAME).toBe('space.chatmo');
    expect(assetLinksDocumentForEnv(env)).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'space.chatmo',
          sha256_cert_fingerprints: [COLON, secondColon],
        },
      },
    ]);

    const res = assetLinksResponse('GET', env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(assetLinksDocumentForEnv(env));
    const head = assetLinksResponse('HEAD', env);
    expect(head.status).toBe(200);
    expect(head.body).toBeNull();
  });

  it('dedupes repeated fingerprints given in both forms', () => {
    const env = { [ANDROID_SIGNING_SHA256_ENV]: `${HEX},${COLON},${HEX}` };
    expect(assetLinksDocumentForEnv(env)[0]?.target.sha256_cert_fingerprints).toEqual([COLON]);
  });

  it('rejects invalid values safely without echoing them', async () => {
    for (const value of ['not-a-fingerprint', HEX.slice(0, 63), 'zz'.repeat(32), `${HEX}:${HEX}`]) {
      const env = { [ANDROID_SIGNING_SHA256_ENV]: value };
      expect(assetLinksDocumentForEnv(env)).toEqual([]);
      const res = assetLinksResponse('GET', env);
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toBe('[]');
      expect(text).not.toContain(value.slice(0, 8));
    }
    // A mixed value fails closed rather than publishing a partial list.
    const mixed = { [ANDROID_SIGNING_SHA256_ENV]: `${HEX},bad` };
    expect(assetLinksDocumentForEnv(mixed)).toEqual([]);
    expect(parseSigningFingerprints(mixed[ANDROID_SIGNING_SHA256_ENV]).invalid).toEqual(['bad']);
  });

  it('rejects methods other than GET/HEAD', () => {
    const post = assetLinksResponse('POST', {});
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET, HEAD');
  });
});
