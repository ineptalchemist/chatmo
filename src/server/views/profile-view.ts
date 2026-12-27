// Pure /profile page view model and friends POST boundary validation (D37).
// No Date.now() and no OAuth/PDS imports: the page passes the already-loaded
// identity/friends reads and the caught action/load errors, so unit tests and
// the page agree on the same state and the friends branch is a compile-checked
// union. Display formatting stays identical to the former inline page helpers
// (displayName > @handle > short DID; date labels are UTC "dec 24" style).
import type {
  FriendInfo,
  FriendInviteInfo,
  FriendsState,
  PublicProfile,
} from '../space-view';
import {
  avatarTint,
  handleLabel,
  profileInitial,
  profileName,
  shortDid,
  type AvatarTint,
} from '../profile-display';
import { messageThreadHref } from './messages-view';

export interface ProfileIdentityView {
  did: string;
  name: string;
  handle?: string;
  shortDid: string;
  tint: AvatarTint;
  initials: string;
  hasAvatar: boolean;
}

export interface ProfilePersonView {
  did: string;
  name: string;
  meta: string;
  initial: string;
  tint: AvatarTint;
  hasAvatar: boolean;
}

export interface ProfileIncomingInviteView extends ProfilePersonView {
  id?: string;
  invitedLabel: string;
  accepting: boolean;
  acceptLabel: 'accept' | 'continue';
}

export interface ProfileOutgoingInviteView extends ProfilePersonView {
  id?: string;
  sentLabel: string;
  accepting: boolean;
  declined: boolean;
  canCancel: boolean;
  canDismiss: boolean;
  isOpenLink: boolean;
}

export type ProfileMutualView = ProfilePersonView & {
  // D39: link into the 1:1 direct-message thread with this mutual.
  messageHref: string;
};

export interface ProfileViewBase {
  identity: ProfileIdentityView;
  mutualCount: number;
  mutualLabel: string;
  // Fixed user-facing alert copy in render order: the friends action error
  // first, then a friends load failure.
  alerts: string[];
}

export type ProfileView =
  | (ProfileViewBase & {
      kind: 'ready';
      incoming: ProfileIncomingInviteView[];
      outgoing: ProfileOutgoingInviteView[];
      mutuals: ProfileMutualView[];
      showEmpty: boolean;
    })
  | (ProfileViewBase & { kind: 'load-error' });

// Friend rows carry the member's handle plus displayName/avatar (space
// profile first, public Bluesky profile fallback; D42). The visible name is the display
// name, then @handle, then the shortened DID; the meta line prefers @handle
// and keeps the full DID in the title/tooltip.
export function personName(
  displayName: string | undefined,
  value: string,
  handle?: string,
): string {
  const trimmed = displayName?.trim();
  if (trimmed) return trimmed;
  const handleValue = handle?.trim();
  if (handleValue) return `@${handleValue}`;
  return shortDid(value);
}

export function personMeta(handle: string | undefined, value: string): string {
  const handleValue = handle?.trim();
  return handleValue ? `@${handleValue}` : shortDid(value);
}

export function initialOf(name: string, value: string): string {
  const source = name.trim() || value.trim();
  const letter = source.replace(/^@/, '').replace(/[^A-Za-z0-9]/g, '').charAt(0);
  return (letter || '?').toUpperCase();
}

export function dateLabel(stamp: string): string {
  const date = new Date(stamp);
  if (Number.isNaN(date.valueOf())) return stamp;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
    .format(date)
    .toLowerCase();
}

function personView(
  person: FriendInfo | FriendInviteInfo,
  hasAvatar: boolean,
): ProfilePersonView {
  const name = personName(person.displayName, person.did, person.handle);
  return {
    did: person.did,
    name,
    meta: personMeta(person.handle, person.did),
    initial: initialOf(name, person.did),
    tint: avatarTint(person.did),
    hasAvatar,
  };
}

export interface BuildProfileViewInput {
  viewerDid: string;
  viewerProfile?: PublicProfile | null;
  friends?: FriendsState | null;
  actionError?: string | null;
  loadError?: string | null;
}

