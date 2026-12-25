// atproto service-auth JWT verification for the thin chatmo service (D34, #98).
// Native clients mint short-lived tokens from their own PDS with
// com.atproto.server.getServiceAuth (aud = did:web:chatmo.space#chatmo,
// lxm = endpoint NSID). The token never gives chatmo a session or long-lived
// credential; the issuer's DID document #atproto key verifies each request.
// Tests: service-auth.unit.test.ts, rendezvous-xrpc.unit.test.ts.
import { parseMultikey, verifySignatureUtf8 } from '@atproto/crypto';
import { createDidResolver } from '@atproto-labs/did-resolver';
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { CHATMO_SERVICE_AUDIENCE } from './well-known';
import { isRendezvousDid } from './rendezvous';

export type ServiceAuthErrorCode =
  | 'MissingToken'
  | 'InvalidToken'
  | 'InvalidAudience'
  | 'InvalidLxm'
  | 'InvalidTime'
  | 'ReplayedToken'
  | 'ResolutionFailed'
  | 'Busy';

const STATUS: Record<ServiceAuthErrorCode, number> = {
  MissingToken: 401,
  InvalidToken: 401,
  InvalidAudience: 401,
  InvalidLxm: 401,
  InvalidTime: 401,
  ReplayedToken: 401,
  ResolutionFailed: 503,
  Busy: 503,
};

export class ServiceAuthError extends Error {
  readonly code: ServiceAuthErrorCode;
  readonly status: number;
  constructor(code: ServiceAuthErrorCode) {
    super('service auth failed');
    this.name = 'ServiceAuthError';
    this.code = code;
    this.status = STATUS[code];
  }
}

export interface VerifiedServiceAuth {
  issuerDid: string;
  lxm: string;
  jti: string;
  expiresAt: string;
}

export interface ServiceAuthVerifierOptions {
  now?: () => number;
  resolveDid?: (did: string) => Promise<unknown>;
  maxTokenAgeMs?: number;
  clockSkewMs?: number;
  maxReplayEntries?: number;
}

const MAX_TOKEN_LENGTH = 8192;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

function decodeJsonSegment(segment: string): Record<string, unknown> {
  if (!BASE64URL.test(segment)) throw new ServiceAuthError('InvalidToken');
  const bytes = Buffer.from(segment, 'base64url');
  if (bytes.length === 0 || bytes.toString('base64url') !== segment) {
    throw new ServiceAuthError('InvalidToken');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new ServiceAuthError('InvalidToken');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ServiceAuthError('InvalidToken');
  }
  return parsed as Record<string, unknown>;
}

// Non-public IPv4 ranges: loopback, private, CGNAT, link-local, documentation,
// benchmarking and multicast/reserved space.
const BLOCKED_IPS = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  BLOCKED_IPS.addSubnet(network, prefix, 'ipv4');
}
// Non-public IPv6 ranges. IPv4-compatible (::/96), NAT64 (64:ff9b::/96) and
// 6to4 (2002::/16) can embed an IPv4 address in hex or expanded form; block
// the whole prefix rather than matching only dotted IPv4-mapped strings.
for (const [network, prefix] of [
  ['::', 96],
  ['64:ff9b::', 96],
  ['100::', 64],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  BLOCKED_IPS.addSubnet(network, prefix, 'ipv6');
}
// IPv4-mapped IPv6 (::ffff:0:0/96) is checked on its own: Node's BlockList
// matches IPv4 lookups against mapped IPv6 rules, so adding it to BLOCKED_IPS
// would block every IPv4 address. Fail closed on all mapped forms instead of
// matching only dotted ones.
const MAPPED_IPV6 = new BlockList();
MAPPED_IPV6.addSubnet('::ffff:0:0', 96, 'ipv6');

export function isPublicIp(address: string): boolean {
  const bare = address.includes('%') ? address.slice(0, address.indexOf('%')) : address;
  const family = isIP(bare);
  if (family === 4) return !BLOCKED_IPS.check(bare, 'ipv4');
  if (family === 6) {
    if (MAPPED_IPV6.check(bare, 'ipv6')) return false;
    return !BLOCKED_IPS.check(bare, 'ipv6');
  }
  return false;
}

async function safeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('invalid URL');
  }
  if (url.protocol !== 'https:') throw new Error('https required');
  if (url.port && url.port !== '443') throw new Error('default https port required');
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost')) {
    throw new Error('blocked host');
  }
  if (isIP(host)) {
    if (!isPublicIp(host)) throw new Error('blocked address');
  } else {
    const addresses = await lookup(host, { all: true, verbatim: true });
    if (addresses.length === 0 || addresses.some((entry) => !isPublicIp(entry.address))) {
      throw new Error('blocked address');
    }
  }
  return fetch(input, { ...(init ?? {}), redirect: 'error' });
}

