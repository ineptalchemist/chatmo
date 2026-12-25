import { describe, expect, it } from 'vitest';
import {
  avatarTint,
  handleLabel,
  profileHandleOrDid,
  profileInitial,
  profileName,
  profileSecondaryHandle,
  shortDid,
  shortDidTail,
} from './profile-display';

const DID = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';

describe('profile display helpers', () => {
  it('shortens DIDs in the two existing shapes', () => {
    expect(shortDid(DID)).toBe('did:plc:k72m…yf2a');
    expect(shortDid('did:plc:short')).toBe('did:plc:short');
    expect(shortDidTail(DID)).toBe('k72mqx4v5tz2…yf2a');
  });

  it('prefers display name, then @handle, then the shortened DID', () => {
    expect(profileName({ displayName: 'Alice', handle: 'alice.test' }, DID)).toBe('Alice');
    expect(profileName({ displayName: '  ', handle: 'alice.test' }, DID)).toBe('@alice.test');
    expect(profileName({ handle: 'alice.test' }, DID)).toBe('@alice.test');
    expect(profileName(undefined, DID)).toBe(shortDid(DID));
    expect(profileName(undefined, DID, shortDidTail)).toBe(shortDidTail(DID));
  });

  it('formats the secondary handle line and keeps the DID fallback', () => {
    expect(handleLabel({ handle: 'alice.test' })).toBe('@alice.test');
    expect(handleLabel({})).toBeUndefined();
    expect(profileHandleOrDid({ handle: 'alice.test' }, DID)).toBe('@alice.test');
    expect(profileHandleOrDid({}, DID)).toBe(shortDid(DID));
    expect(profileHandleOrDid(undefined, DID, shortDidTail)).toBe(shortDidTail(DID));
  });

  it('only adds a secondary handle when a display name is present', () => {
    expect(profileSecondaryHandle({ displayName: 'Alice', handle: 'alice.test' })).toBe('@alice.test');
    expect(profileSecondaryHandle({ handle: 'alice.test' })).toBeUndefined();
    expect(profileSecondaryHandle({ displayName: 'Alice' })).toBeUndefined();
    expect(profileSecondaryHandle(undefined)).toBeUndefined();
  });

  it('derives a stable initial from display name, handle or DID', () => {
    expect(profileInitial({ displayName: 'Alice', handle: 'alice.test' }, DID)).toBe('A');
    expect(profileInitial({ handle: 'bob.test' }, DID)).toBe('B');
    expect(profileInitial(undefined, DID)).toBe('D');
    expect(profileInitial({ displayName: '✨' }, DID)).toBe('D');
  });

  it('assigns the same fixed-pastel avatar tint for the same DID (D35 shared chips)', () => {
    const tints = ['gold', 'foam', 'rose', 'iris'] as const;
    for (const did of [DID, 'did:plc:someoneelse', 'did:plc:anothermember']) {
      expect(tints).toContain(avatarTint(did));
      expect(avatarTint(did)).toBe(avatarTint(did));
    }
    // Known fixture values shared by the profile button, identity header and
    // friends rows (hash * 31 + charCode mod 4 over ['rose','iris','foam','gold']).
    expect(avatarTint(DID)).toBe('rose');
    expect(avatarTint('did:plc:p4n7w3x2q6z5v4b3m2k7r6yf')).toBe('foam');
  });
});
