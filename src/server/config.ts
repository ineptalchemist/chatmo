// Configuration, read lazily from the environment. Server-only.
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// The app's space scopes. The community space type comes from our own domain
// once it is chosen; until then, wildcard and collection scopes.
export const SPACE_SCOPES = [
  'space:*?authority=*&action=read_self',
  'space:*?authority=*&action=read',
  'space:*?authority=*&manage=create',
  'space:*?authority=*&collection=com.yapchat.post&action=create',
  'space:*?authority=*&collection=com.yapchat.story&action=create',
  'space:*?authority=*&collection=com.yapchat.media&action=create',
  'space:*?authority=*&collection=com.yapchat.profile&action=create',
  'space:*?authority=*&collection=com.yapchat.profile&action=update',
];
export const SCOPE = ['atproto', 'transition:generic', ...SPACE_SCOPES].join(' ');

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
