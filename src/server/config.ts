// Configuration, read lazily from the environment. Server-only.
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// The app's space scopes, narrowed to the named community space type and the
// collections/actions the app currently uses. `authority=*` remains until a
// fixed community authority DID exists (#32 publication/D3): client metadata
// is static and the authority DID is created dynamically. Every grant names an
// explicit collection (`*` where the action is collection-independent, as for
// reads and manage): the PDS resolves the space declaration for a bare named
// type, which fails while `_lexicon` DNS publication is deferred.
export const SPACE_SCOPES = [
  'space:com.yapchat.community?authority=*&collection=*&action=read',
  // `manage` is disjoint from `action`; specify read_self explicitly so the
  // parser does not default to the broad read/create/update/delete action set.
  'space:com.yapchat.community?authority=*&collection=*&action=read_self&manage=create',
  // D18: manage=update adds/removes friends in your own personal space
  // (putMembers / removeMembers). Keep action=read_self explicit.
  'space:com.yapchat.community?authority=*&collection=*&action=read_self&manage=update',
  'space:com.yapchat.community?authority=*&collection=com.yapchat.post&action=create',
  'space:com.yapchat.community?authority=*&collection=com.yapchat.story&action=create',
  // Used only for opportunistic cleanup of the signed-in author's own expired
  // stories; another repo's records cannot be deleted by the space authority.
  'space:com.yapchat.community?authority=*&collection=com.yapchat.story&action=delete',
  'space:com.yapchat.community?authority=*&collection=com.yapchat.media&action=create',
  'space:com.yapchat.community?authority=*&collection=com.yapchat.profile&action=create',
  'space:com.yapchat.community?authority=*&collection=com.yapchat.profile&action=update',
  // D18 story comments: create own comments; delete own expired comments.
  'space:com.yapchat.community?authority=*&collection=com.yapchat.storyComment&action=create',
  'space:com.yapchat.community?authority=*&collection=com.yapchat.storyComment&action=delete',
  // D18 friend roster records in each space authority's repo.
  'space:com.yapchat.community?authority=*&collection=com.yapchat.member&action=create',
  'space:com.yapchat.community?authority=*&collection=com.yapchat.member&action=update',
  'space:com.yapchat.community?authority=*&collection=com.yapchat.member&action=delete',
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
// are treated as current.
export function scopeCoversConfig(scope: unknown, requiredScope = loadConfig().scope): boolean {
  if (typeof scope !== 'string') return false;
  const granted = new Set(scope.split(/\s+/).filter(Boolean));
  const required = requiredScope.split(/\s+/).filter(Boolean);
  return required.every((token) => granted.has(token));
}

// Real OAuthSession instances expose no `scope` property: the granted scope
// lives in the stored token set and is read through async getTokenInfo(false).
// Test agents/session stubs without either shape are treated as current.
export async function sessionHasCurrentScope(session: unknown): Promise<boolean> {
  if (!session || typeof session !== 'object') return false;
  const candidate = session as {
    scope?: unknown;
    getTokenInfo?: (refresh?: boolean | 'auto') => Promise<{ scope?: unknown } | undefined>;
  };
  if ('scope' in candidate) return scopeCoversConfig(candidate.scope);
  if (typeof candidate.getTokenInfo === 'function') {
    try {
      const info = await candidate.getTokenInfo(false);
      return scopeCoversConfig(info?.scope);
    } catch {
      return false;
    }
  }
  return true;
}