let defaultResolver: ReturnType<typeof createDidResolver> | undefined;

function getDefaultResolver(): ReturnType<typeof createDidResolver> {
  defaultResolver ??= createDidResolver({
    fetch: safeFetch as never,
    allowHttp: false,
  });
  return defaultResolver;
}

export async function resolveDidDocument(did: string): Promise<unknown> {
  const resolver = getDefaultResolver();
  return resolver.resolve(did as never, { signal: AbortSignal.timeout(5000) });
}

function extractAtprotoKey(doc: unknown, issuerDid: string): string {
  if (!doc || typeof doc !== 'object') throw new ServiceAuthError('InvalidToken');
  const record = doc as { id?: unknown; verificationMethod?: unknown };
  if (record.id !== issuerDid || !Array.isArray(record.verificationMethod)) {
    throw new ServiceAuthError('InvalidToken');
  }
  const matches = record.verificationMethod.filter((method) => {
    if (!method || typeof method !== 'object') return false;
    const id = (method as { id?: unknown }).id;
    return id === `${issuerDid}#atproto` || id === '#atproto';
  });
  if (matches.length !== 1) throw new ServiceAuthError('InvalidToken');
  const publicKeyMultibase = (matches[0] as { publicKeyMultibase?: unknown }).publicKeyMultibase;
  if (typeof publicKeyMultibase !== 'string' || publicKeyMultibase.length === 0) {
    throw new ServiceAuthError('InvalidToken');
  }
  return publicKeyMultibase;
}

export class ServiceAuthVerifier {
  private readonly now: () => number;
  private readonly resolveDid: (did: string) => Promise<unknown>;
  private readonly maxTokenAgeMs: number;
  private readonly clockSkewMs: number;
  private readonly maxReplayEntries: number;
  private readonly replay = new Map<string, number>();

  constructor(options: ServiceAuthVerifierOptions = {}) {
    this.now = options.now ?? Date.now;
    this.resolveDid = options.resolveDid ?? resolveDidDocument;
    this.maxTokenAgeMs = options.maxTokenAgeMs ?? 60 * 60 * 1000;
    this.clockSkewMs = options.clockSkewMs ?? 60 * 1000;
    this.maxReplayEntries = options.maxReplayEntries ?? 100_000;
  }

  private pruneReplay(nowMs: number): void {
    for (const [key, expiresAtMs] of this.replay) {
      if (expiresAtMs <= nowMs) this.replay.delete(key);
    }
  }

  async verifyAuthorizationHeader(
    header: string | null | undefined,
    expectedLxm: string,
  ): Promise<VerifiedServiceAuth> {
    if (typeof header !== 'string' || header.trim().length === 0) {
      throw new ServiceAuthError('MissingToken');
    }
    const match = /^Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(header.trim());
    if (!match) {
      if (/^Bearer\s/i.test(header.trim())) throw new ServiceAuthError('InvalidToken');
      throw new ServiceAuthError('MissingToken');
    }
    return this.verifyToken(match[1], expectedLxm);
  }

