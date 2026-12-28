// Cache policy for copied public/ assets and Vite's hashed /_astro/ build
// output (#107, #108, D37). HTML keeps `private, no-store` and member-only
// /media + /avatar keep `private, no-cache` with ETag/304 revalidation
// (security-headers.ts, media-handler.ts, avatar-handler.ts).
export const PUBLIC_ASSET_CACHE_CONTROL = 'public, max-age=31536000, immutable';
export const UNHASHED_PUBLIC_ASSET_CACHE_CONTROL = 'public, max-age=3600';

// Font/icon/art files plus the font licence `.txt` files. HTML, JSON,
// extension-less routes and README markdown never match, so an app route or
// 404 page can never inherit the public asset policy.
const STATIC_ASSET_PATH = /\.(?:woff2|png|jpe?g|webp|gif|svg|ico|css|js|txt)$/i;

import { posix } from 'node:path';

function normalizedStaticAssetPathname(url: string | undefined): string | null {
  if (!url) return null;
  let pathname = url.split(/[?#]/, 1)[0] ?? '';
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (!pathname.startsWith('/')) pathname = `/${pathname}`;
  const normalized = posix.normalize(pathname);
  return STATIC_ASSET_PATH.test(normalized) ? normalized : null;
}

export function isStaticAssetPath(url: string | undefined): boolean {
  return normalizedStaticAssetPathname(url) !== null;
}

export interface CacheHeaderRequest {
  url?: string;
}

export interface CacheHeaderResponse {
  getHeader(name: string): number | string | string[] | undefined;
  setHeader(name: string, value: string): unknown;
}

export function applyPublicAssetCacheHeaders(
  req: CacheHeaderRequest,
  res: CacheHeaderResponse,
): void {
  const pathname = normalizedStaticAssetPathname(req.url);
  if (!pathname) return;
  // The adapter's static handler (send) only writes its default
  // `public, max-age=0` when no Cache-Control exists yet, so pre-setting the
  // header on the Node response wins; HTML/route responses overwrite it with
  // their own policy.
  if (res.getHeader('Cache-Control')) return;
  res.setHeader(
    'Cache-Control',
    pathname.startsWith('/_astro/')
      ? PUBLIC_ASSET_CACHE_CONTROL
      : UNHASHED_PUBLIC_ASSET_CACHE_CONTROL,
  );
}

export interface RequestListenerServer {
  prependListener(
    event: 'request',
    listener: (req: CacheHeaderRequest, res: CacheHeaderResponse) => void,
  ): unknown;
}

// scripts/start.mjs calls this on the @astrojs/node standalone server so the
// policy is applied before its static/SSR listener runs, without replacing the
// adapter's server (runtime PORT/HOST, TLS and logging stay intact).
export function attachPublicAssetCacheHeaders(server: RequestListenerServer): void {
  server.prependListener('request', (req, res) => {
    applyPublicAssetCacheHeaders(req, res);
  });
}
