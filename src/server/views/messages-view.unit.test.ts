import { describe, expect, it } from 'vitest';
import {
  buildComposeRecipientsView,
  buildMessagesInboxView,
  buildMessagesThreadView,
  isDirectPeerDid,
  MESSAGES_NOT_MUTUAL_COPY,
  messageComposeHref,
  messageThreadHref,
  parseMessagesThreadPostForm,
} from './messages-view';
import type {
  DirectMessageItem,
  DirectThreadItem,
  PublicProfile,
} from '../space-view';
import { directMessageErrorMessage, ERROR_COPY } from '../user-errors';

const VIEWER = 'did:plc:p4n7w3x2q6z5v4b3m2k7r6yf';
const PEER = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
const OTHER = 'did:plc:q3w5e7r9t2y4u6j8k2m4n6p7';
const NOW = '2026-12-25T18:00:00.000Z';
const AVATAR = { cid: 'bafkreiavatar', mimeType: 'image/jpeg', size: 2048 };

function message(
  repo: string,
  rkey: string,
  createdAt: string,
  text = `message ${rkey}`,
): DirectMessageItem {
  const uri = `at:space/${repo}/space.chatmo.direct/dm-abc/${repo}/space.chatmo.message/${rkey}`;
  return { repo, rkey, text, createdAt, uri, cid: 'bafkreimsg' };
}

function thread(
  peerDid: string,
  messages: DirectMessageItem[],
): DirectThreadItem {
  const lastMessage = messages[messages.length - 1] as DirectMessageItem;
  return {
    peerDid,
    messages,
    lastMessage,
    lastMessageAt: lastMessage.createdAt,
  };
}

function profile(overrides: Partial<PublicProfile> = {}): PublicProfile {
  return { displayName: 'Alice', handle: 'alice.test', ...overrides };
}

describe('direct-message route helpers', () => {
  it('builds raw-DID thread URLs and validates peer DIDs', () => {
    expect(messageThreadHref(PEER)).toBe(`/messages/${PEER}`);
    expect(messageComposeHref(PEER)).toBe(`/messages/${PEER}?compose=1`);
    expect(isDirectPeerDid(PEER)).toBe(true);
    expect(isDirectPeerDid('did:web:example.com')).toBe(true);
    for (const bad of ['', 'not-a-did', 'did:plc:', 'did:plc:bad/path', 'https://evil.test']) {
      expect(isDirectPeerDid(bad), bad).toBe(false);
    }
  });

  it('maps service and fixed copy to user-facing errors', () => {
    expect(directMessageErrorMessage(new Error('not a mutual'))).toBe(
      'that person is no longer in your circle.',
    );
    expect(directMessageErrorMessage(new Error('sign-in session unavailable'))).toBe(
      'your sign-in expired. Sign in again and retry.',
    );
    expect(directMessageErrorMessage(new Error('boom'), ERROR_COPY.messagesLoadFailed)).toBe(
      ERROR_COPY.messagesLoadFailed,
    );
  });
});

