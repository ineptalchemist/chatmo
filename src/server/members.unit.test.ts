import { describe, expect, it } from 'vitest';
import {
  assertAllowlisted,
  buildMemberRoster,
  decodeMemberRecord,
  isAllowlisted,
  NOT_ALLOWLISTED_ERROR,
  type RosterRecord,
} from './members';

const alice = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
const bob = 'did:plc:p4n7w3x2q6z5v4b3m2k7r6yf';
const carol = 'did:plc:q3w5e7r9t2y4u6j8k2m4n6p7';
const addedAt = '2026-12-14T12:00:00.000Z';

function record(did: string, role = 'member'): RosterRecord {
  return { did, role, addedAt };
}

describe('member record decoding', () => {
  it('decodes a valid space.chatmo.member value into a roster record', () => {
    expect(
      decodeMemberRecord({
        $type: 'space.chatmo.member',
        subject: alice,
        role: 'admin',
        addedAt,
      }),
    ).toEqual({ did: alice, role: 'admin', addedAt });
  });

  it('returns null for values that do not validate against the lexicon', () => {
    expect(decodeMemberRecord(null)).toBeNull();
    expect(decodeMemberRecord({ subject: 'not-a-did', role: 'admin', addedAt })).toBeNull();
    expect(
      decodeMemberRecord({ $type: 'space.chatmo.member', subject: alice, addedAt }),
    ).toBeNull();
    expect(
      decodeMemberRecord({
        $type: 'space.chatmo.member',
        subject: alice,
        role: 'admin',
        addedAt: 'yesterday',
      }),
    ).toBeNull();
  });
});

describe('member roster building', () => {
  it('sorts by DID, keeps roles, and treats every roster entry as a writer (D18)', () => {
    const roster = buildMemberRoster([record(carol), record(alice, 'admin'), record(bob)]);
    expect(roster).toEqual([
      { did: alice, read: true, write: true, role: 'admin' },
      { did: bob, read: true, write: true, role: 'member' },
      { did: carol, read: true, write: true, role: 'member' },
    ]);
  });

  it('dedupes subjects without needing the writer set', () => {
    const roster = buildMemberRoster([record(alice, 'admin'), record(alice, 'member')]);
    expect(roster).toEqual([{ did: alice, read: true, write: true, role: 'admin' }]);
  });
});

describe('community allowlist', () => {
  const roster = [record(alice, 'admin'), record(bob)];

  it('allows DIDs present in the roster and refuses others', () => {
    expect(isAllowlisted(roster, bob)).toBe(true);
    expect(isAllowlisted(roster, carol)).toBe(false);
    expect(() => assertAllowlisted(roster, carol)).toThrow(NOT_ALLOWLISTED_ERROR);
    expect(() => assertAllowlisted(roster, bob)).not.toThrow();
  });

  it('always allows the space authority, even with an empty roster', () => {
    expect(isAllowlisted([], alice, alice)).toBe(true);
    expect(isAllowlisted([], bob, alice)).toBe(false);
    expect(isAllowlisted([], alice)).toBe(false);
    expect(() => assertAllowlisted([], bob, alice)).toThrow('not on the community allowlist');
  });

  it('allows the authority without an owner record when the roster is non-empty', () => {
    expect(isAllowlisted([record(bob)], alice, alice)).toBe(true);
    expect(isAllowlisted([record(bob)], carol, alice)).toBe(false);
  });

  it('refuses write:false roster entries even when the DID is listed', () => {
    const readOnly = [{ did: bob, write: false }, { did: alice, write: true }];
    expect(isAllowlisted(readOnly, bob)).toBe(false);
    expect(isAllowlisted(readOnly, alice, alice)).toBe(true);
    expect(() => assertAllowlisted(readOnly, bob)).toThrow(NOT_ALLOWLISTED_ERROR);
    expect(() => assertAllowlisted([{ did: bob }], bob)).not.toThrow();
  });
});
