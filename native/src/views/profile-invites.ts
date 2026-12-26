// Pure invites view model for the native profile hub (D35/D38 slice F):
// incoming invites (accept / decline with a pending lock) and outgoing invites
// (cancel pending, dismiss declined), status labels for every invite status and
// expiry/time-left computed from an explicit `now`. Fixed copy; no DOM,
// no network.
// Tests: native/test/views-profile-invites.test.ts.
import type { FriendInviteInfo, FriendsState } from '../data/friends';
import { toMs, type TimeInput } from './time';
import { invitePersonInput, profilePersonView, type ProfilePersonView } from './profile-identity';
import { classifyProfileActionError } from './profile-errors';

export const INVITES_COPY = {
  incomingTitle: 'Invitations for you',
  outgoingTitle: 'Pending invites',
  acceptLabel: 'accept',
  continueLabel: 'continue',
  acceptPendingLabel: 'accepting…',
  declineLabel: 'decline',
  declinePendingLabel: 'declining…',
  cancelLabel: 'cancel',
  cancelPendingLabel: 'cancelling…',
  dismissLabel: 'dismiss',
  dismissPendingLabel: 'dismissing…',
  invitedPrefix: 'invited',
  sentPrefix: 'sent',
  expiredLabel: 'expired',
  declinedNotice: 'invitation declined.',
  cancelledNotice: 'invite cancelled.',
} as const;

export type ProfileInviteStatus = 'pending' | 'accepting' | 'accepted' | 'declined';
export type InviteDirection = 'incoming' | 'outgoing';

export interface InviteTimeLeft {
  label: string;
  urgent: boolean;
  expired: boolean;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];

// Status labels cover all four rendezvous statuses, including `accepted`
// (accepted invites normally drop out of the friends read as they become
// friends). Pending reads `awaiting` for invites you sent.
export function inviteStatusLabel(
  status: ProfileInviteStatus,
  direction: InviteDirection,
): string {
  switch (status) {
    case 'pending':
      return direction === 'incoming' ? 'pending' : 'awaiting';
    case 'accepting':
      return 'accepting…';
    case 'accepted':
      return 'accepted';
    case 'declined':
      return 'declined';
  }
}

/** Compact invite time-left from an explicit now; null when unparseable. */
export function inviteTimeLeft(
  expiresAt: string | undefined,
  now: TimeInput,
): InviteTimeLeft | null {
  if (typeof expiresAt !== 'string' || expiresAt.length === 0) return null;
  const expiresMs = Date.parse(expiresAt);
  const nowMs = toMs(now);
  if (!Number.isFinite(expiresMs) || !Number.isFinite(nowMs)) return null;
  const remainingMs = expiresMs - nowMs;
  if (remainingMs <= 0) return { label: INVITES_COPY.expiredLabel, urgent: false, expired: true };
  if (remainingMs < HOUR_MS) return { label: '<1h', urgent: true, expired: false };
  if (remainingMs < DAY_MS) {
    return { label: `${Math.floor(remainingMs / HOUR_MS)}h`, urgent: false, expired: false };
  }
  return { label: `${Math.floor(remainingMs / DAY_MS)}d`, urgent: false, expired: false };
}

export function inviteExpiryLabel(timeLeft: InviteTimeLeft | null): string | undefined {
  if (!timeLeft) return undefined;
  return timeLeft.expired ? INVITES_COPY.expiredLabel : `expires in ${timeLeft.label}`;
}

/** UTC `dec 20`-style date label (locale-independent); invalid stamps pass through. */
export function inviteDateLabel(stamp: string): string {
  const ms = Date.parse(stamp);
  if (!Number.isFinite(ms)) return stamp;
  const date = new Date(ms);
  const month = MONTHS[date.getUTCMonth()] ?? '';
  const day = date.getUTCDate();
  return `${month} ${day}`;
}

export function inviteKey(invite: Pick<FriendInviteInfo, 'id' | 'did' | 'createdAt'>): string {
  return invite.id ?? `${invite.did}:${invite.createdAt}`;
}

export type InvitePendingAction = 'accept' | 'decline' | 'cancel';

export interface InvitePending {
  key: string;
  action: InvitePendingAction;
}

export interface IncomingInviteRow extends ProfilePersonView {
  key: string;
  id?: string;
  status: 'pending' | 'accepting';
  statusLabel: string;
  createdAt: string;
  dateLabel: string;
  expiresAt?: string;
  timeLeft: InviteTimeLeft | null;
  expiryLabel?: string;
  expired: boolean;
  acceptLabel: string;
  declineLabel: string;
  canAccept: boolean;
  canDecline: boolean;
  acceptDisabled: boolean;
  declineDisabled: boolean;
  locked: boolean;
  pendingAction: 'accept' | 'decline' | null;
}

