import { describe, expect, it } from 'vitest';
import {
  buildStoriesView,
  parseStoriesPostForm,
  parseStoryTargetParam,
  selectStories,
  storyKey,
  storiesTargetFromRequest,
  type StoriesCommentsEntry,
} from './stories-view';
import type {
  StoryCommentItem,
  StoryFeedResult,
  StoryItem,
} from '../space-view';
import { ERROR_COPY } from '../user-errors';
import { MAX_MEDIA_BLOB_BYTES } from '../media-limits';

const NOW = '2026-12-21T18:00:00.000Z';
const OWN = 'did:plc:ownuser';
const MAYA = 'did:plc:mayamayamayamayamayamaya';
const THEO = 'did:plc:theotheotheotheotheotheo';
const BLOB = {
  cid: 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku',
  mimeType: 'image/png',
  size: 11054,
};

function story(
  repo: string,
  rkey: string,
  createdMinutes: number,
  expiresMinutes: number,
  extra: Partial<StoryItem> = {},
): StoryItem {
  const base = Date.parse(NOW);
  return {
    repo,
    rkey,
    text: `story ${rkey}`,
    image: { ...BLOB },
    createdAt: new Date(base + createdMinutes * 60_000).toISOString(),
    expiresAt: new Date(base + expiresMinutes * 60_000).toISOString(),
    cid: BLOB.cid,
    uri: `at:space/${repo}/space.chatmo.community/self/${repo}/space.chatmo.story/${rkey}`,
    ...extra,
  };
}

function feed(overrides: Partial<StoryFeedResult> = {}): StoryFeedResult {
  return { own: [], mutuals: [], errors: [], ...overrides };
}

const mayaActive = story(MAYA, 'maya-dusk', -55, 180, {
  author: { displayName: 'maya', handle: 'maya.bsky.social' },
});
const theoActive = story(THEO, 'theo-sea', -80, 300, {
  author: { displayName: 'theo', handle: 'theo.bsky.social' },
});
const theoExpired = story(THEO, 'theo-old', -500, -1);
const ownActive = story(OWN, 'you-evening', -70, 240, {
  author: { displayName: 'you', handle: 'you.bsky.social' },
});
const comment: StoryCommentItem = {
  repo: THEO,
  rkey: 'comment-1',
  storyUri: mayaActive.uri ?? '',
  text: 'so good',
  createdAt: '2026-12-21T17:50:00.000Z',
  expiresAt: '2026-12-22T17:50:00.000Z',
  cid: BLOB.cid,
  author: { displayName: 'theo' },
};

function baseInput() {
  return {
    viewerDid: OWN,
    now: NOW,
    feed: feed({ own: [ownActive], mutuals: [mayaActive, theoActive, theoExpired] }),
    feedError: null,
    commentError: null,
    hasMutuals: true,
    requestedStory: null,
    composeRequested: false,
    comments: undefined,
  };
}

describe('stories delete form', () => {
  it('parses owner-only delete intent without requiring an enhanced submission id', async () => {
    const form = new FormData();
    form.set('intent', 'delete');
    form.set('rkey', '3kdeleteown2');
    await expect(parseStoriesPostForm(form)).resolves.toEqual({
      ok: true,
      intent: 'delete',
      rkey: '3kdeleteown2',
    });
    await expect(parseStoriesPostForm(form, { enhanced: true })).resolves.toEqual({
      ok: true,
      intent: 'delete',
      rkey: '3kdeleteown2',
    });
    form.set('rkey', '   ');
    await expect(parseStoriesPostForm(form)).resolves.toEqual({
      ok: false,
      intent: 'delete',
      error: 'invalid story rkey',
    });
  });
});