export function buildProfileView(input: BuildProfileViewInput): ProfileView {
  const profile = input.viewerProfile ?? undefined;
  const identity: ProfileIdentityView = {
    did: input.viewerDid,
    name: profileName(profile, input.viewerDid),
    handle: handleLabel(profile),
    shortDid: shortDid(input.viewerDid),
    tint: avatarTint(input.viewerDid),
    initials: profileInitial(profile, input.viewerDid),
    hasAvatar: Boolean(profile?.avatar),
  };

  const alerts: string[] = [];
  if (input.actionError) alerts.push(input.actionError);
  if (input.loadError) alerts.push(input.loadError);

  const state: FriendsState = input.friends ?? { friends: [], incoming: [], outgoing: [] };
  const mutualCount = state.friends.length;
  const mutualLabel = `${mutualCount} ${mutualCount === 1 ? 'mutual' : 'mutuals'}`;
  const base: ProfileViewBase = { identity, mutualCount, mutualLabel, alerts };

  if (input.loadError) {
    return { ...base, kind: 'load-error' };
  }

  const incoming: ProfileIncomingInviteView[] = state.incoming.map((invite) => ({
    ...personView(invite, Boolean(invite.avatar)),
    id: invite.id,
    invitedLabel: dateLabel(invite.createdAt),
    accepting: invite.status === 'accepting',
    acceptLabel: invite.status === 'accepting' ? 'continue' : 'accept',
  }));
  const outgoing: ProfileOutgoingInviteView[] = state.outgoing.map((invite) => ({
    ...personView(invite, Boolean(invite.avatar)),
    ...(invite.requiresSecret ? { name: 'Invite link', meta: 'sent', initial: 'L' } : {}),
    id: invite.id,
    sentLabel: dateLabel(invite.createdAt),
    accepting: invite.status === 'accepting',
    declined: invite.status === 'declined',
    canCancel: invite.status === undefined || invite.status === 'pending',
    canDismiss: invite.status === 'declined',
    isOpenLink: invite.requiresSecret === true,
  }));
  const mutuals: ProfileMutualView[] = state.friends.map((friend) => ({
    ...personView(friend, Boolean(friend.avatar)),
    messageHref: messageThreadHref(friend.did),
  }));
  const hasCircle =
    mutualCount > 0 || state.incoming.length > 0 || state.outgoing.length > 0;

  return {
    ...base,
    kind: 'ready',
    incoming,
    outgoing,
    mutuals,
    showEmpty: !hasCircle,
  };
}

export type ProfilePostForm =
  | { ok: true; intent: 'invite'; handle: string }
  | { ok: true; intent: 'accept'; did: string; inviteId?: string }
  | { ok: true; intent: 'decline'; did: string; inviteId?: string }
  | { ok: true; intent: 'cancel'; did: string; inviteId?: string }
  | { ok: true; intent: 'unfriend'; did: string }
  | { ok: false; rawIntent: string };

// Validate the friends form POST once at the request boundary. Field shapes
// match the former inline page parse: invite carries the handle text, accept
// carries an optional targeted invite id, decline/cancel carry an optional
// invite id, and unfriend carries only the target DID. An unknown intent is
// reported as `ok: false` so the page keeps its existing log/error path.
export function parseProfilePostForm(form: FormData): ProfilePostForm {
  const intent = String(form.get('intent') ?? '');
  const target = String(form.get('did') ?? '');
  const inviteId = String(form.get('id') ?? '');
  if (intent === 'invite') {
    return { ok: true, intent: 'invite', handle: String(form.get('handle') ?? '') };
  }
  if (intent === 'accept') {
    return {
      ok: true,
      intent: 'accept',
      did: target,
      ...(inviteId ? { inviteId } : {}),
    };
  }
  if (intent === 'decline') {
    return {
      ok: true,
      intent: 'decline',
      did: target,
      ...(inviteId ? { inviteId } : {}),
    };
  }
  if (intent === 'cancel') {
    return {
      ok: true,
      intent: 'cancel',
      did: target,
      ...(inviteId ? { inviteId } : {}),
    };
  }
  if (intent === 'unfriend') {
    return { ok: true, intent: 'unfriend', did: target };
  }
  return { ok: false, rawIntent: intent };
}
