// Pure display helpers shared by the friends page and the stories surfaces.
// Priority for the primary label: display name, then @handle, then a shortened
// DID; the secondary line is @handle when known, otherwise the shortened DID.
import type { PublicProfile } from './space-view';

export function shortDid(value: string): string {
  return value.length > 16 ? `${value.slice(0, 12)}…${value.slice(-4)}` : value;
}

// Story/comment surfaces historically stripped the DID method prefix before
// shortening; keep that shape so existing fallbacks look the same.
export function shortDidTail(value: string): string {
  const tail = value.replace(/^did:(plc|web):/, '') || value;
  return tail.length > 16 ? `${tail.slice(0, 12)}…${tail.slice(-4)}` : tail;
}

function displayNameValue(profile: PublicProfile | undefined): string | undefined {
  const trimmed = profile?.displayName?.trim();
  return trimmed ? trimmed : undefined;
}

export function handleLabel(profile: PublicProfile | undefined): string | undefined {
  const handle = profile?.handle?.trim();
  return handle ? `@${handle}` : undefined;
}

export function profileName(
  profile: PublicProfile | undefined,
  repo: string,
  short: (value: string) => string = shortDid,
): string {
  return displayNameValue(profile) ?? handleLabel(profile) ?? short(repo);
}

export function profileHandleOrDid(
  profile: PublicProfile | undefined,
  repo: string,
  short: (value: string) => string = shortDid,
): string {
  return handleLabel(profile) ?? short(repo);
}

// Show the handle as a secondary line only when the primary label is a
// display name (so a handle-only profile does not repeat itself).
export function profileSecondaryHandle(profile: PublicProfile | undefined): string | undefined {
  return displayNameValue(profile) ? handleLabel(profile) : undefined;
}

export function profileInitial(profile: PublicProfile | undefined, repo: string): string {
  const candidates = [displayNameValue(profile), profile?.handle?.trim(), repo.trim()];
  for (const source of candidates) {
    if (!source) continue;
    const letter = source.replace(/[^A-Za-z0-9]/g, '').charAt(0);
    if (letter) return letter.toUpperCase();
  }
  return '?';
}

export type AvatarTint = 'gold' | 'foam' | 'rose' | 'iris';

// Deterministic fixed-pastel avatar fill for a DID (same hash as the friends
// rows): the same member gets the same chip everywhere in the UI.
export function avatarTint(value: string): AvatarTint {
  let hash = 0;
  for (const char of value) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return (['rose', 'iris', 'foam', 'gold'] as const)[hash % 4];
}
