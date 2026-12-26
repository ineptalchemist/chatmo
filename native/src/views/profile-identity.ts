// Pure profile identity and person-row helpers (D35/D38 slice F): mirrors the
// web profile-display contract for the read-only identity header and friend/
// invite rows - display name, then @handle, then a shortened DID; the initials
// chip and deterministic pastel tone come from the DID. No DOM, no clock.
// Tests: native/test/views-profile.test.ts.
import type { FriendInfo, FriendInviteInfo } from '../data/friends';
import { avatarToneFor, shortDid, storyInitial, type AvatarTone } from './author';

export interface ProfilePersonInput {
  did: string;
  displayName?: string | null;
  handle?: string | null;
  avatarCid?: string | null;
}

export interface ProfilePersonView {
  did: string;
  /** Visible primary label: display name, then @handle, then short DID. */
  name: string;
  /** @handle when known (never an invented handle). */
  handle?: string;
  /** Secondary line: @handle when known, otherwise the short DID. */
  meta: string;
  shortDid: string;
  initial: string;
  tone: AvatarTone;
  avatarCid?: string;
  hasAvatar: boolean;
}

export type ProfileIdentityView = ProfilePersonView;

export interface ProfileIdentityInput {
  did: string;
  displayName?: string | null;
  handle?: string | null;
  avatarCid?: string | null;
}

function clean(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function profilePersonView(input: ProfilePersonInput): ProfilePersonView {
  const did = input.did;
  const displayName = clean(input.displayName);
  const handleValue = clean(input.handle);
  const handle = handleValue ? `@${handleValue}` : undefined;
  const short = shortDid(did);
  const name = displayName ?? handle ?? short;
  const meta = handle ?? short;
  const avatarCid = clean(input.avatarCid);
  return {
    did,
    name,
    ...(handle !== undefined ? { handle } : {}),
    meta,
    shortDid: short,
    initial: storyInitial(name || did),
    tone: avatarToneFor(did),
    ...(avatarCid !== undefined ? { avatarCid } : {}),
    hasAvatar: avatarCid !== undefined,
  };
}

export function buildProfileIdentity(input: ProfileIdentityInput): ProfileIdentityView {
  return profilePersonView({
    did: input.did,
    displayName: input.displayName,
    handle: input.handle,
    avatarCid: input.avatarCid,
  });
}

export function friendPersonInput(friend: FriendInfo): ProfilePersonInput {
  return {
    did: friend.did,
    displayName: friend.displayName,
    handle: friend.handle,
    avatarCid: friend.avatar?.cid,
  };
}

export function invitePersonInput(invite: FriendInviteInfo): ProfilePersonInput {
  return {
    did: invite.did,
    displayName: invite.displayName,
    handle: invite.handle,
    avatarCid: invite.avatar?.cid,
  };
}
