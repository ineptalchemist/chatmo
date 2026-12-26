import { describe, expect, it } from 'vitest';
import type { FriendInviteInfo, FriendsState } from '../src/data/friends';
import {
  INVITES_COPY,
  beginInviteAction,
  initialInvitesState,
  inviteActionFailed,
  inviteActionSucceeded,
  inviteDateLabel,
  inviteExpiryLabel,
  inviteKey,
  inviteStatusLabel,
  inviteTimeLeft,
  invitesLoaded,
} from '../src/views/profile-invites';

const NOW = '2026-12-25T12:00:00.000Z';
const NOW_MS = Date.parse(NOW);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bobbybobbybobbybobby';
const CAROL = 'did:plc:carolcarolcarolcarol';

function at(offsetMs: number): string {
  return new Date(NOW_MS + offsetMs).toISOString();
}

function invite(overrides: Partial<FriendInviteInfo> = {}): FriendInviteInfo {
  return {
    did: BOB,
    createdAt: at(-2 * HOUR),
    id: 'inv-1',
    status: 'pending',
    expiresAt: at(3 * DAY),
    displayName: 'Bob',
    handle: 'bob.test',
    ...overrides,
  };
}

function friendsState(overrides: Partial<FriendsState> = {}): FriendsState {
  return { friends: [], incoming: [], outgoing: [], ...overrides };
}

describe('invite status labels and time-left', () => {
  it('labels every status, with awaiting for outgoing pending', () => {
    expect(inviteStatusLabel('pending', 'incoming')).toBe('pending');
    expect(inviteStatusLabel('pending', 'outgoing')).toBe('awaiting');
    expect(inviteStatusLabel('accepting', 'incoming')).toBe('accepting…');
    expect(inviteStatusLabel('accepting', 'outgoing')).toBe('accepting…');
    expect(inviteStatusLabel('accepted', 'incoming')).toBe('accepted');
    expect(inviteStatusLabel('accepted', 'outgoing')).toBe('accepted');
    expect(inviteStatusLabel('declined', 'incoming')).toBe('declined');
    expect(inviteStatusLabel('declined', 'outgoing')).toBe('declined');
  });

  it('computes days/hours/urgent/expired time-left from an explicit now', () => {
    expect(inviteTimeLeft(at(3 * DAY), NOW)).toEqual({ label: '3d', urgent: false, expired: false });
    expect(inviteTimeLeft(at(DAY - 1), NOW)).toEqual({ label: '23h', urgent: false, expired: false });
    expect(inviteTimeLeft(at(59 * 60 * 1000), NOW)).toEqual({
      label: '<1h',
      urgent: true,
      expired: false,
    });
    expect(inviteTimeLeft(NOW, NOW)).toEqual({ label: 'expired', urgent: false, expired: true });
    expect(inviteTimeLeft(at(-1), NOW)).toEqual({ label: 'expired', urgent: false, expired: true });
    expect(inviteTimeLeft(undefined, NOW)).toBeNull();
    expect(inviteTimeLeft('not-a-date', NOW)).toBeNull();

    // Same expiry labels differently as explicit now advances (no wall clock).
    expect(inviteTimeLeft(at(2 * DAY), NOW)!.label).toBe('2d');
    expect(inviteTimeLeft(at(2 * DAY), NOW_MS + DAY)!.label).toBe('1d');
    expect(inviteTimeLeft(at(2 * DAY), NOW_MS + 2 * DAY)!.expired).toBe(true);

    expect(inviteExpiryLabel({ label: '3d', urgent: false, expired: false })).toBe('expires in 3d');
    expect(inviteExpiryLabel({ label: 'expired', urgent: false, expired: true })).toBe('expired');
    expect(inviteExpiryLabel(null)).toBeUndefined();
  });

  it('formats UTC date labels and invite keys deterministically', () => {
    expect(inviteDateLabel('2026-12-20T15:30:00.000Z')).toBe('dec 20');
    expect(inviteDateLabel('2026-01-02T00:00:00.000Z')).toBe('jan 2');
    expect(inviteDateLabel('bogus')).toBe('bogus');
    expect(inviteKey({ id: 'abc', did: BOB, createdAt: NOW })).toBe('abc');
    expect(inviteKey({ did: BOB, createdAt: NOW })).toBe(`${BOB}:${NOW}`);
  });
});

