// Configuration, read lazily from the environment. Server-only.
// Tests: config.unit.test.ts.
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createPrivateKey, randomBytes, type JsonWebKey } from 'node:crypto';
import {
  parsePreviousSessionKeys,
  parseSessionKey,
  type SessionCipherConfig,
} from './session-cipher.ts';

// The confidential client's single signing key id and algorithm. Preflight
// validates any JWK `kid`/`alg` fields against these so a stale or mismatched
// key is rejected before the server starts.
export const CLIENT_KEY_ID = 'chatmo-client-key-1';
export const CLIENT_KEY_ALG = 'ES256';

// The app's space scopes, narrowed to the named community space type and the
// collections/actions the app currently uses. Under D17/D18 every account is
// the authority of its own personal space: grants that only ever touch the
// signed-in member's own space use `authority=self`, while grants that act in
// another member's space keep `authority=*` because there is no single
// community authority DID to name (#32/D3). Read and manage grants stay bare
// (`collection` omitted): the PDS expands them from the published
// `space.chatmo.community` declaration (published 2026-12-25, #32/D29) at token
// issuance, including for `authority=self` and `authority=*`. Write grants
// still name their explicit collection.
export const SPACE_SCOPES = [
  // Reads friends' personal spaces (and own), so authority=*.
  'space:space.chatmo.community?authority=*&action=read',
  // `manage` is disjoint from `action`; specify read_self explicitly so the
  // parser does not default to the broad read/create/update/delete action set.
  // Creates the signed-in member's own personal space.
  'space:space.chatmo.community?authority=self&action=read_self&manage=create',
  // D18: manage=update adds/removes friends in your own personal space
  // (putMembers / removeMembers). Keep action=read_self explicit.
  'space:space.chatmo.community?authority=self&action=read_self&manage=update',
  // Stories go to the signed-in member's own space (openCommunitySpace opens
  // at:space/<own did>/...). The legacy community post/media server helpers
  // have no web UI caller and are not granted (#32).
  'space:space.chatmo.community?authority=self&collection=space.chatmo.story&action=create',
  // Used only for opportunistic cleanup of the signed-in author's own expired
  // stories; another repo's records cannot be deleted by the space authority.
  'space:space.chatmo.community?authority=self&collection=space.chatmo.story&action=delete',
  // The profile is also copied into the other member's space
  // (ensureProfileInSpace), so authority=*.
  'space:space.chatmo.community?authority=*&collection=space.chatmo.profile&action=create',
  'space:space.chatmo.community?authority=*&collection=space.chatmo.profile&action=update',
  // D18 story comments live in the story owner's space: create own comments;
  // delete own expired comments while still a member (createStoryComment and
  // expired comment cleanup), so authority=*.
  'space:space.chatmo.community?authority=*&collection=space.chatmo.storyComment&action=create',
  'space:space.chatmo.community?authority=*&collection=space.chatmo.storyComment&action=delete',
  // D42 home is one record (`literal:self`) in the signed-in member's own
  // personal space; self create/update/delete grants (reset deletes it).
  // Reads use the existing collection-less authority=* read grant.
  'space:space.chatmo.community?authority=self&collection=space.chatmo.home&action=create',
  'space:space.chatmo.community?authority=self&collection=space.chatmo.home&action=update',
  'space:space.chatmo.community?authority=self&collection=space.chatmo.home&action=delete',
  // D18 friend roster records live in the owner's own space
  // (addMemberInOwnSpace / removeMemberFromOwnSpace).
  'space:space.chatmo.community?authority=self&collection=space.chatmo.member&action=create',
  'space:space.chatmo.community?authority=self&collection=space.chatmo.member&action=update',
  'space:space.chatmo.community?authority=self&collection=space.chatmo.member&action=delete',
  // D39 direct messages use per-author outbox spaces under the separate
  // `space.chatmo.direct` space type. Manage grants only ever touch the
  // signed-in member's own outbox, so authority=self; they stay bare so the
  // PDS expands them from the published `space.chatmo.direct` declaration
  // (which includes `space.chatmo.message`) at token issuance.
  'space:space.chatmo.direct?authority=self&action=read_self&manage=create',
  'space:space.chatmo.direct?authority=self&action=read_self&manage=update',
  // Own messages are written and deleted only in the signed-in member's own
  // outbox; the peer's outbox is read-only.
  'space:space.chatmo.direct?authority=self&collection=space.chatmo.message&action=create',
  'space:space.chatmo.direct?authority=self&collection=space.chatmo.message&action=delete',
  // Reads both the member's own outbox and each mutual's outbox (there is no
  // single direct-space authority DID to name), so authority=*.
  'space:space.chatmo.direct?authority=*&action=read',
];
// Explicit blob scopes replace transition:generic, which grants nothing in
// spaces; these match ACCEPTED_MEDIA_MIME_TYPES in space-view.ts.
export const BLOB_SCOPES = [
  'blob:image/jpeg',
  'blob:image/png',
  'blob:image/webp',
];
// The base scope list shared by the web confidential client (joined into
// SCOPE) and the native public client metadata. The native client adds the
// invite rendezvous rpc permissions on top (src/server/native-metadata.ts).
export const BASE_SCOPES = ['atproto', ...BLOB_SCOPES, ...SPACE_SCOPES];
export const SCOPE = BASE_SCOPES.join(' ');