describe('messages inbox view model union', () => {
  const older = message(PEER, 'm1', '2026-12-25T17:00:00.000Z', 'earlier');
  const newer = message(OTHER, 'm2', '2026-12-25T17:40:00.000Z', 'latest update');
  const peerProfiles = new Map<string, PublicProfile | null>([
    [PEER, profile({ avatar: AVATAR })],
    [OTHER, profile({ displayName: '  ', handle: 'carol.test' })],
  ]);

  it('shows mutual threads with messages, newest last-message first', () => {
    const view = buildMessagesInboxView({
      now: NOW,
      threads: [
        thread(PEER, [older]),
        thread(OTHER, [newer]),
        // A thread with no messages is dropped even if a lastMessage exists.
        {
          peerDid: 'did:plc:empty',
          messages: [],
          lastMessage: message('did:plc:empty', 'm3', NOW, 'ghost'),
          lastMessageAt: NOW,
        },
      ],
      hasMutuals: true,
      mutualDids: [PEER, OTHER],
      profiles: peerProfiles,
    });

    expect(view.kind).toBe('ready');
    if (view.kind !== 'ready') return;
    expect(view.alerts).toEqual([]);
    expect(view.countLabel).toBe('2 conversations');
    expect(view.rows.map((row) => row.peerDid)).toEqual([OTHER, PEER]);
    expect(view.rows[0]).toMatchObject({
      name: '@carol.test',
      meta: '@carol.test',
      preview: 'latest update',
      relativeTime: '20m',
      href: `/messages/${OTHER}`,
      hasAvatar: false,
    });
    expect(view.rows[1]).toMatchObject({
      name: 'Alice',
      meta: '@alice.test',
      preview: 'earlier',
      relativeTime: '1h',
      href: `/messages/${PEER}`,
      hasAvatar: true,
    });
  });

  it('drops threads whose peer is not a verified mutual and sorts ties by uri desc', () => {
    const intruder = 'did:plc:intruder000000000000000000';
    const tieA = message(PEER, 'aaa', '2026-12-25T17:00:00.000Z', 'peer tie');
    const tieB = message(OTHER, 'zzz', '2026-12-25T17:00:00.000Z', 'other tie');
    const view = buildMessagesInboxView({
      now: NOW,
      threads: [
        thread(PEER, [tieA]),
        thread(OTHER, [tieB]),
        thread(intruder, [message(intruder, 'm9', '2026-12-25T17:50:00.000Z', 'hidden')]),
      ],
      hasMutuals: true,
      mutualDids: [PEER, OTHER],
      profiles: new Map(),
    });
    expect(view.kind).toBe('ready');
    if (view.kind !== 'ready') return;
    expect(view.rows.map((row) => row.peerDid)).toEqual([OTHER, PEER]);
    expect(JSON.stringify(view)).not.toContain('hidden');
  });

  it('reports partial errors beside rows and a singular count', () => {
    const view = buildMessagesInboxView({
      now: NOW,
      threads: [thread(PEER, [older])],
      errors: [{ repo: OTHER, message: 'timeout' }],
      hasMutuals: true,
      profiles: peerProfiles,
    });
    expect(view.kind).toBe('ready');
    if (view.kind !== 'ready') return;
    expect(view.alerts).toEqual([ERROR_COPY.messagesPartialError]);
    expect(view.countLabel).toBe('1 conversation');
  });

  it('returns the empty, no-mutuals and error states', () => {
    const empty = buildMessagesInboxView({
      now: NOW,
      threads: [],
      hasMutuals: true,
    });
    expect(empty).toEqual({ kind: 'empty', alerts: [] });

    const noMutuals = buildMessagesInboxView({
      now: NOW,
      threads: [],
      hasMutuals: false,
    });
    expect(noMutuals).toEqual({ kind: 'no-mutuals', alerts: [] });

    const unknownMutuals = buildMessagesInboxView({
      now: NOW,
      threads: [],
      hasMutuals: null,
    });
    expect(unknownMutuals.kind).toBe('empty');

    const loadError = buildMessagesInboxView({
      now: NOW,
      threads: [],
      loadError: ERROR_COPY.messagesLoadFailed,
    });
    expect(loadError).toEqual({
      kind: 'error',
      alerts: [ERROR_COPY.messagesLoadFailed],
    });

    const failedRead = buildMessagesInboxView({ now: NOW, threads: null });
    expect(failedRead).toEqual({
      kind: 'error',
      alerts: [ERROR_COPY.messagesLoadFailed],
    });

    const onlyErrors = buildMessagesInboxView({
      now: NOW,
      threads: [],
      errors: [{ message: 'boom' }],
      hasMutuals: true,
    });
    expect(onlyErrors).toEqual({
      kind: 'error',
      alerts: [ERROR_COPY.messagesLoadFailed],
    });
  });
});