describe('stories request target helpers', () => {
  it('suppresses ?story= while the composer popup is open', () => {
    expect(storiesTargetFromRequest('did:plc:a/b', false)).toBe('did:plc:a/b');
    expect(storiesTargetFromRequest('did:plc:a/b', true)).toBeNull();
    expect(storiesTargetFromRequest(null, false)).toBeNull();
    expect(storiesTargetFromRequest(undefined, false)).toBeNull();
  });

  it('parses only well-formed repo/rkey clean redirect targets', () => {
    expect(parseStoryTargetParam('did:plc:abc/3n4tvsdxz2222')).toEqual({
      repo: 'did:plc:abc',
      rkey: '3n4tvsdxz2222',
    });
    expect(parseStoryTargetParam('did:plc:abc')).toBeNull();
    expect(parseStoryTargetParam('did:plc:abc/')).toBeNull();
    expect(parseStoryTargetParam('/rkey')).toBeNull();
    expect(parseStoryTargetParam('did:plc:a/b/c')).toBeNull();
    expect(parseStoryTargetParam('')).toBeNull();
    expect(parseStoryTargetParam(null)).toBeNull();
  });
});

describe('stories view model union', () => {
  it('selects rail cards (own first, active mutuals newest first) and the expanded target', () => {
    const selection = selectStories(
      feed({ own: [ownActive], mutuals: [mayaActive, theoActive, theoExpired] }),
      NOW,
      { viewerDid: OWN, storyTarget: storyKey(theoActive) },
    );
    expect(selection.cards.map((card) => card.story.rkey)).toEqual([
      'you-evening',
      'maya-dusk',
      'theo-sea',
    ]);
    expect(selection.activeMutualCount).toBe(2);
    // D46 carousel order: viewer's latest pinned first, then oldest -> newest.
    expect(selection.slides.map((slide) => storyKey(slide.story))).toEqual([
      storyKey(ownActive),
      storyKey(theoActive),
      storyKey(mayaActive),
    ]);
    expect(selection.selectedIndex).toBe(1);
    expect(selection.selected?.story.rkey).toBe('theo-sea');
    expect(selectStories(feed({ mutuals: [mayaActive] }), NOW).selectedIndex).toBe(-1);
  });

  it('returns the feed variant carrying the rail cards and active mutual count', () => {
    const view = buildStoriesView(baseInput());
    expect(view.kind).toBe('feed');
    if (view.kind !== 'feed') throw new Error('expected feed');
    expect(view.cards.map((card) => card.story.rkey)).toEqual([
      'you-evening',
      'maya-dusk',
      'theo-sea',
    ]);
    expect(view.slides.map((slide) => slide.story.rkey)).toEqual([
      'you-evening',
      'theo-sea',
      'maya-dusk',
    ]);
    expect(view.slides.every((slide) => slide.commentsLoaded === false)).toBe(true);
    expect(view.slides.every((slide) => slide.comments.length === 0)).toBe(true);
    expect(view.activeMutualCount).toBe(2);
    expect(view.alerts).toEqual([]);
  });

  it('adds the partial feed alert and the comment error alert in order', () => {
    const partial = buildStoriesView({
      ...baseInput(),
      feed: feed({ mutuals: [mayaActive], errors: [{ repo: THEO, message: 'failed' }] }),
    });
    expect(partial.kind).toBe('feed');
    expect(partial.alerts).toEqual(['Some stories could not be loaded.']);

    const both = buildStoriesView({
      ...baseInput(),
      commentError: ERROR_COPY.commentFailed,
      feed: feed({ mutuals: [mayaActive], errors: [{ message: 'failed' }] }),
    });
    expect(both.alerts).toEqual([
      ERROR_COPY.commentFailed,
      'Some stories could not be loaded.',
    ]);
  });

  it('returns empty vs no-mutuals without carrying unrelated state', () => {
    const empty = buildStoriesView({
      ...baseInput(),
      feed: feed({ own: [], mutuals: [theoExpired] }),
      hasMutuals: true,
    });
    expect(empty.kind).toBe('empty');
    expect(empty.activeMutualCount).toBe(0);
    expect(empty.alerts).toEqual([]);

    const unknown = buildStoriesView({ ...baseInput(), feed: feed(), hasMutuals: null });
    expect(unknown.kind).toBe('empty');

    const noMutuals = buildStoriesView({
      ...baseInput(),
      feed: feed(),
      hasMutuals: false,
    });
    expect(noMutuals.kind).toBe('no-mutuals');
    expect(noMutuals.activeMutualCount).toBe(0);
  });

  it('returns the expanded variant with every slide comments/errors and selected index', () => {
    const entries = new Map<string, StoriesCommentsEntry>([
      [
        storyKey(mayaActive),
        { comments: [comment], errors: [{ message: 'partial' }] },
      ],
    ]);
    const view = buildStoriesView({
      ...baseInput(),
      requestedStory: storyKey(mayaActive),
      comments: entries,
    });
    expect(view.kind).toBe('expanded');
    if (view.kind !== 'expanded') throw new Error('expected expanded');
    expect(view.selectedIndex).toBe(2);
    expect(view.activeMutualCount).toBe(2);
    expect(view.slides.map((slide) => slide.story.rkey)).toEqual([
      'you-evening',
      'theo-sea',
      'maya-dusk',
    ]);
    expect(view.slides.map((slide) => slide.own)).toEqual([true, false, false]);
    expect(view.slides.map((slide) => slide.commentsLoaded)).toEqual([false, false, true]);
    expect(view.slides[2]?.comments).toEqual([comment]);
    expect(view.slides[2]?.commentErrors).toEqual([{ message: 'partial' }]);
    expect(view.slides[0]?.comments).toEqual([]);
    expect(view.slides[0]?.commentErrors).toEqual([]);
  });

  it('returns expired for an unknown/expired ?story= target (keeps the mutual count)', () => {
    const missing = buildStoriesView({
      ...baseInput(),
      requestedStory: `${THEO}/theo-old`,
    });
    expect(missing.kind).toBe('expired');
    expect(missing.activeMutualCount).toBe(2);
    expect(missing.alerts).toEqual([]);

    const malformed = buildStoriesView({
      ...baseInput(),
      requestedStory: 'not-a-target',
    });
    expect(malformed.kind).toBe('expired');
  });

  it('lets ?compose=1 suppress the expanded/expired target', () => {
    const composeWithStory = buildStoriesView({
      ...baseInput(),
      requestedStory: storyKey(mayaActive),
      composeRequested: true,
    });
    expect(composeWithStory.kind).toBe('feed');

    const composeWithEmpty = buildStoriesView({
      ...baseInput(),
      feed: feed(),
      requestedStory: `${THEO}/missing`,
      composeRequested: true,
    });
    expect(composeWithEmpty.kind).toBe('empty');
  });

  it('returns the error variant for a failed feed and never leaks partial feed errors with it', () => {
    const view = buildStoriesView({
      ...baseInput(),
      feed: null,
      feedError: ERROR_COPY.storiesLoadFailed,
      commentError: ERROR_COPY.commentFailed,
    });
    expect(view.kind).toBe('error');
    expect(view.activeMutualCount).toBe(0);
    expect(view.alerts).toEqual([ERROR_COPY.commentFailed, ERROR_COPY.storiesLoadFailed]);
    expect(JSON.stringify(view)).not.toContain('cards');

    const fallback = buildStoriesView({ ...baseInput(), feed: null, feedError: null });
    expect(fallback.kind).toBe('error');
    expect(fallback.alerts).toEqual([ERROR_COPY.storiesLoadFailed]);
  });
});

