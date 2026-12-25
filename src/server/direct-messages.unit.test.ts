// D39 direct-message addressing and pure merge/sort helpers.
// Tests: direct-messages.unit.test.ts (service methods are covered by
// test/protocol/space-service.test.ts).
import { describe, expect, it } from 'vitest';
import {
  compareDirectMessages,
  directMessageUriFor,
  directSpaceUriFor,
  isDirectSpaceNotFoundError,
  isSpaceAlreadyExistsError,
  mergeDirectMessages,
  pairDirectKey,
  sortDirectThreads,
} from './space';
import type { DirectMessageItem, DirectThreadItem } from './space-view';

const alice = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
const bob = 'did:plc:p4n7w3x2q6z5v4b3m2k7r6yf';
const carol = 'did:plc:q3w5e7r9t2y4u6j8k2m4n6p7';

function item(
  repo: string,
  rkey: string,
  createdAt: string,
  peerDid = repo === alice ? bob : alice,
): DirectMessageItem {
  return {
    repo,
    rkey,
    text: `message ${rkey}`,
    createdAt,
    uri: directMessageUriFor(repo, peerDid, rkey),
  };
}

describe('pairDirectKey (D39)', () => {
  it('hashes the ordered pair with the domain suffix to dm- + 16 hex bytes', () => {
    expect(pairDirectKey(alice, bob)).toBe('dm-901f824445e483091a4fed002f8bcac7');
    expect(pairDirectKey(alice, carol)).toBe('dm-004d279a069fdf831312ee0b98447f5c');
    expect(pairDirectKey(alice, bob)).toMatch(/^dm-[0-9a-f]{32}$/);
  });

  it('is symmetric and differs per peer', () => {
    expect(pairDirectKey(bob, alice)).toBe(pairDirectKey(alice, bob));
    expect(pairDirectKey(bob, carol)).toBe(pairDirectKey(carol, bob));
    expect(pairDirectKey(alice, bob)).not.toBe(pairDirectKey(alice, carol));
  });
});

describe('direct space and message URIs (D39)', () => {
  it('uses the shared pair key under either author authority', () => {
    expect(directSpaceUriFor(alice, bob)).toBe(
      `at:space/${alice}/space.chatmo.direct/dm-901f824445e483091a4fed002f8bcac7`,
    );
    expect(directSpaceUriFor(bob, alice)).toBe(
      `at:space/${bob}/space.chatmo.direct/dm-901f824445e483091a4fed002f8bcac7`,
    );
  });

  it('appends the author repo, collection and rkey to the outbox URI', () => {
    expect(directMessageUriFor(alice, bob, '3jzf7z2k3q2')).toBe(
      `at:space/${alice}/space.chatmo.direct/dm-901f824445e483091a4fed002f8bcac7/${alice}/space.chatmo.message/3jzf7z2k3q2`,
    );
  });
});

describe('direct thread merge order (D39)', () => {
  it('merges both outboxes ascending by createdAt then uri without mutating inputs', () => {
    const own = [
      item(alice, '3jzf7z2k3q2', '2026-12-25T10:00:02.000Z'),
      item(alice, '3jzf7z2k3q1', '2026-12-25T09:00:00.000Z'),
    ];
    const peer = [item(bob, '3jzf7z2k3q3', '2026-12-25T10:00:01.000Z')];
    const ownBefore = [...own];
    const peerBefore = [...peer];

    const merged = mergeDirectMessages(own, peer);
    expect(merged.map((entry) => entry.rkey)).toEqual([
      '3jzf7z2k3q1',
      '3jzf7z2k3q3',
      '3jzf7z2k3q2',
    ]);
    expect(own).toEqual(ownBefore);
    expect(peer).toEqual(peerBefore);
  });

  it('tie-breaks equal timestamps by uri and sorts invalid timestamps first', () => {
    const early = item(alice, '3jzf7z2k3q1', '2026-12-25T10:00:00.000Z');
    const peerTie = item(bob, '3jzf7z2k3q2', '2026-12-25T10:00:00.000Z');
    const invalid = item(alice, '3jzf7z2k3q0', 'not-a-date');

    const merged = mergeDirectMessages([peerTie], [invalid, early]);
    expect(merged.map((entry) => entry.rkey)).toEqual([
      '3jzf7z2k3q0',
      '3jzf7z2k3q1',
      '3jzf7z2k3q2',
    ]);
    expect(compareDirectMessages(early, peerTie)).toBeLessThan(0);
  });

  it('orders inbox threads newest last-message first', () => {
    const older = item(alice, '3jzf7z2k3q1', '2026-12-25T09:00:00.000Z');
    const newer = item(alice, '3jzf7z2k3q2', '2026-12-25T11:00:00.000Z');
    const middle = item(alice, '3jzf7z2k3q3', '2026-12-25T10:00:00.000Z');
    const thread = (peerDid: string, lastMessage: DirectMessageItem): DirectThreadItem => ({
      peerDid,
      messages: [lastMessage],
      lastMessage,
      lastMessageAt: lastMessage.createdAt,
    });
    const threads = [
      thread(bob, older),
      thread(carol, newer),
      thread('did:plc:third', middle),
    ];

    const sorted = sortDirectThreads(threads);
    expect(sorted.map((entry) => entry.peerDid)).toEqual([carol, 'did:plc:third', bob]);
    expect(threads.map((entry) => entry.peerDid)).toEqual([bob, carol, 'did:plc:third']);
  });
});

describe('direct error helpers', () => {
  it('treats only SpaceNotFound as an absent/denied outbox', () => {
    expect(isDirectSpaceNotFoundError({ error: 'SpaceNotFound', status: 400 })).toBe(true);
    expect(isDirectSpaceNotFoundError({ error: 'Forbidden', status: 403 })).toBe(false);
    expect(isDirectSpaceNotFoundError({ status: 404 })).toBe(false);
    expect(isDirectSpaceNotFoundError(new Error('network'))).toBe(false);
  });

  it('recognises the SpaceAlreadyExists error code', () => {
    expect(isSpaceAlreadyExistsError({ error: 'SpaceAlreadyExists', status: 400 })).toBe(true);
    expect(isSpaceAlreadyExistsError({ name: 'SpaceAlreadyExists' })).toBe(true);
    expect(isSpaceAlreadyExistsError({ error: 'UnsupportedPolicy' })).toBe(false);
    expect(isSpaceAlreadyExistsError(null)).toBe(false);
  });
});