describe('D43 compose recipient popover view model', () => {
  const THIRD = 'did:plc:thirdthirdthirdthirdthird';
  const FOURTH = 'did:plc:fourthfourthfourthfourth';
  const INTRUDER = 'did:plc:intruder000000000000000000';
  const names = new Map<string, PublicProfile | null>([
    [PEER, profile({ displayName: 'Bob', handle: 'bob.test' })],
    [OTHER, profile({ displayName: 'Carol', handle: 'carol.test' })],
    [THIRD, profile({ displayName: 'alice', handle: 'alice.test' })],
    [FOURTH, null],
    [INTRUDER, profile({ displayName: 'Mallory', handle: 'mallory.test' })],
  ]);

  it('orders existing threads by recent activity first, then remaining mutuals by display name', () => {
    const view = buildComposeRecipientsView({
      mutuals: [THIRD, FOURTH, PEER, OTHER],
      threads: [
        thread(PEER, [message(PEER, 'm1', '2026-12-25T17:00:00.000Z', 'older')]),
        thread(OTHER, [message(OTHER, 'm2', '2026-12-25T17:40:00.000Z', 'newer')]),
        // Non-mutual threads are never recipients even with recent activity.
        thread(INTRUDER, [message(INTRUDER, 'm9', '2026-12-25T17:59:00.000Z', 'hidden')]),
        // Empty threads fall through to the remaining-mutual name ordering.
        {
          peerDid: THIRD,
          messages: [],
          lastMessage: message(THIRD, 'm3', '2026-12-25T17:58:00.000Z', 'ghost'),
          lastMessageAt: '2026-12-25T17:58:00.000Z',
        },
      ],
      profiles: names,
    });
    expect(view.kind).toBe('recipients');
    if (view.kind !== 'recipients') return;
    expect(view.recipients.map((row) => row.peerDid)).toEqual([
      OTHER,
      PEER,
      THIRD,
      FOURTH,
    ]);
    expect(view.recipients[0]).toMatchObject({
      name: 'Carol',
      meta: '@carol.test',
      href: `/messages/${OTHER}?compose=1`,
      hasAvatar: false,
    });
    // Display-name ordering is case-insensitive (alice after thread rows).
    expect(view.recipients[2].name).toBe('alice');
    // Missing profiles fall back to the short DID and a deterministic initial.
    expect(view.recipients[3]).toMatchObject({
      peerDid: FOURTH,
      meta: 'did:plc:four…urth',
      href: `/messages/${FOURTH}?compose=1`,
    });
    expect(JSON.stringify(view)).not.toContain('Mallory');
    expect(JSON.stringify(view)).not.toContain('hidden');
  });

  it('deduplicates repeated thread rows, sorts ties by uri desc and handles a single mutual', () => {
    const tieA = message(PEER, 'aaa', '2026-12-25T17:00:00.000Z', 'peer tie');
    const tieB = message(OTHER, 'zzz', '2026-12-25T17:00:00.000Z', 'other tie');
    const view = buildComposeRecipientsView({
      mutuals: [PEER, OTHER],
      threads: [thread(PEER, [tieA]), thread(PEER, [tieA]), thread(OTHER, [tieB])],
      profiles: names,
    });
    expect(view.kind).toBe('recipients');
    if (view.kind !== 'recipients') return;
    expect(view.recipients.map((row) => row.peerDid)).toEqual([OTHER, PEER]);

    const one = buildComposeRecipientsView({ mutuals: [PEER], threads: [], profiles: names });
    expect(one.kind).toBe('recipients');
    if (one.kind !== 'recipients') return;
    expect(one.recipients).toHaveLength(1);
    expect(one.recipients[0].initial).toBe('B');
    expect(one.recipients[0].tint).toMatch(/^(gold|foam|rose|iris)$/);
  });

  it('returns no-mutuals for an empty or unknown circle and falls back to handle then short DID', () => {
    expect(buildComposeRecipientsView({ mutuals: [], threads: [] })).toEqual({
      kind: 'no-mutuals',
    });
    expect(buildComposeRecipientsView({ threads: [] })).toEqual({ kind: 'no-mutuals' });
    expect(buildComposeRecipientsView({ mutuals: null, threads: [] })).toEqual({
      kind: 'no-mutuals',
    });
    const handleOnly = buildComposeRecipientsView({
      mutuals: [PEER, FOURTH],
      profiles: new Map<string, PublicProfile | null>([
        [PEER, profile({ displayName: '  ', handle: 'bob.test' })],
      ]),
    });
    expect(handleOnly.kind).toBe('recipients');
    if (handleOnly.kind !== 'recipients') return;
    expect(handleOnly.recipients.map((row) => row.name)).toEqual([
      '@bob.test',
      'did:plc:four…urth',
    ]);
  });
});

