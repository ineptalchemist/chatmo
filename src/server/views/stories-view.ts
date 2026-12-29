// Pure /stories page view model and composer POST boundary validation (D37).
// No Date.now() and no OAuth/PDS imports: callers pass an explicit `now` and the
// already-loaded feed/comments/friends state, so unit tests and the page agree
// on the same state and the presentation switch is a compile-checked union.
import type {
  ListError,
  StoryCommentItem,
  StoryFeedResult,
  StoryItem,
} from '../space-view';
import {
  groupStoryCards,
  type StoryCardItem,
  type StorySlideRef,
  type TimeInput,
} from '../story-cards';
import { orderCarouselStories } from '../story-carousel-order';
import { ERROR_COPY } from '../user-errors';
import { MAX_MEDIA_BLOB_BYTES } from '../media-limits';
import { detectImageMimeType } from '../image-type';
import { isStorySubmissionId } from '../story-submission';

export interface StoriesCommentsEntry {
  comments: StoryCommentItem[];
  errors: ListError[];
}

export type StoriesCommentsMap = ReadonlyMap<string, StoriesCommentsEntry>;

export interface StoriesExpandedSlide {
  story: StoryItem;
  own: boolean;
  comments: StoryCommentItem[];
  commentErrors: ListError[];
  commentsLoaded: boolean;
}

export type StoriesCarouselSlide = StoriesExpandedSlide;

export interface StoriesViewBase {
  // Mutuals with at least one active story (never own); drives the top-bar
  // "N from your circle" line.
  activeMutualCount: number;
  // Fixed user-facing alert copy, in render order (comment error first, then a
  // feed failure or per-repo feed errors).
  alerts: string[];
}

export type StoriesView =
  | (StoriesViewBase & {
      kind: 'feed';
      cards: StoryCardItem[];
      slides: StoriesCarouselSlide[];
    })
  | (StoriesViewBase & {
      kind: 'expanded';
      slides: StoriesCarouselSlide[];
      selectedIndex: number;
    })
  | (StoriesViewBase & { kind: 'empty' })
  | (StoriesViewBase & { kind: 'no-mutuals' })
  | (StoriesViewBase & { kind: 'expired' })
  | (StoriesViewBase & { kind: 'error' });

export interface StoriesSelection {
  cards: StoryCardItem[];
  activeMutualCount: number;
  slides: StorySlideRef[];
  selectedIndex: number;
  selected: StorySlideRef | undefined;
}

export function storyKey(story: Pick<StoryItem, 'repo' | 'rkey'>): string {
  return `${story.repo}/${story.rkey}`;
}

// The `?story=` target is ignored while the D35 composer popup is open.
export function storiesTargetFromRequest(
  requestedStory: string | null | undefined,
  composeRequested: boolean,
): string | null {
  if (composeRequested) return null;
  return requestedStory ?? null;
}

// A clean GET `/stories?story=<repo>/<rkey>` redirects once to the canonical
// centered carousel URL. The redirect happens before the pending feed resolves
// (so the shell can stream); malformed values are not rewritten and simply land
// on the expired state.
export function parseStoryTargetParam(
  storyTarget: string | null | undefined,
): { repo: string; rkey: string } | null {
  if (typeof storyTarget !== 'string') return null;
  const slash = storyTarget.indexOf('/');
  if (slash <= 0 || slash !== storyTarget.lastIndexOf('/')) return null;
  const repo = storyTarget.slice(0, slash);
  const rkey = storyTarget.slice(slash + 1);
  if (!repo || !rkey) return null;
  return { repo, rkey };
}

export const STORIES_PARTIAL_ERROR = 'Some stories could not be loaded.';

// Group active stories into rail cards and expanded slides, selecting the
// `?story=` target when it is one of the active stories.
export function selectStories(
  feed: StoryFeedResult,
  now: TimeInput,
  options: { viewerDid?: string; storyTarget?: string | null } = {},
): StoriesSelection {
  const grouped = groupStoryCards(
    { own: feed.own, mutuals: feed.mutuals },
    now,
    options.viewerDid ? { viewerDid: options.viewerDid } : {},
  );
  // Live /stories mounts the D46 single-component StoryCarousel: one slide
  // per active story record (viewer's latest pinned first, everything else
  // oldest -> newest). The legacy grouped cards stay available for the
  // deterministic /dev/stories reference and the pure view model tests.
  const ordered = orderCarouselStories(
    { own: feed.own, mutuals: feed.mutuals },
    now,
    options.viewerDid ? { viewerDid: options.viewerDid } : {},
  );
  const slides = ordered.slides;
  const target = options.storyTarget ?? null;
  const selectedIndex =
    target === null
      ? -1
      : slides.findIndex((item) => storyKey(item.story) === target);
  return {
    cards: grouped.cards,
    activeMutualCount: ordered.activeMutualCount,
    slides,
    selectedIndex,
    selected: selectedIndex >= 0 ? slides[selectedIndex] : undefined,
  };
}

export interface BuildStoriesViewInput {
  viewerDid: string;
  now: TimeInput;
  feed: StoryFeedResult | null;
  feedError?: string | null;
  commentError?: string | null;
  hasMutuals?: boolean | null;
  requestedStory?: string | null;
  composeRequested?: boolean;
  comments?: StoriesCommentsMap;
}

