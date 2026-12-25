// atproto service-auth JWT verification for the thin chatmo service (D34, #98).
// Native clients mint short-lived tokens from their own PDS with
// com.atproto.server.getServiceAuth (aud = did:web:chatmo.space#chatmo,
// lxm = endpoint NSID). The token never gives chatmo a session or long-lived
// credential; the issuer's DID document #atproto key verifies each request.
import { parseMultikey, verifySignatureUtf8 } from '@atproto/crypto';
import { createDidResolver } from '@atproto-labs/did-resolver';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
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

function isPublicIpv4(address: string): boolean {
  const parts = address.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return false;
  if (a === 192 && b === 168) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && parts[2] === 100) return false;
  if (a === 203 && b === 0 && parts[2] === 113) return false;
  return true;
}

function isPublicIpv6(input: string): boolean {
  const address = input.toLowerCase().split('%')[0];
  if (address === '::' || address === '::1') return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (mapped) return isPublicIpv4(mapped[1]);
  if (/^(fc|fd)/.test(address)) return false;
  if (/^fe[89ab]/.test(address)) return false;
  if (/^ff/.test(address)) return false;
  if (/^2001:db8:/.test(address)) return false;
  if (/^100::/.test(address)) return false;
  return true;
}

export function isPublicIp(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return isPublicIpv4(address);
  if (family === 6) return isPublicIpv6(address);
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
