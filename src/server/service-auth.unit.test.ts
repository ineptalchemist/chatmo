import { randomUUID } from 'node:crypto';
import { P256Keypair, Secp256k1Keypair, formatMultikey } from '@atproto/crypto';
import { describe, expect, it } from 'vitest';
import { CHATMO_SERVICE_AUDIENCE } from './well-known';
import {
  ServiceAuthError,
  ServiceAuthVerifier,
  isPublicIp,
  type ServiceAuthErrorCode,
} from './service-auth';

const ISSUER = 'did:plc:issuer';
const OTHER_ISSUER = 'did:plc:other';
const LXM = 'space.chatmo.inviteList';
const START = 1_800_000_000_000;

type Keypair = Secp256k1Keypair | P256Keypair;

function didDoc(did: string, keypair: Keypair) {
  return {
    '@context': ['https://www.w3.org/ns/did/v1'],
    id: did,
    verificationMethod: [
      {
        id: `${did}#atproto`,
        type: 'Multikey',
        controller: did,
        publicKeyMultibase: formatMultikey(keypair.jwtAlg, keypair.publicKeyBytes()),
      },
    ],
  };
}

function b64json(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

async function signToken(
  keypair: Keypair,
  nowMs: number,
  overrides: Record<string, unknown> = {},
  headerOverrides: Record<string, unknown> = {},
): Promise<string> {
  const nowSec = Math.floor(nowMs / 1000);
  const header = { alg: keypair.jwtAlg, typ: 'JWT', ...headerOverrides };
  const payload = {
    iss: ISSUER,
    aud: CHATMO_SERVICE_AUDIENCE,
    lxm: LXM,
    iat: nowSec,
    exp: nowSec + 60,
    jti: randomUUID(),
    ...overrides,
  };
  const signingInput = `${b64json(header)}.${b64json(payload)}`;
  const sig = await keypair.sign(new TextEncoder().encode(signingInput));
  return `${signingInput}.${Buffer.from(sig).toString('base64url')}`;
}

function makeVerifier(now: () => number, docs = new Map<string, unknown>()) {
  return new ServiceAuthVerifier({
    now,
    resolveDid: async (did) => {
      if (!docs.has(did)) throw new Error('not found');
      return docs.get(did);
    },
  });
}

async function expectCode(promise: Promise<unknown>, code: ServiceAuthErrorCode) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ServiceAuthError);
    expect((error as ServiceAuthError).code).toBe(code);
    return error as ServiceAuthError;
  }
  throw new Error(`expected ServiceAuthError ${code}`);
}