export interface OutgoingInviteRow extends ProfilePersonView {
  key: string;
  id?: string;
  status: 'pending' | 'accepting' | 'declined';
  statusLabel: string;
  createdAt: string;
  dateLabel: string;
  expiresAt?: string;
  timeLeft: InviteTimeLeft | null;
  expiryLabel?: string;
  expired: boolean;
  accepting: boolean;
  declined: boolean;
  canCancel: boolean;
  canDismiss: boolean;
  actionLabel: string | null;
  actionDisabled: boolean;
  locked: boolean;
  pendingAction: 'cancel' | null;
}

export interface InvitesState {
  incoming: IncomingInviteRow[];
  outgoing: OutgoingInviteRow[];
  pending: InvitePending | null;
  error?: string;
  notice?: string;
}

export function initialInvitesState(): InvitesState {
  return { incoming: [], outgoing: [], pending: null };
}

function withIncomingLock(
  row: IncomingInviteRow,
  pending: InvitePending | null,
): IncomingInviteRow {
  const pendingAction =
    pending && pending.key === row.key && pending.action !== 'cancel'
      ? pending.action
      : null;
  const locked = pending !== null;
  const acceptLabel =
    pendingAction === 'accept'
      ? INVITES_COPY.acceptPendingLabel
      : row.status === 'accepting'
        ? INVITES_COPY.continueLabel
        : INVITES_COPY.acceptLabel;
  const declineLabel =
    pendingAction === 'decline' ? INVITES_COPY.declinePendingLabel : INVITES_COPY.declineLabel;
  return {
    ...row,
    pendingAction,
    locked,
    acceptLabel,
    declineLabel,
    acceptDisabled: locked || !row.canAccept,
    declineDisabled: locked || !row.canDecline,
  };
}

function withOutgoingLock(
  row: OutgoingInviteRow,
  pending: InvitePending | null,
): OutgoingInviteRow {
  const pendingAction =
    pending && pending.key === row.key && pending.action === 'cancel' ? 'cancel' : null;
  const locked = pending !== null;
  let actionLabel: string | null = null;
  if (row.canCancel) {
    actionLabel =
      pendingAction === 'cancel' ? INVITES_COPY.cancelPendingLabel : INVITES_COPY.cancelLabel;
  } else if (row.canDismiss) {
    actionLabel =
      pendingAction === 'cancel' ? INVITES_COPY.dismissPendingLabel : INVITES_COPY.dismissLabel;
  }
  return {
    ...row,
    pendingAction,
    locked,
    actionLabel,
    actionDisabled: locked || actionLabel === null,
  };
}

function buildIncomingRow(invite: FriendInviteInfo, now: TimeInput): IncomingInviteRow {
  const timeLeft = inviteTimeLeft(invite.expiresAt, now);
  const expired = timeLeft?.expired ?? false;
  const status: 'pending' | 'accepting' = invite.status === 'accepting' ? 'accepting' : 'pending';
  const person = profilePersonView(invitePersonInput(invite));
  const row: IncomingInviteRow = {
    ...person,
    key: inviteKey(invite),
    ...(invite.id !== undefined ? { id: invite.id } : {}),
    status,
    statusLabel: inviteStatusLabel(status, 'incoming'),
    createdAt: invite.createdAt,
    dateLabel: inviteDateLabel(invite.createdAt),
    ...(invite.expiresAt !== undefined ? { expiresAt: invite.expiresAt } : {}),
    timeLeft,
    ...(inviteExpiryLabel(timeLeft) !== undefined
      ? { expiryLabel: inviteExpiryLabel(timeLeft) }
      : {}),
    expired,
    acceptLabel: INVITES_COPY.acceptLabel,
    declineLabel: INVITES_COPY.declineLabel,
    canAccept: !expired,
    canDecline: !expired,
    acceptDisabled: false,
    declineDisabled: false,
    locked: false,
    pendingAction: null,
  };
  return withIncomingLock(row, null);
}

