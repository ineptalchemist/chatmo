// Pure author display helpers for native views (D38): mirrors the web
// profile-display/story-cards contract. Primary label is displayName, then
// @handle, then a shortened DID; the secondary line is @handle only when the
// primary label is a display name (never an invented handle).
// Tests: native/test/views-stories-rail.test.ts.
import type { PublicProfile } from '../data/stories';

export type AvatarTone = 'rose' | 'iris' | 'foam';

export function shortDid(value: string): string {
  return value.length > 16 ? `${value.slice(0, 12)}…${value.slice(-4)}` : value;
}

export function shortDidTail(value: string): string {
  const tail = value.replace(/^did:(plc|web):/, '') || value;
  return tail.length > 16 ? `${tail.slice(0, 12)}…${tail.slice(-4)}` : tail;
}

export function avatarToneFor(repo: string): AvatarTone {
  let hash = 0;
  for (let i = 0; i < repo.length; i += 1) {
    hash = (hash * 31 + repo.charCodeAt(i)) >>> 0;
  }
  const tones: readonly AvatarTone[] = ['rose', 'iris', 'foam'];
  return tones[hash % tones.length] ?? 'rose';
}

export function storyInitial(source: string): string {
  const letter = String(source ?? '')
    .replace(/[^A-Za-z0-9]/g, '')
    .charAt(0);
  return letter ? letter.toUpperCase() : '?';
}

function displayNameValue(profile: PublicProfile | undefined): string | undefined {
  const trimmed = profile?.displayName?.trim();
  return trimmed ? trimmed : undefined;
}

export function handleLabel(profile: PublicProfile | undefined): string | undefined {
  const handle = profile?.handle?.trim();
  return handle ? `@${handle}` : undefined;
}

export function profileName(profile: PublicProfile | undefined, repo: string): string {
  return displayNameValue(profile) ?? handleLabel(profile) ?? shortDidTail(repo);
}

export function profileSecondaryHandle(profile: PublicProfile | undefined): string | undefined {
  return displayNameValue(profile) ? handleLabel(profile) : undefined;
}

export interface AuthorLine {
  did: string;
  name: string;
  handle?: string;
  secondary?: string;
  initial: string;
  tone: AvatarTone;
  avatarCid?: string;
}

export function authorLine(profile: PublicProfile | undefined, repo: string): AuthorLine {
  const name = profileName(profile, repo);
  const handle = handleLabel(profile);
  const secondary = profileSecondaryHandle(profile);
  const avatarCid = profile?.avatar?.cid;
  return {
    did: repo,
    name,
    ...(handle !== undefined ? { handle } : {}),
    ...(secondary !== undefined ? { secondary } : {}),
    initial: storyInitial(name),
    tone: avatarToneFor(repo),
    ...(avatarCid !== undefined ? { avatarCid } : {}),
  };
}
