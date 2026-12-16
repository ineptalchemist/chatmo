// Configuration, read from the environment. Server-only.
import { readFileSync, existsSync } from 'node:fs';

export const ORIGIN = (process.env.YAPCHAT_ORIGIN ?? 'https://yapchat.localtest.me').replace(/\/$/, '');
export const CLIENT_ID = `${ORIGIN}/client-metadata.json`;
export const REDIRECT_URI = `${ORIGIN}/oauth/callback`;

// Development only: the local PDS+PLC fixture (scripts/local-pds.mjs).
export const DEV_PLC_URL = process.env.YAPCHAT_DEV_PLC_URL || undefined;
export const isDev = Boolean(DEV_PLC_URL);

// The app's space scopes. The community space type comes from our own domain
// once it is chosen; until then, wildcard and collection scopes.
export const SPACE_SCOPES = [
  'space:*?authority=*&action=read_self',
  'space:*?authority=*&action=read',
  'space:*?authority=*&manage=create',
  'space:*?authority=*&collection=com.yapchat.post&action=create',
  'space:*?authority=*&collection=com.yapchat.story&action=create',
];
export const SCOPE = ['atproto', 'transition:generic', ...SPACE_SCOPES].join(' ');

// The confidential client's signing key: a JWK from the environment in
// production, or a generated key persisted under .dev-keys/ in development.
const DEV_KEY_PATH = new URL('../../.dev-keys/client-key.json', import.meta.url).pathname;
export function loadClientJwk(): Record<string, unknown> | null {
  if (process.env.YAPCHAT_CLIENT_KEY) return JSON.parse(process.env.YAPCHAT_CLIENT_KEY);
  if (existsSync(DEV_KEY_PATH)) return JSON.parse(readFileSync(DEV_KEY_PATH, 'utf8'));
  return null;
}
export function saveDevClientJwk(jwk: Record<string, unknown>) {
  const dir = new URL('../../.dev-keys/', import.meta.url).pathname;
  import('node:fs').then(({ mkdirSync, writeFileSync }) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(DEV_KEY_PATH, JSON.stringify(jwk), { mode: 0o600 });
  });
}