export interface AppConfig {
  origin: string;
  clientId: string;
  redirectUri: string;
  devPlcUrl: string | undefined;
  isDevelopment: boolean;
  spaceScopes: string[];
  scope: string;
  sessionCipher?: SessionCipherConfig;
}

// Development is explicit: `astro dev` (`import.meta.env.DEV`, replaced at
// build time). The local PDS/PLC fixture (`CHATMO_DEV_PLC_URL`) is only
// allowed in a development build; a production build fails fast if it is set.
// A built server validates its key and origin.
function isDevBuild(): boolean {
  // Vite/Astro replaces `import.meta.env.DEV` with a literal at build time.
  // The try/catch keeps this module importable from plain Node (the
  // scripts/start.mjs preflight), where import.meta.env does not exist.
  try {
    return import.meta.env.DEV === true;
  } catch {
    return false;
  }
}

export function isDevelopmentMode(
  env: NodeJS.ProcessEnv = process.env,
  devBuild: boolean = isDevBuild(),
): boolean {
  void env;
  return devBuild;
}

function validateProductionOrigin(raw: string | undefined): string {
  if (!raw) {
    throw new Error(
      'CHATMO_ORIGIN is required in production: set it to an https origin with no port or path (for example https://chatmo.example).',
    );
  }
  const origin = raw.replace(/\/$/, '');
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new Error(
      'CHATMO_ORIGIN is not a valid URL in production: expected an https origin with no port or path (for example https://chatmo.example).',
    );
  }
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== '' ||
    url.pathname !== '/' ||
    url.search !== '' ||
    url.hash !== '' ||
    url.origin !== origin
  ) {
    throw new Error(
      'CHATMO_ORIGIN must be an https origin with no port or path in production (for example https://chatmo.example).',
    );
  }
  return origin;
}

// A client key must be a complete ES256 private JWK. Error messages never
// include the value (or a parse error snippet that could contain it).
function parseClientJwk(raw: string, source: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${source} is not valid JSON (value not shown).`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${source} must be a JSON Web Key object (value not shown).`);
  }
  const jwk = parsed as Record<string, unknown>;
  if (jwk.kid !== undefined && jwk.kid !== CLIENT_KEY_ID) {
    throw new Error(
      `${source} has an unsupported kid (expected ${CLIENT_KEY_ID}; value not shown).`,
    );
  }
  if (jwk.alg !== undefined && jwk.alg !== CLIENT_KEY_ALG) {
    throw new Error(
      `${source} has an unsupported alg (expected ${CLIENT_KEY_ALG}; value not shown).`,
    );
  }
  if (
    jwk.kty !== 'EC' ||
    jwk.crv !== 'P-256' ||
    typeof jwk.x !== 'string' ||
    typeof jwk.y !== 'string' ||
    typeof jwk.d !== 'string' ||
    jwk.x.length === 0 ||
    jwk.y.length === 0 ||
    jwk.d.length === 0
  ) {
    throw new Error(
      `${source} must be an ES256 private JWK (kty EC, crv P-256, x, y, d; value not shown).`,
    );
  }
  try {
    createPrivateKey({ key: jwk as JsonWebKey, format: 'jwk' });
  } catch {
    throw new Error(`${source} is not a valid ES256 private JWK (value not shown).`);
  }
  return jwk;
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  devBuild: boolean = isDevBuild(),
): AppConfig {
  // Development only: the local PDS+PLC fixture (scripts/local-pds.mjs).
  // A production build must never run with the fixture gate enabled: it would
  // allow loopback HTTP, the global fetch and the login-throttle bypass.
  const devPlcUrl = env.CHATMO_DEV_PLC_URL || undefined;
  if (devPlcUrl && !devBuild) {
    throw new Error(
      'CHATMO_DEV_PLC_URL is only allowed in development (astro dev); unset it for a production build.',
    );
  }
  const development = devBuild;
  const origin = development
    ? (env.CHATMO_ORIGIN ?? 'https://chatmo.localtest.me').replace(/\/$/, '')
    : validateProductionOrigin(env.CHATMO_ORIGIN);

  if (env.CHATMO_CLIENT_KEY) parseClientJwk(env.CHATMO_CLIENT_KEY, 'CHATMO_CLIENT_KEY');
  const sessionCipher = loadSessionCipherConfig(env, undefined, development);

  if (!development && !env.CHATMO_CLIENT_KEY) {
    throw new Error(
      'CHATMO_CLIENT_KEY is required in production: set it to the confidential client private JWK JSON (value not shown).',
    );
  }

  return {
    origin,
    clientId: `${origin}/client-metadata.json`,
    redirectUri: `${origin}/oauth/callback`,
    devPlcUrl,
    isDevelopment: development,
    spaceScopes: SPACE_SCOPES,
    scope: SCOPE,
    ...(sessionCipher ? { sessionCipher } : {}),
  };
}