function pngBytes(): Uint8Array<ArrayBuffer> {
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
}

describe('stories POST form parse boundary', () => {
  it('parses a comment submission with the validated submission id', async () => {
    const form = new FormData();
    form.set('intent', 'comment');
    form.set('submissionId', '3jzfcijpj2z2a');
    form.set('storyUri', 'at://did:plc:abc/space.chatmo.story/3n4tvsdxz2222');
    form.set('storyCid', BLOB.cid);
    form.set('text', 'nice');
    const parsed = await parseStoriesPostForm(form);
    expect(parsed).toEqual({
      ok: true,
      intent: 'comment',
      submissionId: '3jzfcijpj2z2a',
      storyUri: 'at://did:plc:abc/space.chatmo.story/3n4tvsdxz2222',
      storyCid: BLOB.cid,
      text: 'nice',
    });
  });

  it('requires submission ids for enhanced comments but preserves legacy comments', async () => {
    const form = new FormData();
    form.set('intent', 'comment');
    form.set('storyUri', 'at://did:plc:abc/space.chatmo.story/3n4tvsdxz2222');
    form.set('storyCid', BLOB.cid);
    form.set('text', 'nice');

    expect(await parseStoriesPostForm(form)).toEqual({
      ok: true,
      intent: 'comment',
      storyUri: 'at://did:plc:abc/space.chatmo.story/3n4tvsdxz2222',
      storyCid: BLOB.cid,
      text: 'nice',
    });
    expect(await parseStoriesPostForm(form, { enhanced: true })).toEqual({
      ok: false,
      intent: 'comment',
      error: ERROR_COPY.commentFailed,
    });

    form.set('submissionId', 'bad-id');
    expect(await parseStoriesPostForm(form)).toMatchObject({
      ok: true,
      intent: 'comment',
    });
    expect(await parseStoriesPostForm(form, { enhanced: true })).toEqual({
      ok: false,
      intent: 'comment',
      error: ERROR_COPY.commentFailed,
    });
  });

  it('rejects incomplete comment fields and keeps a valid submission id', async () => {
    const form = new FormData();
    form.set('intent', 'comment');
    form.set('submissionId', '3jzfcijpj2z2a');
    form.set('storyUri', '');
    form.set('storyCid', BLOB.cid);
    const parsed = await parseStoriesPostForm(form);
    expect(parsed).toEqual({
      ok: false,
      intent: 'comment',
      submissionId: '3jzfcijpj2z2a',
      error: ERROR_COPY.commentFailed,
    });
  });

  it('picks the first non-empty image input and sniffs JPEG/PNG/WebP bytes', async () => {
    const form = new FormData();
    form.set('intent', 'story');
    form.set('submissionId', '3jzfcijpj2z2a');
    form.set('text', 'golden hour walk');
    form.append('image', new File([], 'empty.png', { type: 'image/png' }));
    form.append('image', new File([pngBytes()], 'story.png', { type: 'image/png' }));
    const parsed = await parseStoriesPostForm(form);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.intent !== 'story') throw new Error('expected story');
    expect(parsed.mime).toBe('image/png');
    expect(parsed.caption).toBe('golden hour walk');
    expect(parsed.submissionId).toBe('3jzfcijpj2z2a');
    expect(Array.from(parsed.imageBytes)).toEqual(Array.from(pngBytes()));
  });

  it('omits invalid submission ids and defaults unknown intent to story', async () => {
    const form = new FormData();
    form.set('submissionId', 'bad-id');
    form.set('image', new File([pngBytes()], 'story.png', { type: 'image/png' }));
    const parsed = await parseStoriesPostForm(form);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.intent !== 'story') throw new Error('expected story');
    expect(parsed.submissionId).toBeUndefined();
    expect(parsed.caption).toBe('');
  });

  it('returns fixed error copy for a missing, too-large or unsupported image', async () => {
    const missing = new FormData();
    const noFile = await parseStoriesPostForm(missing);
    expect(noFile).toMatchObject({ ok: false, intent: 'story', error: ERROR_COPY.storyImageRequired });

    const tooLarge = new FormData();
    tooLarge.set(
      'image',
      new File([new Uint8Array(MAX_MEDIA_BLOB_BYTES + 1)], 'big.png', { type: 'image/png' }),
    );
    const large = await parseStoriesPostForm(tooLarge);
    expect(large).toMatchObject({ ok: false, intent: 'story', error: ERROR_COPY.storyImageTooLarge });

    const unsupported = new FormData();
    unsupported.set(
      'image',
      new File([new TextEncoder().encode('<svg></svg>')], 'vector.png', { type: 'image/png' }),
    );
    const bad = await parseStoriesPostForm(unsupported);
    expect(bad).toMatchObject({
      ok: false,
      intent: 'story',
      error: ERROR_COPY.storyImageUnsupported,
    });
  });
});