describe('messages thread view model union', () => {
  const viewerProfile = profile({ displayName: 'Bob', handle: 'bob.test' });
  const peerProfile = profile({ displayName: 'Alice', handle: 'alice.test' });

  it('merges rows ascending and groups same-author messages within 10 minutes', () => {
    const messages = [
      message(VIEWER, 'm4', '2026-12-25T17:58:00.000Z', 'own follow-up'),
      message(VIEWER, 'm3', '2026-12-25T17:52:00.000Z', 'own first'),
      message(PEER, 'm2', '2026-12-25T17:50:00.000Z', 'peer reply'),
      message(PEER, 'm1', '2026-12-25T17:00:00.000Z', 'peer opening'),
    ];
    const view = buildMessagesThreadView({
      viewerDid: VIEWER,
      peerDid: PEER,
      now: NOW,
      viewerProfile,
      peerProfile,
      messages,
    });
    expect(view.kind).toBe('thread');
    if (view.kind !== 'thread') return;
    expect(view.countLabel).toBe('4 messages');
    expect(view.viewer).toMatchObject({ did: VIEWER, name: 'Bob', handle: '@bob.test', initial: 'B', hasAvatar: false });
    expect(view.alerts).toEqual([]);
    expect(view.peer).toMatchObject({
      did: PEER,
      name: 'Alice',
      meta: '@alice.test',
      hasAvatar: false,
    });
    expect(view.rows.map((row) => row.rkey)).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(view.rows.map((row) => row.own)).toEqual([false, false, true, true]);
    expect(view.rows.map((row) => row.canDelete)).toEqual([false, false, true, true]);
    expect(view.rows.map((row) => row.groupStart)).toEqual([true, true, true, false]);
    expect(view.rows.map((row) => row.continuation)).toEqual([false, false, false, true]);
    expect(view.rows[0]).toMatchObject({
      repo: PEER,
      name: 'Alice',
      handle: '@alice.test',
      relativeTime: '1h',
    });
    expect(view.rows[2]).toMatchObject({
      repo: VIEWER,
      name: 'Bob',
      handle: '@bob.test',
      relativeTime: '8m',
    });
    expect(view.rows[1].relativeTime).toBe('10m');
  });

  it('falls back to handle then short DID and groups by author change', () => {
    const view = buildMessagesThreadView({
      viewerDid: VIEWER,
      peerDid: PEER,
      now: NOW,
      peerProfile: { handle: 'alice.test' },
      messages: [
        message(PEER, 'm1', '2026-12-25T17:00:00.000Z', 'one'),
        message(PEER, 'm2', '2026-12-25T17:05:00.000Z', 'two'),
        message(PEER, 'm3', '2026-12-25T17:20:00.000Z', 'later'),
      ],
    });
    expect(view.kind).toBe('thread');
    if (view.kind !== 'thread') return;
    expect(view.rows[0].name).toBe('@alice.test');
    expect(view.rows[0].groupStart).toBe(true);
    expect(view.rows[1].groupStart).toBe(false);
    expect(view.rows[1].continuation).toBe(true);
    expect(view.rows[2].groupStart).toBe(true);
    expect(view.rows[2].continuation).toBe(false);
    expect(view.peer.meta).toBe('@alice.test');

    const fallback = buildMessagesThreadView({
      viewerDid: VIEWER,
      peerDid: PEER,
      now: NOW,
      messages: [message(PEER, 'm1', NOW, 'hi')],
    });
    expect(fallback.kind).toBe('thread');
    if (fallback.kind !== 'thread') return;
    expect(fallback.peer.name).toBe('did:plc:k72m…yf2a');
    expect(fallback.rows[0].name).toBe('k72mqx4v5tz2…yf2a');
  });

  it('returns an empty thread above the composer and partial-error alerts beside rows', () => {
    const empty = buildMessagesThreadView({
      viewerDid: VIEWER,
      peerDid: PEER,
      now: NOW,
      peerProfile,
      messages: [],
    });
    expect(empty.kind).toBe('empty');
    if (empty.kind === 'empty') {
      expect(empty.rows).toEqual([]);
      expect(empty.countLabel).toBe('0 messages');
      expect(empty.peer.name).toBe('Alice');
      expect(empty.viewer.did).toBe(VIEWER);
    }

    const partial = buildMessagesThreadView({
      viewerDid: VIEWER,
      peerDid: PEER,
      now: NOW,
      peerProfile,
      messages: [message(PEER, 'm1', NOW, 'hi')],
      errors: [{ repo: VIEWER, message: 'timeout' }],
    });
    expect(partial.kind).toBe('thread');
    expect(partial.alerts).toEqual([ERROR_COPY.threadPartialError]);

    const allFailed = buildMessagesThreadView({
      viewerDid: VIEWER,
      peerDid: PEER,
      now: NOW,
      peerProfile,
      messages: [],
      errors: [{ repo: VIEWER, message: 'timeout' }],
    });
    expect(allFailed).toEqual({
      kind: 'error',
      peerDid: PEER,
      alerts: [ERROR_COPY.messagesLoadFailed],
      viewer: expect.objectContaining({ did: VIEWER }),
    });
    expect('rows' in allFailed).toBe(false);
  });

  it('never renders messages for a non-mutual peer', () => {
    const messages = [message(PEER, 'm1', NOW, 'secret-ish message body')];
    for (const input of [
      { notMutual: true },
      { mutual: false },
      { mutual: false, loadError: 'ignored' },
    ]) {
      const view = buildMessagesThreadView({
        viewerDid: VIEWER,
        peerDid: PEER,
        now: NOW,
        peerProfile,
        messages,
        ...input,
      });
      expect(view.kind).toBe('error');
      expect('rows' in view).toBe(false);
      expect(view.alerts).toEqual([MESSAGES_NOT_MUTUAL_COPY]);
      expect(JSON.stringify(view)).not.toContain('secret-ish message body');
    }
  });

  it('returns the error state on a load failure and keeps draft/action alert', () => {
    const failed = buildMessagesThreadView({
      viewerDid: VIEWER,
      peerDid: PEER,
      now: NOW,
      messages: null,
      loadError: ERROR_COPY.messagesLoadFailed,
      actionError: ERROR_COPY.messageSendFailed,
      draftText: 'unsent text',
    });
    expect(failed).toEqual({
      kind: 'error',
      peerDid: PEER,
      alerts: [ERROR_COPY.messagesLoadFailed],
      draftText: 'unsent text',
      viewer: expect.objectContaining({ did: VIEWER }),
    });

    const action = buildMessagesThreadView({
      viewerDid: VIEWER,
      peerDid: PEER,
      now: NOW,
      peerProfile,
      messages: [],
      actionError: ERROR_COPY.messageSendFailed,
      draftText: 'hello again',
    });
    expect(action.kind).toBe('empty');
    expect(action.alerts).toEqual([ERROR_COPY.messageSendFailed]);
    expect(action.draftText).toBe('hello again');
  });
});