describe('invite rows from a friends read', () => {
  it('maps incoming invites with accept/decline capability and explicit now expiry', () => {
    const state = invitesLoaded(
      initialInvitesState(),
      friendsState({
        incoming: [
          invite({ id: 'a1', did: BOB, displayName: 'Bob', handle: 'bob.test' }),
          invite({
            id: 'a2',
            did: CAROL,
            status: 'accepting',
            createdAt: at(-3 * HOUR),
            expiresAt: at(HOUR / 2),
            displayName: undefined,
            handle: undefined,
          }),
          invite({ id: 'a3', did: 'did:plc:dave', expiresAt: at(-1) }),
        ],
      }),
      NOW,
    );
    expect(state.error).toBeUndefined();
    expect(state.pending).toBeNull();
    expect(state.incoming).toHaveLength(3);

    const bob = state.incoming[0]!;
    expect(bob).toMatchObject({
      key: 'a1',
      id: 'a1',
      did: BOB,
      name: 'Bob',
      meta: '@bob.test',
      status: 'pending',
      statusLabel: 'pending',
      dateLabel: 'dec 25',
      timeLeft: { label: '3d', urgent: false, expired: false },
      expiryLabel: 'expires in 3d',
      expired: false,
      acceptLabel: 'accept',
      declineLabel: 'decline',
      canAccept: true,
      canDecline: true,
      acceptDisabled: false,
      declineDisabled: false,
      locked: false,
      pendingAction: null,
    });

    const carol = state.incoming[1]!;
    expect(carol).toMatchObject({
      id: 'a2',
      status: 'accepting',
      statusLabel: 'accepting…',
      acceptLabel: 'continue',
      timeLeft: { label: '<1h', urgent: true, expired: false },
    });
    expect(carol.did).toBe(CAROL);

    const expired = state.incoming[2]!;
    expect(expired).toMatchObject({
      expired: true,
      timeLeft: { label: 'expired', urgent: false, expired: true },
      expiryLabel: 'expired',
      canAccept: false,
      canDecline: false,
      acceptDisabled: true,
      declineDisabled: true,
    });
  });

  it('maps outgoing invites: pending cancel, accepting locked, declined dismiss', () => {
    const state = invitesLoaded(
      initialInvitesState(),
      friendsState({
        outgoing: [
          invite({ id: 'o1', did: BOB, status: 'pending', displayName: 'Bob' }),
          invite({ id: 'o2', did: CAROL, status: 'accepting', displayName: 'Carol' }),
          invite({ id: 'o3', did: 'did:plc:dave', status: 'declined', displayName: 'Dave' }),
        ],
      }),
      NOW,
    );
    expect(state.outgoing).toHaveLength(3);
    expect(state.outgoing[0]).toMatchObject({
      key: 'o1',
      status: 'pending',
      statusLabel: 'awaiting',
      canCancel: true,
      canDismiss: false,
      actionLabel: 'cancel',
      actionDisabled: false,
      pendingAction: null,
      locked: false,
    });
    expect(state.outgoing[1]).toMatchObject({
      status: 'accepting',
      statusLabel: 'accepting…',
      accepting: true,
      declined: false,
      canCancel: false,
      canDismiss: false,
      actionLabel: null,
      actionDisabled: true,
    });
    expect(state.outgoing[2]).toMatchObject({
      status: 'declined',
      statusLabel: 'declined',
      declined: true,
      canCancel: false,
      canDismiss: true,
      actionLabel: 'dismiss',
      actionDisabled: false,
    });
  });
});

