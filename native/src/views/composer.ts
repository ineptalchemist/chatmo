// Pure story composer view model (D38 slice E, D35/D32 native form): closed,
// picking (camera/gallery), photo selected with shared type/size validation
// (shared/image-type + shared/media-limits), caption draft validated against
// the shared story payload limits, submit lock, success and classified errors
// (unsupported type, too large, permission denied, capture failed, offline,
// upload failed with retry). One D32 submission id is minted per composer
// open/render and reused across retries so replays are idempotent; every time
// value is passed explicitly as `now`. No DOM, no network, no raw error text.
// Tests: native/test/views-composer.test.ts.
import {
  ACCEPTED_MEDIA_MIME_TYPES,
  detectImageMimeType,
  type AcceptedImageMimeType,
} from '../../../shared/image-type';
import { MAX_MEDIA_BLOB_BYTES } from '../../../shared/media-limits';
import {
  countGraphemes,
  PAYLOAD_LIMITS,
  utf8ByteLength,
} from '../../../shared/payload';
import { newStorySubmissionId } from '../../../shared/story-submission';
import type { StoryWriteResult } from '../data/stories';
import { toMs, type TimeInput } from './time';

export type ComposerPickSource = 'camera' | 'gallery';

export const STORY_CAPTION_MAX_GRAPHEMES = PAYLOAD_LIMITS.story.text.maxGraphemes;
export const STORY_CAPTION_MAX_BYTES = PAYLOAD_LIMITS.story.text.maxBytes;

export const COMPOSER_COPY = {
  heading: 'Share a story',
  titleId: 'story-composer-title',
  pickCamera: 'take a photo',
  pickGallery: 'choose from gallery',
  cameraLabel: 'Take a photo with the camera',
  galleryLabel: 'Choose a photo from the gallery',
  previewAlt: 'Story photo preview',
  previewEmpty: 'no photo yet',
  captionLabel: 'caption',
  captionPlaceholder: 'add a caption…',
  captionTooLong: `caption is too long (${STORY_CAPTION_MAX_GRAPHEMES} characters max).`,
  postLabel: 'Post story',
  retryLabel: 'try again',
  cancelLabel: 'Cancel',
  pickingCamera: 'opening the camera…',
  pickingGallery: 'opening your photos…',
  submitting: 'posting your story…',
  success: 'posted!',
  note: 'your story stays up for 24 hours for your circle.',
} as const;

export type ComposerErrorKind =
  | 'unsupported_type'
  | 'too_large'
  | 'permission_denied'
  | 'capture_failed'
  | 'offline'
  | 'upload_failed';

export const COMPOSER_ERROR_COPY: Record<ComposerErrorKind, string> = {
  unsupported_type: "that photo isn't supported. choose a JPEG, PNG or WebP image.",
  too_large: 'that photo is over 10 MB. choose a smaller image.',
  permission_denied: 'camera or photo access was denied. allow it in settings and try again.',
  capture_failed: "couldn't get that photo. try again.",
  offline: "you're offline. check your connection and try again.",
  upload_failed: "your story couldn't be posted. try again.",
};

const RETRYABLE_ERRORS: ReadonlySet<ComposerErrorKind> = new Set(['offline', 'upload_failed']);

export interface ComposerPhoto {
  bytes: Uint8Array;
  mime: AcceptedImageMimeType;
  size: number;
  fileName?: string;
}

export interface PickedPhotoInput {
  bytes: unknown;
  mime?: unknown;
  fileName?: unknown;
}

export interface ComposerErrorInfo {
  kind: ComposerErrorKind;
  message: string;
  retryable: boolean;
}

interface ComposerDraft {
  submissionId: string;
  photo: ComposerPhoto | null;
  caption: string;
  captionGraphemes: number;
  captionBytes: number;
  captionError: string | null;
  canPost: boolean;
  openedAt: number;
}

export interface ClosedComposerState {
  status: 'closed';
}

export interface EditingComposerState extends ComposerDraft {
  status: 'editing';
  source: null;
}

export interface PickingComposerState extends ComposerDraft {
  status: 'picking';
  source: ComposerPickSource;
}

export interface SubmittingComposerState extends ComposerDraft {
  status: 'submitting';
  source: null;
  startedAt: number;
}

export interface ErrorComposerState extends ComposerDraft {
  status: 'error';
  source: null;
  error: ComposerErrorInfo;
}

export interface SuccessComposerState extends ComposerDraft {
  status: 'success';
  source: null;
  result: StoryWriteResult;
  completedAt: number;
}