  async verifyToken(token: string, expectedLxm: string): Promise<VerifiedServiceAuth> {
    if (!expectedLxm) throw new ServiceAuthError('InvalidLxm');
    if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
      throw new ServiceAuthError('InvalidToken');
    }
    const parts = token.split('.');
    if (parts.length !== 3) throw new ServiceAuthError('InvalidToken');
    const [headerSeg, payloadSeg, signatureSeg] = parts;
    const header = decodeJsonSegment(headerSeg);
    const payload = decodeJsonSegment(payloadSeg);

    const alg = header.alg;
    if (alg !== 'ES256K' && alg !== 'ES256') throw new ServiceAuthError('InvalidToken');
    if (header.typ !== undefined) {
      if (typeof header.typ !== 'string' || header.typ.toLowerCase() !== 'jwt') {
        throw new ServiceAuthError('InvalidToken');
      }
    }

    const iss = payload.iss;
    if (!isRendezvousDid(iss)) throw new ServiceAuthError('InvalidToken');
    if (payload.aud !== CHATMO_SERVICE_AUDIENCE) throw new ServiceAuthError('InvalidAudience');
    if (payload.lxm !== expectedLxm) throw new ServiceAuthError('InvalidLxm');
    if (header.kid !== undefined) {
      if (header.kid !== `${iss}#atproto` && header.kid !== '#atproto') {
        throw new ServiceAuthError('InvalidToken');
      }
    }

    const iat = payload.iat;
    const exp = payload.exp;
    if (
      typeof iat !== 'number' ||
      typeof exp !== 'number' ||
      !Number.isSafeInteger(iat) ||
      !Number.isSafeInteger(exp)
    ) {
      throw new ServiceAuthError('InvalidTime');
    }
    const nowMs = this.now();
    const iatMs = iat * 1000;
    const expMs = exp * 1000;
    if (expMs <= nowMs || iatMs > nowMs + this.clockSkewMs || expMs <= iatMs) {
      throw new ServiceAuthError('InvalidTime');
    }
    if (expMs - iatMs > this.maxTokenAgeMs) throw new ServiceAuthError('InvalidTime');

    const jti = payload.jti;
    if (typeof jti !== 'string' || jti.length < 1 || jti.length > 512) {
      throw new ServiceAuthError('InvalidToken');
    }

    let doc: unknown;
    try {
      doc = await this.resolveDid(iss);
    } catch {
      throw new ServiceAuthError('ResolutionFailed');
    }
    const publicKeyMultibase = extractAtprotoKey(doc, iss);
    let keyAlg: string;
    try {
      keyAlg = parseMultikey(publicKeyMultibase).jwtAlg;
    } catch {
      throw new ServiceAuthError('InvalidToken');
    }
    if (keyAlg !== alg) throw new ServiceAuthError('InvalidToken');

    let signatureOk = false;
    try {
      signatureOk = await verifySignatureUtf8(`did:key:${publicKeyMultibase}`, `${headerSeg}.${payloadSeg}`, signatureSeg);
    } catch {
      signatureOk = false;
    }
    if (!signatureOk) throw new ServiceAuthError('InvalidToken');

    const replayKey = `${iss}\u0000${jti}`;
    this.pruneReplay(nowMs);
    if (this.replay.has(replayKey)) throw new ServiceAuthError('ReplayedToken');
    if (this.replay.size >= this.maxReplayEntries) throw new ServiceAuthError('Busy');
    this.replay.set(replayKey, expMs);

    return {
      issuerDid: iss,
      lxm: expectedLxm,
      jti,
      expiresAt: new Date(expMs).toISOString(),
    };
  }
}

export function createServiceAuthVerifier(options: ServiceAuthVerifierOptions = {}): ServiceAuthVerifier {
  return new ServiceAuthVerifier(options);
}