export const DEFAULT_DEV_SESSION_KEY_PATH = new URL(
  '../../.dev-keys/session-key.json',
  import.meta.url,
).pathname;

// Parse an existing development key without ever printing its contents. Read
// failures and invalid data share one value-free error at this trust boundary.
function parseDevelopmentSessionKeyFile(devKeyPath: string): SessionCipherConfig['current'] {
  let raw: string;
  try {
    raw = readFileSync(devKeyPath, 'utf8');
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      throw error;
    }
    throw new Error(`the development session key file (${devKeyPath}) is invalid (value not shown).`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`the development session key file (${devKeyPath}) is invalid (value not shown).`);
  }
  const entry = parsed as { key?: unknown };
  if (!entry || typeof entry !== 'object' || typeof entry.key !== 'string') {
    throw new Error(`the development session key file (${devKeyPath}) is invalid (value not shown).`);
  }
  return parseSessionKey(entry.key, `the development session key file (${devKeyPath})`);
}

// Production always requires an external current key. Development may persist
// an automatically generated key under .dev-keys so local sessions survive a
// restart. The JSON file exists only to carry a versioned key id + base64url
// material and has the same restrictive treatment as the client signing JWK.
export function loadSessionCipherConfig(
  env: NodeJS.ProcessEnv = process.env,
  devKeyPath: string = DEFAULT_DEV_SESSION_KEY_PATH,
  development: boolean = isDevelopmentMode(env),
): SessionCipherConfig | undefined {
  let current;
  if (env.CHATMO_SESSION_KEY) {
    current = parseSessionKey(env.CHATMO_SESSION_KEY, 'CHATMO_SESSION_KEY');
  } else if (!development) {
    throw new Error(
      'CHATMO_SESSION_KEY is required in production: set <keyId>:<base64-or-base64url-32-byte-key> (value not shown).',
    );
  } else {
    try {
      current = parseDevelopmentSessionKeyFile(devKeyPath);
    } catch (error) {
      const missing =
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'ENOENT';
      if (!missing) throw error;

      current = { id: 'dev1', key: randomBytes(32) };
      mkdirSync(dirname(devKeyPath), { recursive: true, mode: 0o700 });
      try {
        writeFileSync(
          devKeyPath,
          JSON.stringify({ key: `${current.id}:${current.key.toString('base64url')}` }),
          { flag: 'wx', mode: 0o600 },
        );
      } catch (createError) {
        const collision =
          createError &&
          typeof createError === 'object' &&
          'code' in createError &&
          createError.code === 'EEXIST';
        if (!collision) throw createError;
        current = parseDevelopmentSessionKeyFile(devKeyPath);
      }
    }
  }

  const previous = parsePreviousSessionKeys(
    env.CHATMO_SESSION_PREVIOUS_KEYS,
    'CHATMO_SESSION_PREVIOUS_KEYS',
  );
  const ids = [current.id, ...previous.map((key) => key.id)];
  if (new Set(ids).size !== ids.length) {
    throw new Error('OAuth session encryption key ids must be unique.');
  }
  return { current, previous };
}

// The confidential client's signing key: a JWK from the environment in
// production, or a generated key persisted under .dev-keys/ in development.
// Production never reads or writes the dev key file.
export const DEFAULT_DEV_KEY_PATH = new URL('../../.dev-keys/client-key.json', import.meta.url).pathname;