export function buildStoriesView(input: BuildStoriesViewInput): StoriesView {
  const storyTarget = storiesTargetFromRequest(
    input.requestedStory,
    Boolean(input.composeRequested),
  );
  const alerts: string[] = [];
  if (input.commentError) alerts.push(input.commentError);
  if (input.feedError) {
    alerts.push(input.feedError);
  } else if (input.feed && input.feed.errors.length > 0) {
    alerts.push(STORIES_PARTIAL_ERROR);
  }
  if (!input.feed || input.feedError) {
    if (!input.feedError) alerts.push(ERROR_COPY.storiesLoadFailed);
    return { kind: 'error', activeMutualCount: 0, alerts };
  }

  const selection = selectStories(input.feed, input.now, {
    viewerDid: input.viewerDid,
    storyTarget,
  });

  if (storyTarget !== null) {
    if (selection.selected) {
      const slides: StoriesExpandedSlide[] = selection.slides.map((item) => {
        const entry = input.comments?.get(storyKey(item.story));
        return {
          story: item.story,
          own: item.own,
          comments: entry?.comments ?? [],
          commentErrors: entry?.errors ?? [],
          commentsLoaded: entry !== undefined,
        };
      });
      return {
        kind: 'expanded',
        activeMutualCount: selection.activeMutualCount,
        alerts,
        slides,
        selectedIndex: selection.selectedIndex,
      };
    }
    return {
      kind: 'expired',
      activeMutualCount: selection.activeMutualCount,
      alerts,
    };
  }

  if (selection.slides.length > 0) {
    return {
      kind: 'feed',
      activeMutualCount: selection.activeMutualCount,
      alerts,
      cards: selection.cards,
      slides: selection.slides.map((item) => ({
        story: item.story,
        own: item.own,
        comments: [],
        commentErrors: [],
        commentsLoaded: false,
      })),
    };
  }

  if (input.hasMutuals === false) {
    return { kind: 'no-mutuals', activeMutualCount: 0, alerts };
  }

  return { kind: 'empty', activeMutualCount: 0, alerts };
}

export const STORIES_FORM_INTENTS = ['comment', 'delete', 'story'] as const;
export type StoriesFormIntent = (typeof STORIES_FORM_INTENTS)[number];

export type StoriesPostFormResult =
  | {
      ok: true;
      intent: 'comment';
      submissionId?: string;
      storyUri: string;
      storyCid: string;
      text: string;
    }
  | {
      ok: true;
      intent: 'delete';
      rkey: string;
    }
  | {
      ok: true;
      intent: 'story';
      submissionId?: string;
      imageBytes: Uint8Array;
      mime: string;
      caption: string;
    }
  | {
      ok: false;
      intent: StoriesFormIntent;
      submissionId?: string;
      error: string;
    };

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

// Validate the composer/comment POST form once at the request boundary. The
// story branch accepts the first non-empty `image` File across the dock's
// native camera/library inputs and the popup selector, enforces the 10 MiB
// limit, sniffs JPEG/PNG/WebP from bytes and reports fixed copy on failure.
export async function parseStoriesPostForm(
  form: FormData,
  options: { enhanced?: boolean } = {},
): Promise<StoriesPostFormResult> {
  const rawSubmissionId = form.get('submissionId');
  const submissionId = isStorySubmissionId(rawSubmissionId)
    ? rawSubmissionId
    : undefined;
  const rawIntent = field(form, 'intent');
  const intent: StoriesFormIntent = rawIntent === 'comment' || rawIntent === 'delete'
    ? rawIntent
    : 'story';

  if (intent === 'delete') {
    const rkey = field(form, 'rkey');
    if (rkey === '.' || rkey === '..' || !/^[A-Za-z0-9._:~-]{1,512}$/.test(rkey)) {
      return { ok: false, intent, error: 'invalid story rkey' };
    }
    return { ok: true, intent, rkey };
  }

  if (options.enhanced && !submissionId) {
    return {
      ok: false,
      intent,
      error: intent === 'comment' ? ERROR_COPY.commentFailed : ERROR_COPY.storyImageRequired,
    };
  }

  if (intent === 'comment') {
    const storyUri = field(form, 'storyUri');
    const storyCid = field(form, 'storyCid');
    const text = field(form, 'text');
    if (!storyUri || !storyCid) {
      return {
        ok: false,
        intent: 'comment',
        submissionId,
        error: ERROR_COPY.commentFailed,
      };
    }
    return { ok: true, intent: 'comment', submissionId, storyUri, storyCid, text };
  }

  const file = form
    .getAll('image')
    .find((value): value is File => value instanceof File && value.size > 0);
  if (!file) {
    return {
      ok: false,
      intent: 'story',
      submissionId,
      error: ERROR_COPY.storyImageRequired,
    };
  }
  if (file.size > MAX_MEDIA_BLOB_BYTES) {
    return {
      ok: false,
      intent: 'story',
      submissionId,
      error: ERROR_COPY.storyImageTooLarge,
    };
  }
  const imageBytes = new Uint8Array(await file.arrayBuffer());
  const mime = detectImageMimeType(imageBytes);
  if (!mime) {
    return {
      ok: false,
      intent: 'story',
      submissionId,
      error: ERROR_COPY.storyImageUnsupported,
    };
  }
  return {
    ok: true,
    intent: 'story',
    submissionId,
    imageBytes,
    mime,
    caption: field(form, 'text'),
  };
}