export type ComposerState =
  | ClosedComposerState
  | EditingComposerState
  | PickingComposerState
  | SubmittingComposerState
  | ErrorComposerState
  | SuccessComposerState;

export type OpenComposerState = Exclude<ComposerState, ClosedComposerState>;

const acceptedMimes = new Set<string>(ACCEPTED_MEDIA_MIME_TYPES);

function captionMeta(caption: string): {
  captionGraphemes: number;
  captionBytes: number;
  captionError: string | null;
} {
  const captionGraphemes = countGraphemes(caption);
  const captionBytes = utf8ByteLength(caption);
  const over =
    captionGraphemes > STORY_CAPTION_MAX_GRAPHEMES || captionBytes > STORY_CAPTION_MAX_BYTES;
  return {
    captionGraphemes,
    captionBytes,
    captionError: over ? COMPOSER_COPY.captionTooLong : null,
  };
}

function errorInfo(kind: ComposerErrorKind): ComposerErrorInfo {
  return {
    kind,
    message: COMPOSER_ERROR_COPY[kind],
    retryable: RETRYABLE_ERRORS.has(kind),
  };
}

function photoReady(photo: ComposerPhoto | null): photo is ComposerPhoto {
  return photo !== null && photo.bytes.byteLength > 0;
}

function canPostNow(photo: ComposerPhoto | null, captionError: string | null): boolean {
  return photoReady(photo) && captionError === null;
}

function draftFrom(
  state: OpenComposerState,
  overrides: Partial<ComposerDraft> = {},
): ComposerDraft {
  const caption = overrides.caption ?? state.caption;
  const meta = captionMeta(caption);
  const photo = overrides.photo !== undefined ? overrides.photo : state.photo;
  return {
    submissionId: state.submissionId,
    photo,
    caption,
    captionGraphemes: overrides.captionGraphemes ?? meta.captionGraphemes,
    captionBytes: overrides.captionBytes ?? meta.captionBytes,
    captionError: overrides.captionError !== undefined ? overrides.captionError : meta.captionError,
    canPost: canPostNow(photo, overrides.captionError !== undefined ? overrides.captionError : meta.captionError),
    openedAt: state.openedAt,
    ...overrides,
  };
}

function editingState(state: OpenComposerState, overrides: Partial<ComposerDraft> = {}): EditingComposerState {
  return { ...draftFrom(state, overrides), status: 'editing', source: null };
}

function errorState(
  state: OpenComposerState,
  kind: ComposerErrorKind,
  overrides: Partial<ComposerDraft> = {},
): ErrorComposerState {
  const draft = draftFrom(state, overrides);
  return {
    ...draft,
    canPost: canPostNow(draft.photo, draft.captionError),
    status: 'error',
    source: null,
    error: errorInfo(kind),
  };
}

export function closedComposerState(): ClosedComposerState {
  return { status: 'closed' };
}

export function isComposerOpen(state: ComposerState): state is OpenComposerState {
  return state.status !== 'closed';
}

export function isComposerBusy(state: ComposerState): boolean {
  return state.status === 'picking' || state.status === 'submitting';
}

/** Open the composer for one render: mint the D32 submission id from `now`. */
export function openComposer(now: TimeInput): EditingComposerState {
  const nowMs = toMs(now);
  const caption = '';
  const meta = captionMeta(caption);
  return {
    status: 'editing',
    source: null,
    submissionId: newStorySubmissionId(nowMs),
    photo: null,
    caption,
    captionGraphemes: meta.captionGraphemes,
    captionBytes: meta.captionBytes,
    captionError: meta.captionError,
    canPost: false,
    openedAt: nowMs,
  };
}

/** Validate picked bytes against the shared image-type and media-limit rules. */
export function validatePickedPhoto(
  picked: PickedPhotoInput,
): { ok: true; photo: ComposerPhoto } | { ok: false; kind: 'unsupported_type' | 'too_large' } {
  if (!picked || !(picked.bytes instanceof Uint8Array) || picked.bytes.byteLength === 0) {
    return { ok: false, kind: 'unsupported_type' };
  }
  if (picked.bytes.byteLength > MAX_MEDIA_BLOB_BYTES) {
    return { ok: false, kind: 'too_large' };
  }
  const detected = detectImageMimeType(picked.bytes);
  if (!detected) return { ok: false, kind: 'unsupported_type' };
  const declared = typeof picked.mime === 'string' ? picked.mime : '';
  if (declared.length > 0) {
    if (!acceptedMimes.has(declared) || declared !== detected) {
      return { ok: false, kind: 'unsupported_type' };
    }
  }
  const fileName =
    typeof picked.fileName === 'string' && picked.fileName.length > 0
      ? picked.fileName
      : undefined;
  return {
    ok: true,
    photo: {
      bytes: picked.bytes,
      mime: detected as AcceptedImageMimeType,
      size: picked.bytes.byteLength,
      ...(fileName !== undefined ? { fileName } : {}),
    },
  };
}