function buildOutgoingRow(invite: FriendInviteInfo, now: TimeInput): OutgoingInviteRow {
  const timeLeft = inviteTimeLeft(invite.expiresAt, now);
  const expired = timeLeft?.expired ?? false;
  const status: 'pending' | 'accepting' | 'declined' =
    invite.status === 'accepting' ? 'accepting' : invite.status === 'declined' ? 'declined' : 'pending';
  const person = profilePersonView(invitePersonInput(invite));
  const row: OutgoingInviteRow = {
    ...person,
    key: inviteKey(invite),
    ...(invite.id !== undefined ? { id: invite.id } : {}),
    status,
    statusLabel: inviteStatusLabel(status, 'outgoing'),
    createdAt: invite.createdAt,
    dateLabel: inviteDateLabel(invite.createdAt),
    ...(invite.expiresAt !== undefined ? { expiresAt: invite.expiresAt } : {}),
    timeLeft,
    ...(inviteExpiryLabel(timeLeft) !== undefined
      ? { expiryLabel: inviteExpiryLabel(timeLeft) }
      : {}),
    expired,
    accepting: status === 'accepting',
    declined: status === 'declined',
    canCancel: status === 'pending',
    canDismiss: status === 'declined',
    actionLabel: null,
    actionDisabled: true,
    locked: false,
    pendingAction: null,
  };
  return withOutgoingLock(row, null);
}

function invitesStillValid(
  pending: InvitePending,
  friends: Pick<FriendsState, 'incoming' | 'outgoing'>,
  now: TimeInput,
): boolean {
  if (pending.action === 'cancel') {
    return friends.outgoing.some((invite) => {
      const key = inviteKey(invite);
      if (key !== pending.key) return false;
      const status = invite.status ?? 'pending';
      return status === 'pending' || status === 'declined';
    });
  }
  return friends.incoming.some((invite) => {
    if (inviteKey(invite) !== pending.key) return false;
    if (invite.status === 'declined') return false;
    const timeLeft = inviteTimeLeft(invite.expiresAt, now);
    return !(timeLeft?.expired ?? false);
  });
}

/**
 * Build invite rows from a friends read with an explicit now. Keeps an
 * in-flight action lock only while that invite row is still actionable; clears
 * the last error and keeps the last success notice until the next action.
 */
export function invitesLoaded(
  state: InvitesState,
  friends: Pick<FriendsState, 'incoming' | 'outgoing'>,
  now: TimeInput,
): InvitesState {
  const pending =
    state.pending && invitesStillValid(state.pending, friends, now) ? state.pending : null;
  const incoming = friends.incoming.map((invite) =>
    withIncomingLock(buildIncomingRow(invite, now), pending),
  );
  const outgoing = friends.outgoing.map((invite) =>
    withOutgoingLock(buildOutgoingRow(invite, now), pending),
  );
  const next: InvitesState = { incoming, outgoing, pending };
  if (state.notice !== undefined) next.notice = state.notice;
  return next;
}

/**
 * Start an invite action under a pending lock. Accept/decline require an
 * actionable incoming row; cancel requires an outgoing row with an action
 * (pending cancel or declined dismiss). Returns the same state while another
 * action is pending or the row cannot take the action.
 */
export function beginInviteAction(
  state: InvitesState,
  key: string,
  action: InvitePendingAction,
): InvitesState {
  if (state.pending !== null) return state;
  if (action === 'cancel') {
    const row = state.outgoing.find((entry) => entry.key === key);
    if (!row || row.actionLabel === null) return state;
  } else {
    const row = state.incoming.find((entry) => entry.key === key);
    if (!row) return state;
    if (action === 'accept' && !row.canAccept) return state;
    if (action === 'decline' && !row.canDecline) return state;
  }
  const pending: InvitePending = { key, action };
  const next: InvitesState = {
    incoming: state.incoming.map((row) => withIncomingLock(row, pending)),
    outgoing: state.outgoing.map((row) => withOutgoingLock(row, pending)),
    pending,
  };
  return next;
}

export function inviteActionFailed(
  state: InvitesState,
  error: unknown,
  context: { online?: boolean } = {},
): InvitesState {
  const failure = classifyProfileActionError(error, context);
  return {
    incoming: state.incoming.map((row) => withIncomingLock(row, null)),
    outgoing: state.outgoing.map((row) => withOutgoingLock(row, null)),
    pending: null,
    error: failure.message,
  };
}

/**
 * Clear the pending lock and drop the answered row from the local list; the
 * controller refreshes from the service afterwards. Decline and cancel leave a
 * fixed success notice (accept becomes a friend row on refresh).
 */
export function inviteActionSucceeded(
  state: InvitesState,
  outcome: { action: InvitePendingAction; key: string },
): InvitesState {
  const incoming = state.incoming
    .filter((row) => !(outcome.action !== 'cancel' && row.key === outcome.key))
    .map((row) => withIncomingLock(row, null));
  const outgoing = state.outgoing
    .filter((row) => !(outcome.action === 'cancel' && row.key === outcome.key))
    .map((row) => withOutgoingLock(row, null));
  const next: InvitesState = { incoming, outgoing, pending: null };
  if (outcome.action === 'decline') next.notice = INVITES_COPY.declinedNotice;
  else if (outcome.action === 'cancel') next.notice = INVITES_COPY.cancelledNotice;
  return next;
}
