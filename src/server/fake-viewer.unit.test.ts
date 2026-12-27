import { afterEach, describe, expect, it, vi } from 'vitest';

const previousData = process.env.CHATMO_DATA;

afterEach(() => {
  if (previousData === undefined) delete process.env.CHATMO_DATA;
  else process.env.CHATMO_DATA = previousData;
  vi.resetModules();
});

describe('fake mode viewer (#67)', () => {
  it('ignores any sid cookie and always serves the fixture viewer', async () => {
    process.env.CHATMO_DATA = 'fake';
    vi.resetModules();
    const { resolveViewer } = await import('./space-view');
    const { fakeSpaceView, fakeViewerDid } = await import('./fake-space');

    const attacker = 'did:plc:attacker0000000000000000';
    expect(attacker).not.toBe(fakeViewerDid);
    for (const cookie of [undefined, '', attacker, 'another-sid']) {
      const session = await resolveViewer(cookie);
      expect(session?.did).toBe(fakeViewerDid);
      expect(session?.view).toBe(fakeSpaceView);
    }
  }, 15_000);
});
