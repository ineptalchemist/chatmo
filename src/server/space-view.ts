// The view pages render from. Pages depend on the SpaceView interface, not on
// OAuth or a PDS. In development `YAPCHAT_DATA=fake` swaps in an in-memory
// fixture implementation; production builds compile that branch away.
import { createSpaceService } from './space';

export type Did = `did:${string}:${string}`;

export interface FeedItem {
  repo: string;
  rkey: string;
  text: string;
  createdAt: string;
}

export interface StoryItem {
  repo: string;
  rkey: string;
  text?: string;
  image: unknown;
  expiresAt: string;
}

export interface SpaceMember {
  did: string;
  read: boolean;
  write: boolean;
}

export interface SpaceWriteOutput {
  uri: string;
  cid: string;
  validationStatus?: string;
}

export interface SpaceView {
  listFeed(did: string, limit?: number): Promise<FeedItem[]>;
  createPost(did: string, text: string): Promise<SpaceWriteOutput>;
  listStories(did: string): Promise<StoryItem[]>;
  createStory(did: string, image: Uint8Array, mime: string, caption?: string): Promise<SpaceWriteOutput>;
  createCommunitySpace(did: string): Promise<string>;
  listMembers(did: string): Promise<SpaceMember[]>;
}

// Fake data is a development-only affordance. `import.meta.env.DEV` is a
// build-time constant (true under `astro dev`, false under `astro build`), so
// in production this folds to `false` and the fake branches are unreachable.
const FAKE_ENABLED = import.meta.env.DEV && process.env.YAPCHAT_DATA === 'fake';

export function isFakeData(): boolean {
  return FAKE_ENABLED;
}

let pdsView: SpaceView | undefined;

export async function getSpaceView(): Promise<SpaceView> {
  if (FAKE_ENABLED) {
    const { fakeSpaceView } = await import('./fake-space');
    return fakeSpaceView;
  }
  return (pdsView ??= createSpaceService());
}

export interface ViewerSession {
  did: string;
  view: SpaceView;
}

// In fake mode there is no OAuth login, so a missing `did` cookie is treated as
// the fixture viewer. Otherwise a missing cookie means signed out.
export async function resolveViewer(cookieDid: string | undefined): Promise<ViewerSession | null> {
  if (FAKE_ENABLED) {
    const { fakeSpaceView, fakeViewerDid } = await import('./fake-space');
    return { did: cookieDid ?? fakeViewerDid, view: fakeSpaceView };
  }
  if (!cookieDid) return null;
  return { did: cookieDid, view: await getSpaceView() };
}