/** Start a camera or gallery pick from an editable/error composer state. */
export function startPick(state: ComposerState, source: ComposerPickSource): ComposerState {
  if (source !== 'camera' && source !== 'gallery') return state;
  if (state.status !== 'editing' && state.status !== 'error') return state;
  const draft = draftFrom(state);
  return {
    ...draft,
    canPost: canPostNow(draft.photo, draft.captionError),
    status: 'picking',
    source,
  };
}

/** Apply a successful pick: validate bytes/type/size before accepting. */
export function pickSucceeded(state: ComposerState, picked: PickedPhotoInput): ComposerState {
  if (state.status !== 'picking') return state;
  const validated = validatePickedPhoto(picked);
  if (!validated.ok) return errorState(state, validated.kind);
  return editingState(state, { photo: validated.photo });
}

function pickErrorKind(error: unknown): 'cancelled' | 'permission_denied' | 'capture_failed' {
  if (error && typeof error === 'object') {
    const code = (error as { code?: unknown }).code;
    if (code === 'cancelled' || code === 'permission_denied' || code === 'capture_failed') {
      return code;
    }
    const message =
      typeof (error as { message?: unknown }).message === 'string'
        ? (error as { message: string }).message.toLowerCase()
        : '';
    if (message.includes('cancel')) return 'cancelled';
    if (message.includes('permission') || message.includes('denied')) return 'permission_denied';
  }
  return 'capture_failed';
}

/**
 * Apply a pick failure. Cancelling a first pick (no photo, empty caption)
 * closes the composer; cancelling a re-pick returns to editing with the
 * previous photo intact. Raw error text is never kept.
 */
export function pickFailed(state: ComposerState, error: unknown): ComposerState {
  if (state.status !== 'picking') return state;
  const kind = pickErrorKind(error);
  if (kind === 'cancelled') {
    if (state.photo === null && state.caption === '') return closedComposerState();
    return editingState(state);
  }
  return errorState(state, kind);
}

/** Update the caption draft (editing or error states; clears a prior error). */
export function captionDraftChanged(state: ComposerState, value: string): ComposerState {
  if (state.status !== 'editing' && state.status !== 'error') return state;
  const caption = typeof value === 'string' ? value : '';
  return editingState(state, { caption });
}

/**
 * Begin (or retry) the submit. Locks while submitting, returns an offline
 * error without calling out when offline, and reuses the composer's D32
 * submission id across every attempt.
 */
export function beginSubmit(
  state: ComposerState,
  options: { now: TimeInput; online?: boolean },
): ComposerState {
  if (state.status !== 'editing' && state.status !== 'error') return state;
  if (!state.canPost || !state.photo) return state;
  if (options.online === false) {
    return errorState(state, 'offline');
  }
  const draft = draftFrom(state);
  return {
    ...draft,
    canPost: false,
    status: 'submitting',
    source: null,
    startedAt: toMs(options.now),
  };
}

/** A failed submit keeps the draft and submission id for an idempotent retry. */
export function submitFailed(
  state: ComposerState,
  _error: unknown,
  options: { online?: boolean } = {},
): ComposerState {
  if (state.status !== 'submitting') return state;
  const kind: ComposerErrorKind = options.online === false ? 'offline' : 'upload_failed';
  return errorState(state, kind);
}

/** Record the created story reference; success is explicit and final. */
export function submitSucceeded(
  state: ComposerState,
  result: StoryWriteResult,
  options: { now: TimeInput },
): ComposerState {
  if (state.status !== 'submitting') return state;
  const draft = draftFrom(state);
  return {
    ...draft,
    canPost: false,
    status: 'success',
    source: null,
    result: { uri: result.uri, cid: result.cid },
    completedAt: toMs(options.now),
  };
}

/** Close/reset the composer; ignored while a submit is locked in flight. */
export function closeComposer(state: ComposerState): ComposerState {
  if (state.status === 'closed' || state.status === 'submitting') return state;
  return closedComposerState();
}
