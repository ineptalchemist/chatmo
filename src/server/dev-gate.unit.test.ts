import { describe, expect, it } from 'vitest';
import { devRouteBlocked, isDevRequestPath } from './dev-gate';

describe('/dev route gating (#67)', () => {
  it('recognises the /dev tree only', () => {
    for (const path of [
      '/dev',
      '/dev/',
      '/dev/gallery',
      '/dev/stories',
      '/dev/profile',
      '/dev/home',
      '/dev/landing',
      '/dev/errors',
      '/dev/create-space',
      '/dev/story-scenes',
      '/dev/story-scenes/dusk.png',
      '/dev/messages/did:plc:example',
    ]) {
      expect(isDevRequestPath(path)).toBe(true);
    }
    for (const path of ['/', '/developer', '/devx', '/stories/dev', '/media/dev']) {
      expect(isDevRequestPath(path)).toBe(false);
    }
  });

  it('blocks the /dev tree in production builds and allows it in development', () => {
    for (const path of [
      '/dev',
      '/dev/stories',
      '/dev/gallery',
      '/dev/profile',
      '/dev/home',
      '/dev/landing',
      '/dev/errors',
      '/dev/story-scenes/dusk.png',
    ]) {
      expect(devRouteBlocked(path, false)).toBe(true);
      expect(devRouteBlocked(path, true)).toBe(false);
    }
    expect(devRouteBlocked('/', false)).toBe(false);
    expect(devRouteBlocked('/stories', false)).toBe(false);
  });
});