describe('ServiceAuthVerifier', () => {
  it('accepts a valid ES256K service-auth token and returns the issuer DID', async () => {
    const keypair = await Secp256k1Keypair.create({ exportable: true });
    let now = START;
    const verifier = makeVerifier(() => now, new Map([[ISSUER, didDoc(ISSUER, keypair)]]));
    const token = await signToken(keypair, now);
    const verified = await verifier.verifyAuthorizationHeader(`Bearer ${token}`, LXM);
    expect(verified).toMatchObject({ issuerDid: ISSUER, lxm: LXM });
    expect(verified.expiresAt).toBe(new Date(Math.floor(now / 1000) * 1000 + 60_000).toISOString());
    expect(verified.jti.length).toBeGreaterThan(0);
  });

  it('accepts P-256 (ES256) service-auth tokens', async () => {
    const keypair = await P256Keypair.create({ exportable: true });
    const now = START;
    const verifier = makeVerifier(() => now, new Map([[ISSUER, didDoc(ISSUER, keypair)]]));
    const token = await signToken(keypair, now);
    const verified = await verifier.verifyToken(token, LXM);
    expect(verified.issuerDid).toBe(ISSUER);
  });

  it('requires bearer auth, exact aud/lxm, and valid claims', async () => {
    const keypair = await Secp256k1Keypair.create({ exportable: true });
    const now = START;
    const verifier = makeVerifier(() => now, new Map([[ISSUER, didDoc(ISSUER, keypair)]]));
    await expectCode(verifier.verifyAuthorizationHeader(null, LXM), 'MissingToken');
    await expectCode(verifier.verifyAuthorizationHeader('Basic abc', LXM), 'MissingToken');
    await expectCode(verifier.verifyAuthorizationHeader('Bearer', LXM), 'MissingToken');
    await expectCode(verifier.verifyAuthorizationHeader('Bearer abc', LXM), 'InvalidToken');
    await expectCode(verifier.verifyToken(await signToken(keypair, now, { aud: 'did:web:chatmo.space' }), LXM), 'InvalidAudience');
    await expectCode(verifier.verifyToken(await signToken(keypair, now, { aud: CHATMO_SERVICE_AUDIENCE }), 'space.chatmo.inviteCreate'), 'InvalidLxm');
    await expectCode(verifier.verifyToken(await signToken(keypair, now, { lxm: undefined }), LXM), 'InvalidLxm');
    await expectCode(verifier.verifyToken(await signToken(keypair, now, { jti: undefined }), LXM), 'InvalidToken');
    await expectCode(verifier.verifyToken(await signToken(keypair, now, { jti: '' }), LXM), 'InvalidToken');
    await expectCode(verifier.verifyToken(await signToken(keypair, now, { iss: 'bad' }), LXM), 'InvalidToken');
    await expectCode(verifier.verifyToken(await signToken(keypair, now, { exp: 123 }), LXM), 'InvalidTime');
    await expectCode(verifier.verifyToken(await signToken(keypair, now, { iat: '1' }), LXM), 'InvalidTime');
    await expectCode(verifier.verifyToken(await signToken(keypair, now, { exp: Math.floor(now / 1000) - 1, iat: Math.floor(now / 1000) - 60 }), LXM), 'InvalidTime');
    const future = Math.floor(now / 1000) + 61;
    await expectCode(verifier.verifyToken(await signToken(keypair, now, { iat: future, exp: future + 60 }), LXM), 'InvalidTime');
    await expectCode(verifier.verifyToken(await signToken(keypair, now, { iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 3601 }), LXM), 'InvalidTime');
  });

  it('rejects token type, alg/key mismatches, bad signatures and wrong kid', async () => {
    const keypair = await Secp256k1Keypair.create({ exportable: true });
    const other = await Secp256k1Keypair.create({ exportable: true });
    const p256 = await P256Keypair.create({ exportable: true });
    const now = START;
    const verifier = makeVerifier(() => now, new Map([[ISSUER, didDoc(ISSUER, keypair)]]));
    await expectCode(verifier.verifyToken(await signToken(keypair, now, {}, { typ: 'at+jwt' }), LXM), 'InvalidToken');
    await expectCode(verifier.verifyToken(await signToken(keypair, now, {}, { typ: 'refresh+jwt' }), LXM), 'InvalidToken');
    await expectCode(verifier.verifyToken(await signToken(keypair, now, {}, { alg: 'none' }), LXM), 'InvalidToken');
    await expectCode(verifier.verifyToken(await signToken(keypair, now, {}, { alg: 'ES256' }), LXM), 'InvalidToken');
    await expectCode(verifier.verifyToken(await signToken(p256, now, {}, { alg: 'ES256K' }), LXM), 'InvalidToken');
    await expectCode(verifier.verifyToken(await signToken(keypair, now, {}, { kid: 'did:key:wrong' }), LXM), 'InvalidToken');
    const validKid = await signToken(keypair, now, {}, { kid: '#atproto' });
    expect((await verifier.verifyToken(validKid, LXM)).issuerDid).toBe(ISSUER);
    // Token signed by another key for the same DID.
    await expectCode(verifier.verifyToken(await signToken(other, now), LXM), 'InvalidToken');
    // Tampered payload.
    const token = await signToken(keypair, now);
    const parts = token.split('.');
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    payload.jti = randomUUID();
    const tampered = `${parts[0]}.${b64json(payload)}.${parts[2]}`;
    await expectCode(verifier.verifyToken(tampered, LXM), 'InvalidToken');
    // No typ is acceptable.
    const noTyp = await signToken(keypair, now, {}, { typ: undefined });
    expect((await verifier.verifyToken(noTyp, LXM)).issuerDid).toBe(ISSUER);
  });

  it('rejects replayed jti tokens and allows the same jti from a different issuer', async () => {
    const alice = await Secp256k1Keypair.create({ exportable: true });
    const bob = await Secp256k1Keypair.create({ exportable: true });
    const now = START;
    const docs = new Map<string, unknown>([
      [ISSUER, didDoc(ISSUER, alice)],
      [OTHER_ISSUER, didDoc(OTHER_ISSUER, bob)],
    ]);
    const verifier = makeVerifier(() => now, docs);
    const jti = randomUUID();
    const token = await signToken(alice, now, { jti });
    expect((await verifier.verifyToken(token, LXM)).issuerDid).toBe(ISSUER);
    await expectCode(verifier.verifyToken(token, LXM), 'ReplayedToken');
    await expectCode(verifier.verifyToken(await signToken(alice, now, { jti }), LXM), 'ReplayedToken');
    expect((await verifier.verifyToken(await signToken(bob, now, { iss: OTHER_ISSUER, jti }), LXM)).issuerDid).toBe(OTHER_ISSUER);
    const fresh = await signToken(alice, now, { jti: randomUUID() });
    expect((await verifier.verifyToken(fresh, LXM)).issuerDid).toBe(ISSUER);
  });

  it('fails closed on DID resolution, key rotation and malformed DID documents', async () => {
    const keypair = await Secp256k1Keypair.create({ exportable: true });
    const rotated = await Secp256k1Keypair.create({ exportable: true });
    const now = START;
    const docs = new Map<string, unknown>([[ISSUER, didDoc(ISSUER, keypair)]]);
    const verifier = makeVerifier(() => now, docs);
    const oldToken = await signToken(keypair, now);
    docs.clear();
    await expectCode(verifier.verifyToken(oldToken, LXM), 'ResolutionFailed');
    docs.set(ISSUER, didDoc(ISSUER, rotated));
    await expectCode(verifier.verifyToken(await signToken(keypair, now), LXM), 'InvalidToken');
    docs.set(ISSUER, { id: ISSUER, verificationMethod: [] });
    await expectCode(verifier.verifyToken(await signToken(rotated, now), LXM), 'InvalidToken');
    docs.set(ISSUER, { id: 'did:plc:someone-else', verificationMethod: [] });
    await expectCode(verifier.verifyToken(await signToken(rotated, now), LXM), 'InvalidToken');
    docs.set(ISSUER, didDoc(ISSUER, rotated));
    expect((await verifier.verifyToken(await signToken(rotated, now), LXM)).issuerDid).toBe(ISSUER);
  });

  it('blocks non-public addresses in the DID resolver fetch policy', () => {
    for (const address of [
      '127.0.0.1',
      '10.0.0.1',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.1.1',
      '100.64.0.1',
      '203.0.113.5',
      '224.0.0.1',
      '::1',
      'fc00::1',
      'fe80::1',
      'fe80::1%eth0',
      'ff02::1',
      '2001:db8::1',
      // IPv4-mapped, IPv4-compatible, NAT64 and 6to4 forms must not pass as
      // public just because the embedded IPv4 address is not dotted.
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '0:0:0:0:0:ffff:7f00:1',
      '::127.0.0.1',
      '::7f00:1',
      '::ffff:10.0.0.1',
      '64:ff9b::7f00:1',
      '2002:7f00:1::',
    ]) {
      expect(isPublicIp(address), address).toBe(false);
    }
    expect(isPublicIp('8.8.8.8')).toBe(true);
    expect(isPublicIp('2001:4860:4860::8888')).toBe(true);
    expect(isPublicIp('2606:4700:4700::1111')).toBe(true);
    expect(isPublicIp('not-an-ip')).toBe(false);
  });
});
