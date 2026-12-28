import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  applyPublicAssetCacheHeaders,
  attachPublicAssetCacheHeaders,
  isStaticAssetPath,
  PUBLIC_ASSET_CACHE_CONTROL,
  UNHASHED_PUBLIC_ASSET_CACHE_CONTROL,
} from './static-assets';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

function makeResponse(existing: Record<string, string> = {}) {
  const headers = new Map(
    Object.entries(existing).map(([key, value]) => [key.toLowerCase(), value]),
  );
  return {
    getHeader(name: string) {
      return headers.get(name.toLowerCase());
    },
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
    },
    header(name: string) {
      return headers.get(name.toLowerCase());
    },
  };
}

describe('public asset cache headers (#107, #108, D37)', () => {
  it('uses one-year immutable caching only for Vite-hashed _astro assets', () => {
    expect(PUBLIC_ASSET_CACHE_CONTROL).toBe('public, max-age=31536000, immutable');
    for (const url of [
      '/_astro/global.Dfi-YS75.css',
      '/_astro/StoryDock.CKKmVQB6.css#top',
    ]) {
      expect(isStaticAssetPath(url), url).toBe(true);
      const res = makeResponse();
      applyPublicAssetCacheHeaders({ url }, res);
      expect(res.header('cache-control'), url).toBe(PUBLIC_ASSET_CACHE_CONTROL);
    }
  });

  it('uses one-hour revalidatable caching for unhashed copied public assets', () => {
    expect(UNHASHED_PUBLIC_ASSET_CACHE_CONTROL).toBe('public, max-age=3600');
    for (const url of [
      '/fonts/SpaceMono-Bold.woff2',
      '/fonts/DMMono-Regular.woff2',
      '/fonts/DMMono-Medium.woff2',
      '/fonts/OFL-DMMono.txt',
      '/icons/favicon.svg',
      '/icons/apple-touch-icon.png',
      '/login/dusk-postcard-desktop.svg',
      '/og.png?cache=1',
    ]) {
      expect(isStaticAssetPath(url), url).toBe(true);
      const res = makeResponse();
      applyPublicAssetCacheHeaders({ url }, res);
      expect(res.header('cache-control'), url).toBe(UNHASHED_PUBLIC_ASSET_CACHE_CONTROL);
    }
  });

  it('leaves HTML, routes, JSON, markdown and member media/avatars untouched', () => {
    for (const url of [
      undefined,
      '',
      '/',
      '/stories',
      '/profile',
      '/stories?x=.png',
      '/client-metadata.json',
      '/api/invites/accept',
      '/xrpc/space.chatmo.community.getStories',
      '/.well-known/did.json',
      '/media/did:plc:x/bafkreif7yeehlme6jmawebx7h5oannf2zor45auq2chewt64ugwcu5piya',
      '/avatar/did:plc:x',
      '/fonts/README.md',
      '/fonts/',
      '/bad%2',
    ]) {
      expect(isStaticAssetPath(url), String(url)).toBe(false);
      const res = makeResponse();
      applyPublicAssetCacheHeaders({ url }, res);
      expect(res.header('cache-control'), String(url)).toBeUndefined();
    }
  });

  it('matches percent-encoded static paths and ignores the query string', () => {
    expect(isStaticAssetPath('/icons/favicon%2Epng?size=32')).toBe(true);

    const res = makeResponse();
    applyPublicAssetCacheHeaders({ url: '/og.png?size=large' }, res);
    expect(res.header('cache-control')).toBe(UNHASHED_PUBLIC_ASSET_CACHE_CONTROL);
  });

  it('never overwrites an existing Cache-Control header', () => {
    const res = makeResponse({ 'Cache-Control': 'private, no-cache' });
    applyPublicAssetCacheHeaders({ url: '/fonts/DMMono-Regular.woff2' }, res);
    expect(res.header('cache-control')).toBe('private, no-cache');
  });

  it('attaches before the standalone request listener so the static handler sees it first', async () => {
    const listeners: Array<(req: { url?: string }, res: ReturnType<typeof makeResponse>) => void> = [];
    attachPublicAssetCacheHeaders({
      prependListener(event, listener) {
        expect(event).toBe('request');
        listeners.unshift(listener);
      },
    });
    expect(listeners).toHaveLength(1);

    const res = makeResponse();
    listeners[0]({ url: '/fonts/DMMono-Medium.woff2' }, res);
    expect(res.header('cache-control')).toBe(UNHASHED_PUBLIC_ASSET_CACHE_CONTROL);

    const pageRes = makeResponse();
    listeners[0]({ url: '/stories' }, pageRes);
    expect(pageRes.header('cache-control')).toBeUndefined();

    const dotRes = makeResponse();
    listeners[0]({ url: '/_astro/../og.png' }, dotRes);
    expect(dotRes.header('cache-control')).toBe(UNHASHED_PUBLIC_ASSET_CACHE_CONTROL);

    const encRes = makeResponse();
    listeners[0]({ url: '/%5Fastro/app.B2k9X1.js' }, encRes);
    expect(encRes.header('cache-control')).toBe(PUBLIC_ASSET_CACHE_CONTROL);

    const start = await read('scripts/start.mjs');
    expect(start).toContain("process.env.ASTRO_NODE_AUTOSTART = 'disabled';");
    expect(start).toContain('const { server, done } = startServer();');
    expect(start).toContain('attachPublicAssetCacheHeaders(server.server);');
  });
});