describe('invite pending locks and transitions', () => {
  function loaded(now = NOW) {
    return invitesLoaded(
      initialInvitesState(),
      friendsState({
        incoming: [
          invite({ id: 'a1', did: BOB, displayName: 'Bob' }),
          invite({ id: 'a2', did: CAROL, displayName: 'Carol', expiresAt: at(-1) }),
        ],
        outgoing: [
          invite({ id: 'o1', did: 'did:plc:dave', status: 'pending', displayName: 'Dave' }),
          invite({ id: 'o2', did: 'did:plc:erin', status: 'declined', displayName: 'Erin' }),
        ],
      }),
      now,
    );
  }

  it('locks every row while accepting and clears label/disabled on failure', () => {
    const state = loaded();
    const accepting = beginInviteAction(state, 'a1', 'accept');
    expect(accepting.pending).toEqual({ key: 'a1', action: 'accept' });
    const row = accepting.incoming[0]!;
    expect(row).toMatchObject({
      pendingAction: 'accept',
      locked: true,
      acceptLabel: 'accepting…',
      declineLabel: 'decline',
      acceptDisabled: true,
      declineDisabled: true,
    });
    // Other rows lock too, and a second action is ignored while pending.
    expect(accepting.incoming[1]!.locked).toBe(true);
    expect(accepting.outgoing[0]!.locked).toBe(true);
    expect(accepting.outgoing[0]!.actionDisabled).toBe(true);
    expect(beginInviteAction(accepting, 'a1', 'decline')).toBe(accepting);
    expect(beginInviteAction(accepting, 'o1', 'cancel')).toBe(accepting);
    // Expired incoming rows cannot be accepted or declined.
    expect(beginInviteAction(state, 'a2', 'accept')).toBe(state);
    expect(beginInviteAction(state, 'a2', 'decline')).toBe(state);
    // Unknown rows / wrong direction are ignored.
    expect(beginInviteAction(state, 'o1', 'accept')).toBe(state);
    expect(beginInviteAction(state, 'missing', 'cancel')).toBe(state);

    const failed = inviteActionFailed(
      accepting,
      new Error('invitation not found or already answered'),
      { online: true },
    );
    expect(failed.pending).toBeNull();
    expect(failed.error).toBe('that invitation is no longer available.');
    expect(failed.incoming[0]).toMatchObject({
      pendingAction: null,
      locked: false,
      acceptLabel: 'accept',
      acceptDisabled: false,
    });
    expect(JSON.stringify(failed)).not.toContain('already answered');

    const offline = inviteActionFailed(accepting, new Error('x'), { online: false });
    expect(offline.error).toBe("you're offline. check your connection and try again.");
  });

  it('locks decline and cancel/dismiss labels, then removes rows on success', () => {
    const state = loaded();
    const declining = beginInviteAction(state, 'a1', 'decline');
    expect(declining.incoming[0]).toMatchObject({
      pendingAction: 'decline',
      acceptLabel: 'accept',
      declineLabel: 'declining…',
      acceptDisabled: true,
      declineDisabled: true,
    });
    const declined = inviteActionSucceeded(declining, { action: 'decline', key: 'a1' });
    expect(declined.incoming.map((row) => row.key)).toEqual(['a2']);
    expect(declined.pending).toBeNull();
    expect(declined.notice).toBe(INVITES_COPY.declinedNotice);
    expect(declined.error).toBeUndefined();

    const accepting = beginInviteAction(state, 'a1', 'accept');
    const accepted = inviteActionSucceeded(accepting, { action: 'accept', key: 'a1' });
    expect(accepted.incoming.map((row) => row.key)).toEqual(['a2']);
    expect(accepted.notice).toBeUndefined();

    const cancelling = beginInviteAction(state, 'o1', 'cancel');
    expect(cancelling.outgoing[0]).toMatchObject({
      pendingAction: 'cancel',
      actionLabel: 'cancelling…',
      actionDisabled: true,
    });
    expect(cancelling.outgoing[1]).toMatchObject({
      pendingAction: null,
      actionLabel: 'dismiss',
      actionDisabled: true,
    });
    const cancelled = inviteActionSucceeded(cancelling, { action: 'cancel', key: 'o1' });
    expect(cancelled.outgoing.map((row) => row.key)).toEqual(['o2']);
    expect(cancelled.notice).toBe(INVITES_COPY.cancelledNotice);

    const dismissing = beginInviteAction(state, 'o2', 'cancel');
    expect(dismissing.outgoing[1]).toMatchObject({
      pendingAction: 'cancel',
      actionLabel: 'dismissing…',
    });
    // Accepting outgoing rows have no cancel/dismiss action.
    expect(beginInviteAction(state, 'o2', 'cancel').outgoing[1]!.actionLabel).toBe('dismissing…');
    expect(beginInviteAction(state, 'o3', 'cancel')).toBe(state);
  });

  it('preserves an action lock across refresh only while the row is still actionable', () => {
    const state = loaded();
    const cancelling = beginInviteAction(state, 'o1', 'cancel');
    const stillThere = invitesLoaded(
      cancelling,
      friendsState({ outgoing: [invite({ id: 'o1', did: 'did:plc:dave', status: 'pending' })] }),
      NOW,
    );
    expect(stillThere.pending).toEqual({ key: 'o1', action: 'cancel' });
    expect(stillThere.outgoing[0]).toMatchObject({
      pendingAction: 'cancel',
      actionLabel: 'cancelling…',
      actionDisabled: true,
    });

    const rowGone = invitesLoaded(cancelling, friendsState({ outgoing: [] }), NOW);
    expect(rowGone.pending).toBeNull();
    expect(rowGone.outgoing).toEqual([]);

    // A row that became unactionable drops the stale lock too.
    const accepting = beginInviteAction(state, 'a1', 'accept');
    const expiredNow = invitesLoaded(
      accepting,
      friendsState({ incoming: [invite({ id: 'a1', did: BOB, expiresAt: at(-1) })] }),
      NOW,
    );
    expect(expiredNow.pending).toBeNull();
    expect(expiredNow.incoming[0]!.acceptDisabled).toBe(true);

    // Declined outgoing row cannot stay locked as a cancel.
    const dismissLock = invitesLoaded(
      cancelling,
      friendsState({ outgoing: [invite({ id: 'o1', did: 'did:plc:dave', status: 'accepting' })] }),
      NOW,
    );
    expect(dismissLock.pending).toBeNull();
  });
});
