// Native build/runtime configuration (D38 slice D): the production client
// metadata URL is compiled in so the onboarding flow never asks for it. Dev
// builds may override it at build time with VITE_CHATMO_CLIENT_METADATA_URL; an
// invalid override falls back to production.
export const PRODUCTION_CLIENT_METADATA_URL = 'https://chatmo.space/native/client-metadata.json';

export function resolveClientMetadataUrl(envOverride?: string): string {
  const candidate = (envOverride ?? '').trim();
  if (!candidate) return PRODUCTION_CLIENT_METADATA_URL;
  try {
    const url = new URL(candidate);
    if (
      url.protocol === 'https:' &&
      url.username === '' &&
      url.password === '' &&
      url.search === '' &&
      url.hash === ''
    ) {
      return url.href;
    }
  } catch {
    // fall through to production metadata
  }
  return PRODUCTION_CLIENT_METADATA_URL;
}

export function resolveDohEndpoint(envOverride?: string): string | undefined {
  const candidate = (envOverride ?? '').trim();
  if (!candidate) return undefined;
  try {
    const url = new URL(candidate);
    if (url.protocol === 'https:') return url.href;
  } catch {
    // ignore invalid override
  }
  return undefined;
}
