// Configuration, read lazily from the environment. Server-only.
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// The app's space scopes, narrowed to the named community space type and the
// collections/actions the app currently uses. Under D17/D18 every account is
// the authority of its own personal space: grants that only ever touch the
// signed-in member's own space use `authority=self`, while grants that act in
// another member's space keep `authority=*` because there is no single
// community authority DID to name (#32/D3). Every grant names an explicit
// collection (`*` where the action is collection-independent, as for reads
// and manage): the PDS resolves the space declaration for a bare named type,
// which fails while `_lexicon` DNS publication is deferred.
export const SPACE_SCOPES = [
  // Reads friends' personal spaces (and own), so authority=*.
  'space:space.chatmo.community?authority=*&collection=*&action=read',
  // `manage` is disjoint from `action`; specify read_self explicitly so the
  // parser does not default to the broad read/create/update/delete action set.
  // Creates the signed-in member's own personal space.
  'space:space.chatmo.community?authority=self&collection=*&action=read_self&manage=create',
  // D18: manage=update adds/removes friends in your own personal space
  // (putMembers / removeMembers). Keep action=read_self explicit.
  'space:space.chatmo.community?authority=self&collection=*&action=read_self&manage=update',
  // Posts go to the signed-in member's own space (openCommunitySpace opens
  // at:space/<own did>/...).
  'space:space.chatmo.community?authority=self&collection=space.chatmo.post&action=create',
  'space:space.chatmo.community?authority=self&collection=space.chatmo.story&action=create',
  // Used only for opportunistic cleanup of the signed-in author's own expired
  // stories; another repo's records cannot be deleted by the space authority.
  'space:space.chatmo.community?authority=self&collection=space.chatmo.story&action=delete',
  'space:space.chatmo.community?authority=self&collection=space.chatmo.media&action=create',
  // The profile is also copied into the other member's space
  // (ensureProfileInSpace), so authority=*.
  'space:space.chatmo.community?authority=*&collection=space.chatmo.profile&action=create',
  'space:space.chatmo.community?authority=*&collection=space.chatmo.profile&action=update',
  // D18 story comments live in the story owner's space: create own comments;
  // delete own expired comments while still a member (createStoryComment and
  // expired comment cleanup), so authority=*.
  'space:space.chatmo.community?authority=*&collection=space.chatmo.storyComment&action=create',
  'space:space.chatmo.community?authority=*&collection=space.chatmo.storyComment&action=delete',
  // D18 friend roster records live in the owner's own space
  // (addMemberInOwnSpace / removeMemberFromOwnSpace).
  'space:space.chatmo.community?authority=self&collection=space.chatmo.member&action=create',
  'space:space.chatmo.community?authority=self&collection=space.chatmo.member&action=update',
  'space:space.chatmo.community?authority=self&collection=space.chatmo.member&action=delete',
];
// Explicit blob scopes replace transition:generic, which grants nothing in
// spaces; these match ACCEPTED_MEDIA_MIME_TYPES in space-view.ts.
export const BLOB_SCOPES = [
  'blob:image/jpeg',
  'blob:image/png',
  'blob:image/webp',
];
export const SCOPE = ['atproto', ...BLOB_SCOPES, ...SPACE_SCOPES].join(' ');

export interface AppConfig {
  origin: string;
  clientId: string;
  redirectUri: string;
  devPlcUrl: string | undefined;
  isDev: boolean;
  spaceScopes: string[];
  scope: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const origin = (env.YAPCHAT_ORIGIN ?? 'https://yapchat.localtest.me').replace(/\/$/, '');
  // Development only: the local PDS+PLC fixture (scripts/local-pds.mjs).
  const devPlcUrl = env.YAPCHAT_DEV_PLC_URL || undefined;
  return {
    origin,
    clientId: `${origin}/client-metadata.json`,
    redirectUri: `${origin}/oauth/callback`,
    devPlcUrl,
    isDev: Boolean(devPlcUrl),
    spaceScopes: SPACE_SCOPES,
    scope: SCOPE,
  };
}

// The confidential client's signing key: a JWK from the environment in
// production, or a generated key persisted under .dev-keys/ in development.
export const DEFAULT_DEV_KEY_PATH = new URL('../../.dev-keys/client-key.json', import.meta.url).pathname;

export function loadClientJwk(
  env: NodeJS.ProcessEnv = process.env,
  devKeyPath: string = DEFAULT_DEV_KEY_PATH,
): Record<string, unknown> | null {
  if (env.YAPCHAT_CLIENT_KEY) return JSON.parse(env.YAPCHAT_CLIENT_KEY);
  if (existsSync(devKeyPath)) return JSON.parse(readFileSync(devKeyPath, 'utf8'));
  return null;
}

export async function saveDevClientJwk(
  jwk: Record<string, unknown>,
  devKeyPath: string = DEFAULT_DEV_KEY_PATH,
): Promise<void> {
  mkdirSync(dirname(devKeyPath), { recursive: true });
  writeFileSync(devKeyPath, JSON.stringify(jwk), { mode: 0o600 });
}

// D18: old grants predate the manage=update / member / storyComment scopes.
// A restored OAuth session whose scope does not cover the current configured
// scope must re-consent; test agents and session stubs without a scope string
// are treated as current. The PDS resolves `authority=self` in space grants to
// the granting account's DID at token issuance, so resolve the configured
// tokens the same way when the session DID is known.
export function scopeCoversConfig(
  scope: unknown,
  requiredScope = loadConfig().scope,
  userDid?: string,
): boolean {
  if (typeof scope !== 'string') return false;
  const granted = new Set(scope.split(/\s+/).filter(Boolean));
  const required = requiredScope.split(/\s+/).filter(Boolean);
  return required.every(
    (token) =>
      granted.has(token) ||
      (userDid !== undefined && granted.has(resolveSelfAuthority(token, userDid))),
  );
}

function resolveSelfAuthority(token: string, userDid: string): string {
  if (!token.startsWith('space:')) return token;
  return token.replace(/([?&]authority=)self(?=$|&)/, `$1${userDid}`);
}

// Real OAuthSession instances expose no `scope` property: the granted scope
// lives in the stored token set and is read through async getTokenInfo(false).
// Test agents/session stubs without either shape are treated as current.
export async function sessionHasCurrentScope(session: unknown): Promise<boolean> {
  if (!session || typeof session !== 'object') return false;
  const candidate = session as {
    did?: unknown;
    scope?: unknown;
    getTokenInfo?: (refresh?: boolean | 'auto') => Promise<{ scope?: unknown } | undefined>;
  };
  const userDid = typeof candidate.did === 'string' ? candidate.did : undefined;
  if ('scope' in candidate) return scopeCoversConfig(candidate.scope, undefined, userDid);
  if (typeof candidate.getTokenInfo === 'function') {
    try {
      const info = await candidate.getTokenInfo(false);
      return scopeCoversConfig(info?.scope, undefined, userDid);
    } catch {
      return false;
    }
  }
  return true;
}