describe('messages thread POST form parser', () => {
  it('extracts generic submission ids and requires them only for enhanced sends', () => {
    const submissionId = '3jzfcijpj2z2a';
    const form = new FormData();
    form.set('intent', 'send');
    form.set('text', 'hello');
    form.set('submissionId', submissionId);

    expect(parseMessagesThreadPostForm(form)).toEqual({
      ok: true,
      intent: 'send',
      text: 'hello',
      submissionId,
    });
    expect(parseMessagesThreadPostForm(form, { enhanced: true })).toEqual({
      ok: true,
      intent: 'send',
      text: 'hello',
      submissionId,
    });

    form.set('submissionId', 'bad-id');
    expect(parseMessagesThreadPostForm(form)).toEqual({
      ok: true,
      intent: 'send',
      text: 'hello',
    });
    expect(parseMessagesThreadPostForm(form, { enhanced: true })).toEqual({
      ok: false,
      intent: 'send',
      error: ERROR_COPY.messageActionFailed,
      text: 'hello',
    });
  });

  it('preserves legacy delete behavior while extracting a valid submission id', () => {
    const form = new FormData();
    form.set('intent', 'delete');
    form.set('rkey', 'fakemessage12');
    form.set('submissionId', '3jzfcijpj2z2a');
    expect(parseMessagesThreadPostForm(form, { enhanced: true })).toEqual({
      ok: true,
      intent: 'delete',
      rkey: 'fakemessage12',
      submissionId: '3jzfcijpj2z2a',
    });
  });

  it('accepts a normal send and keeps the draft text', () => {
    const form = new FormData();
    form.set('intent', 'send');
    form.set('text', ' hello there ');
    expect(parseMessagesThreadPostForm(form)).toEqual({
      ok: true,
      intent: 'send',
      text: ' hello there ',
    });
  });

  it('rejects empty, whitespace-only and oversized messages with fixed copy', () => {
    const empty = new FormData();
    empty.set('intent', 'send');
    empty.set('text', '');
    expect(parseMessagesThreadPostForm(empty)).toEqual({
      ok: false,
      intent: 'send',
      error: ERROR_COPY.messageEmpty,
      text: '',
    });

    const whitespace = new FormData();
    whitespace.set('intent', 'send');
    whitespace.set('text', '   ');
    expect(parseMessagesThreadPostForm(whitespace)).toEqual({
      ok: false,
      intent: 'send',
      error: ERROR_COPY.messageEmpty,
      text: '   ',
    });

    const long = new FormData();
    long.set('intent', 'send');
    long.set('text', 'a'.repeat(1001));
    const longResult = parseMessagesThreadPostForm(long);
    expect(longResult).toMatchObject({
      ok: false,
      intent: 'send',
      error: ERROR_COPY.messageTooLong,
    });
    if (!longResult.ok && longResult.intent === 'send') {
      expect(longResult.text).toHaveLength(1001);
    }

    const bytes = new FormData();
    bytes.set('intent', 'send');
    bytes.set('text', '👨‍👩‍👧‍👦'.repeat(400));
    expect(parseMessagesThreadPostForm(bytes)).toMatchObject({
      ok: false,
      intent: 'send',
      error: ERROR_COPY.messageTooLong,
    });

    const atLimit = new FormData();
    atLimit.set('intent', 'send');
    atLimit.set('text', 'a'.repeat(1000));
    expect(parseMessagesThreadPostForm(atLimit)).toEqual({
      ok: true,
      intent: 'send',
      text: 'a'.repeat(1000),
    });
  });

  it('parses delete rkeys and rejects malformed/unknown intents', () => {
    const del = new FormData();
    del.set('intent', 'delete');
    del.set('rkey', 'fakemessage12');
    expect(parseMessagesThreadPostForm(del)).toEqual({
      ok: true,
      intent: 'delete',
      rkey: 'fakemessage12',
    });

    for (const bad of ['', '../other', 'a b', 'x'.repeat(257)]) {
      const form = new FormData();
      form.set('intent', 'delete');
      form.set('rkey', bad);
      expect(parseMessagesThreadPostForm(form)).toEqual({
        ok: false,
        intent: 'delete',
        error: ERROR_COPY.messageDeleteFailed,
      });
    }

    const unknown = new FormData();
    unknown.set('intent', 'edit');
    expect(parseMessagesThreadPostForm(unknown)).toEqual({
      ok: false,
      intent: 'unknown',
      error: ERROR_COPY.messageActionFailed,
    });
  });
});
