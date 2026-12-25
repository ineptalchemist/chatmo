// Android App Links Digital Asset Links file (#96, D36). Served at
// https://chatmo.space/.well-known/assetlinks.json.
//
// The release signing certificate SHA-256 fingerprints come from
// CHATMO_ANDROID_SIGNING_SHA256 (comma-separated, colon or no-colon form).
// Until a release keystore exists the env var is unset and the document is the
// valid empty placeholder `[]`; no fingerprint or key material is committed.

export const ANDROID_PACKAGE_NAME = 'space.chatmo';
export const ANDROID_APP_LINKS_RELATION = 'delegate_permission/common.handle_all_urls';
export const ANDROID_SIGNING_SHA256_ENV = 'CHATMO_ANDROID_SIGNING_SHA256';
export const ASSET_LINKS_CACHE_CONTROL = 'public, max-age=300';

// Accepts a 64-hex SHA-256 digest with optional colon separators between every
// byte pair; normalizes to Android's uppercase colon-separated form.
export function normalizeSigningFingerprint(raw: string): string | null {
  const value = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(value)) {
    return value.toUpperCase().match(/../g)!.join(':');
  }
  if (/^(?:[0-9a-fA-F]{2}:){31}[0-9a-fA-F]{2}$/.test(value)) {
    return value.toUpperCase();
  }
  return null;
}

export interface ParsedSigningFingerprints {
  fingerprints: string[];
  invalid: string[];
}

export function parseSigningFingerprints(raw: string | undefined): ParsedSigningFingerprints {
  if (raw === undefined) return { fingerprints: [], invalid: [] };
  const fingerprints: string[] = [];
  const invalid: string[] = [];
  for (const part of raw.split(',')) {
    const entry = part.trim();
    if (entry === '') continue;
    const normalized = normalizeSigningFingerprint(entry);
    if (normalized === null) {
      invalid.push(entry);
    } else if (!fingerprints.includes(normalized)) {
      fingerprints.push(normalized);
    }
  }
  return { fingerprints, invalid };
}

export interface AssetLinksEntry {
  relation: string[];
  target: {
    namespace: 'android_app';
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
}

function assetLinksDocument(fingerprints: string[]): AssetLinksEntry[] {
  if (fingerprints.length === 0) return [];
  return [
    {
      relation: [ANDROID_APP_LINKS_RELATION],
      target: {
        namespace: 'android_app',
        package_name: ANDROID_PACKAGE_NAME,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}

// Any malformed configured value fails closed to the empty placeholder `[]`
// (never echo the invalid value), so a partly-valid set cannot silently
// publish an incomplete App Links verification list.
export function assetLinksDocumentForEnv(env: NodeJS.ProcessEnv = process.env): AssetLinksEntry[] {
  const parsed = parseSigningFingerprints(env[ANDROID_SIGNING_SHA256_ENV]);
  if (parsed.invalid.length > 0) return [];
  return assetLinksDocument(parsed.fingerprints);
}

export function assetLinksResponse(method = 'GET', env: NodeJS.ProcessEnv = process.env): Response {
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('method not allowed', {
      status: 405,
      headers: {
        allow: 'GET, HEAD',
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'no-store',
      },
    });
  }
  const body = JSON.stringify(assetLinksDocumentForEnv(env));
  return new Response(method === 'HEAD' ? null : body, {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': ASSET_LINKS_CACHE_CONTROL,
    },
  });
}