export function loadClientJwk(
  env: NodeJS.ProcessEnv = process.env,
  devKeyPath: string = DEFAULT_DEV_KEY_PATH,
  devBuild: boolean = isDevBuild(),
): Record<string, unknown> | null {
  if (env.CHATMO_CLIENT_KEY) return parseClientJwk(env.CHATMO_CLIENT_KEY, 'CHATMO_CLIENT_KEY');
  const development = devBuild;
  if (!development) {
    throw new Error(
      'CHATMO_CLIENT_KEY is required in production: set it to the confidential client private JWK JSON (value not shown).',
    );
  }
  if (existsSync(devKeyPath)) {
    const raw = readFileSync(devKeyPath, 'utf8');
    return parseClientJwk(raw, `the development client key file (${devKeyPath})`);
  }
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
interface ParsedSpaceScope {
  spaceType: string;
  authority: string;
  skey: string;
  collections: string[] | null;
  actions: string[];
  manage: string[] | null;
}

// Minimal parser for the space grant syntax used by our config and by tokens
// issued after the PDS expands a bare space type's collections
// (`space:<type>?authority=...&collection=...&action=...&manage=...`).
function parseSpaceScope(token: string): ParsedSpaceScope | null {
  if (!token.startsWith('space:')) return null;
  const rest = token.slice('space:'.length);
  const queryAt = rest.indexOf('?');
  const spaceType = queryAt === -1 ? rest : rest.slice(0, queryAt);
  if (!spaceType) return null;
  const params = new URLSearchParams(queryAt === -1 ? '' : rest.slice(queryAt + 1));
  const authority = params.get('authority') ?? 'self';
  const skey = params.get('skey') ?? '*';
  const collectionsRaw = params.getAll('collection');
  const collections = collectionsRaw.length
    ? collectionsRaw.includes('*')
      ? ['*']
      : [...new Set(collectionsRaw)]
    : null;
  const actionsRaw = params.getAll('action');
  const actions = actionsRaw.length
    ? [...new Set(actionsRaw)]
    : ['read', 'create', 'update', 'delete'];
  const manageRaw = params.getAll('manage');
  const manage = manageRaw.length ? [...new Set(manageRaw)] : null;
  return { spaceType, authority, skey, collections, actions, manage };
}

function spacePermissionCovers(
  required: ParsedSpaceScope,
  granted: ParsedSpaceScope,
  userDid?: string,
): boolean {
  if (required.spaceType === '*') {
    if (granted.spaceType !== '*') return false;
  } else if (granted.spaceType !== '*' && granted.spaceType !== required.spaceType) {
    return false;
  }
  const requiredAuthority =
    required.authority === 'self' && userDid !== undefined ? userDid : required.authority;
  if (requiredAuthority === '*') {
    if (granted.authority !== '*') return false;
  } else if (granted.authority !== '*' && granted.authority !== requiredAuthority) {
    return false;
  }
  if (required.skey !== '*' && granted.skey !== '*' && granted.skey !== required.skey) {
    return false;
  }
  // Tokens issued before the named space type was published carry
  // collection=* on read/manage grants. Require a fresh, declaration-expanded
  // grant (or a matching bare scope) so old wildcard tokens re-consent.
  if (required.collections === null && granted.collections?.includes('*')) return false;

  for (const action of required.actions) {
    if (action === 'read') {
      if (!granted.actions.includes('read')) return false;
    } else if (action === 'read_self') {
      if (!granted.actions.includes('read') && !granted.actions.includes('read_self')) {
        return false;
      }
    } else if (action === 'create' || action === 'update' || action === 'delete') {
      if (!granted.actions.includes(action)) return false;
      if (!granted.collections) return false;
      if (required.collections === null) {
        if (granted.collections.length === 0) return false;
      } else if (required.collections.includes('*')) {
        if (!granted.collections.includes('*')) return false;
      } else if (
        !granted.collections.includes('*') &&
        !required.collections.every((collection) => granted.collections!.includes(collection))
      ) {
        return false;
      }
    } else {
      return false;
    }
  }
  if (required.manage && required.manage.length > 0) {
    if (!granted.manage) return false;
    for (const op of required.manage) {
      if (!granted.manage.includes(op)) return false;
    }
  }
  return true;
}

export function scopeCoversConfig(
  scope: unknown,
  requiredScope = loadConfig().scope,
  userDid?: string,
): boolean {
  if (typeof scope !== 'string') return false;
  const grantedTokens = scope.split(/\s+/).filter(Boolean);
  const granted = new Set(grantedTokens);
  const grantedSpaces = grantedTokens
    .map(parseSpaceScope)
    .filter((parsed): parsed is ParsedSpaceScope => parsed !== null);
  const required = requiredScope.split(/\s+/).filter(Boolean);
  return required.every((token) => {
    if (granted.has(token)) return true;
    if (userDid !== undefined && granted.has(resolveSelfAuthority(token, userDid))) return true;
    const parsedRequired = parseSpaceScope(token);
    if (!parsedRequired) return false;
    return grantedSpaces.some((parsedGranted) =>
      spacePermissionCovers(parsedRequired, parsedGranted, userDid),
    );
  });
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
