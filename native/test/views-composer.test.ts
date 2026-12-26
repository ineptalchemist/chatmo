import { describe, expect, it } from 'vitest';
import { MAX_MEDIA_BLOB_BYTES } from '../../shared/media-limits';
import { isStorySubmissionId } from '../../shared/story-submission';
import {
  COMPOSER_COPY,
  COMPOSER_ERROR_COPY,
  STORY_CAPTION_MAX_BYTES,
  STORY_CAPTION_MAX_GRAPHEMES,
  beginSubmit,
  captionDraftChanged,
  closedComposerState,
  closeComposer,
  isComposerBusy,
  isComposerOpen,
  openComposer,
  pickFailed,
  pickSucceeded,
  startPick,
  submitFailed,
  submitSucceeded,
  validatePickedPhoto,
  type ComposerState,
  type EditingComposerState,
  type ErrorComposerState,
  type PickingComposerState,
  type SubmittingComposerState,
  type SuccessComposerState,
} from '../src/views/composer';

const NOW = '2026-12-25T12:00:00.000Z';
const NOW_MS = Date.parse(NOW);

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 5, 6, 7, 8,
]);
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 2]);

function editing(state: ComposerState): EditingComposerState {
  if (state.status !== 'editing') throw new Error(`expected editing, got ${state.status}`);
  return state;
}

function picking(state: ComposerState): PickingComposerState {
  if (state.status !== 'picking') throw new Error(`expected picking, got ${state.status}`);
  return state;
}

function submitting(state: ComposerState): SubmittingComposerState {
  if (state.status !== 'submitting') throw new Error(`expected submitting, got ${state.status}`);
  return state;
}

function errorState(state: ComposerState): ErrorComposerState {
  if (state.status !== 'error') throw new Error(`expected error, got ${state.status}`);
  return state;
}

function successState(state: ComposerState): SuccessComposerState {
  if (state.status !== 'success') throw new Error(`expected success, got ${state.status}`);
  return state;
}

function withPhoto(
  caption = '',
  bytes: Uint8Array = PNG,
  mime = 'image/png',
): EditingComposerState {
  let state: ComposerState = startPick(openComposer(NOW), 'camera');
  state = pickSucceeded(state, { bytes, mime });
  if (caption.length > 0) state = captionDraftChanged(state, caption);
  return editing(state);
}

describe('composer view model (D35/D32)', () => {
  it('starts closed and opens into an editing render with a fresh D32 submission id', () => {
    const closed = closedComposerState();
    expect(closed).toEqual({ status: 'closed' });
    expect(isComposerOpen(closed)).toBe(false);
    expect(isComposerBusy(closed)).toBe(false);
    expect(closeComposer(closed)).toBe(closed);

    const first = openComposer(NOW);
    expect(isComposerOpen(first)).toBe(true);
    expect(isComposerBusy(first)).toBe(false);
    expect(first.status).toBe('editing');
    expect(first.submissionId).toHaveLength(13);
    expect(isStorySubmissionId(first.submissionId)).toBe(true);
    expect(first.openedAt).toBe(NOW_MS);
    expect(first.photo).toBeNull();
    expect(first.caption).toBe('');
    expect(first.captionGraphemes).toBe(0);
    expect(first.captionBytes).toBe(0);
    expect(first.captionError).toBeNull();
    expect(first.canPost).toBe(false);

    const second = openComposer(NOW);
    expect(second.submissionId).not.toBe(first.submissionId);
    expect(isStorySubmissionId(second.submissionId)).toBe(true);
  });

  it('starts a camera or gallery pick only from editable states and keeps the draft', () => {
    const opened = openComposer(NOW);
    const pickingCamera = picking(startPick(opened, 'camera'));
    expect(pickingCamera.source).toBe('camera');
    expect(pickingCamera.submissionId).toBe(opened.submissionId);
    expect(isComposerBusy(pickingCamera)).toBe(true);
    expect(pickingCamera.canPost).toBe(false);

    const pickingGallery = picking(startPick(opened, 'gallery'));
    expect(pickingGallery.source).toBe('gallery');

    expect(startPick(closedComposerState(), 'camera').status).toBe('closed');

    const photographed = withPhoto('hello');
    expect(startPick(photographed, 'gallery')).toMatchObject({
      status: 'picking',
      source: 'gallery',
      photo: photographed.photo,
      caption: 'hello',
      submissionId: photographed.submissionId,
    });

    const submittingState = beginSubmit(photographed, { now: NOW, online: true });
    expect(startPick(submittingState, 'camera')).toBe(submittingState);

    const failedOffline = beginSubmit(photographed, { now: NOW, online: false });
    const fromError = startPick(failedOffline, 'camera');
    expect(fromError.status).toBe('picking');
    expect(isComposerBusy(fromError)).toBe(true);
  });

  it('accepts JPEG, PNG and WebP bytes and sniffs the type from the bytes', () => {
    for (const [bytes, mime] of [
      [PNG, 'image/png'],
      [JPEG, 'image/jpeg'],
      [WEBP, 'image/webp'],
    ] as const) {
      const state = withPhoto('', bytes, mime);
      expect(state.photo).toEqual({ bytes, mime, size: bytes.byteLength });
      expect(state.canPost).toBe(true);
    }

    const named = pickSucceeded(startPick(openComposer(NOW), 'gallery'), {
      bytes: PNG,
      mime: 'image/png',
      fileName: 'photo.png',
    });
    expect(editing(named).photo?.fileName).toBe('photo.png');
  });

  it('rejects unsupported types, mismatched declared MIME and oversize photos using shared rules', () => {
    const base = picking(startPick(openComposer(NOW), 'camera'));

    const gif = pickSucceeded(base, { bytes: GIF, mime: 'image/gif' });
    expect(gif).toMatchObject({
      status: 'error',
      error: {
        kind: 'unsupported_type',
        message: COMPOSER_ERROR_COPY.unsupported_type,
        retryable: false,
      },
      photo: null,
      canPost: false,
    });
    expect(errorState(gif).submissionId).toBe(base.submissionId);

    const mismatch = pickSucceeded(base, { bytes: JPEG, mime: 'image/png' });
    expect(errorState(mismatch).error.kind).toBe('unsupported_type');

    const empty = pickSucceeded(base, { bytes: new Uint8Array(0), mime: 'image/png' });
    expect(errorState(empty).error.kind).toBe('unsupported_type');

    const garbage = pickSucceeded(base, { bytes: new Uint8Array([1, 2, 3, 4]), mime: 'image/png' });
    expect(errorState(garbage).error.kind).toBe('unsupported_type');

    const oversized = new Uint8Array(MAX_MEDIA_BLOB_BYTES + 1);
    oversized.set(PNG.subarray(0, 8));
    const tooLarge = pickSucceeded(base, { bytes: oversized, mime: 'image/png' });
    expect(tooLarge).toMatchObject({
      status: 'error',
      error: {
        kind: 'too_large',
        message: COMPOSER_ERROR_COPY.too_large,
        retryable: false,
      },
      photo: null,
      canPost: false,
    });

    const atLimit = new Uint8Array(MAX_MEDIA_BLOB_BYTES);
    atLimit.set(PNG);
    expect(validatePickedPhoto({ bytes: atLimit, mime: 'image/png' }).ok).toBe(true);
  });

  it('keeps the previous photo and submission id when a replacement pick is rejected', () => {
    const first = withPhoto('keep me', PNG, 'image/png');
    const next = pickSucceeded(startPick(first, 'gallery'), { bytes: GIF, mime: 'image/gif' });
    const error = errorState(next);
    expect(error.submissionId).toBe(first.submissionId);
    expect(error.photo).toBe(first.photo);
    expect(error.caption).toBe('keep me');
    expect(error.canPost).toBe(true);
    expect(pickSucceeded(next, { bytes: PNG, mime: 'image/png' })).toBe(next);
  });

  it('classifies pick failures without leaking raw messages', () => {
    const first = picking(startPick(openComposer(NOW), 'camera'));
    expect(pickFailed(first, { code: 'cancelled' })).toEqual({ status: 'closed' });

    const openedWithCaption = captionDraftChanged(openComposer(NOW), 'draft');
    const pickingWithCaption = startPick(openedWithCaption, 'gallery');
    expect(pickFailed(pickingWithCaption, new Error('User cancelled photos app'))).toMatchObject({
      status: 'editing',
      caption: 'draft',
      photo: null,
    });

    const existing = withPhoto('keep', PNG, 'image/png');
    const repick = startPick(existing, 'gallery');
    const cancelled = pickFailed(repick, { code: 'cancelled' });
    expect(editing(cancelled).photo).toBe(existing.photo);
    expect(cancelled.status).toBe('editing');

    const denied = pickFailed(
      first,
      Object.assign(new Error('raw native permission detail'), { code: 'permission_denied' }),
    );
    expect(denied).toMatchObject({
      status: 'error',
      error: {
        kind: 'permission_denied',
        message: COMPOSER_ERROR_COPY.permission_denied,
        retryable: false,
      },
    });
    expect(JSON.stringify(denied)).not.toContain('raw native');

    const failed = pickFailed(first, new Error('secret device path /data/user/0'));
    expect(errorState(failed).error.kind).toBe('capture_failed');
    expect(JSON.stringify(failed)).not.toContain('/data/user');

    expect(pickFailed(editing(existing), new Error('ignored'))).toBe(editing(existing));
  });

  it('validates the caption draft against the shared story payload limits', () => {
    const base = withPhoto('', PNG, 'image/png');
    expect(STORY_CAPTION_MAX_GRAPHEMES).toBe(200);
    expect(STORY_CAPTION_MAX_BYTES).toBe(2000);

    const typed = captionDraftChanged(base, 'hello 👋');
    expect(typed).toMatchObject({
      status: 'editing',
      caption: 'hello 👋',
      captionGraphemes: 7,
      captionError: null,
      canPost: true,
    });

    const atLimit = captionDraftChanged(base, 'a'.repeat(STORY_CAPTION_MAX_GRAPHEMES));
    expect(editing(atLimit).captionError).toBeNull();
    expect(editing(atLimit).canPost).toBe(true);

    const overGraphemes = captionDraftChanged(
      base,
      'a'.repeat(STORY_CAPTION_MAX_GRAPHEMES + 1),
    );
    expect(editing(overGraphemes).captionError).toBe(COMPOSER_COPY.captionTooLong);
    expect(editing(overGraphemes).canPost).toBe(false);

    const family = '👨‍👩‍👧‍👦';
    const overBytes = captionDraftChanged(base, family.repeat(100));
    expect(editing(overBytes).captionGraphemes).toBe(100);
    expect(editing(overBytes).captionBytes).toBeGreaterThan(STORY_CAPTION_MAX_BYTES);
    expect(editing(overBytes).captionError).toBe(COMPOSER_COPY.captionTooLong);
    expect(editing(overBytes).canPost).toBe(false);

    expect(editing(captionDraftChanged(base, 'ok')).canPost).toBe(true);
    expect(captionDraftChanged(closedComposerState(), 'nope').status).toBe('closed');
    const pick = startPick(base, 'camera');
    expect(captionDraftChanged(pick, 'ignored')).toBe(pick);
  });

  it('shows an offline error before any submit and retries with the same submission id', () => {
    const ready = withPhoto('caption', PNG, 'image/png');
    const blocked = beginSubmit(ready, { now: NOW, online: false });
    const offline = errorState(blocked);
    expect(offline.error).toEqual({
      kind: 'offline',
      message: COMPOSER_ERROR_COPY.offline,
      retryable: true,
    });
    expect(offline.submissionId).toBe(ready.submissionId);
    expect(offline.photo).toBe(ready.photo);
    expect(offline.caption).toBe('caption');
    expect(offline.canPost).toBe(true);

    const retry = beginSubmit(offline, { now: NOW, online: true });
    expect(submitting(retry).submissionId).toBe(ready.submissionId);
    expect(submitting(retry).startedAt).toBe(NOW_MS);
    expect(submitting(retry).canPost).toBe(false);
  });

  it('locks the submit while in flight and ignores double submits', () => {
    const ready = withPhoto('caption', PNG, 'image/png');
    const inFlight = beginSubmit(ready, { now: NOW, online: true });
    expect(submitting(inFlight)).toMatchObject({
      submissionId: ready.submissionId,
      startedAt: NOW_MS,
      canPost: false,
    });
    expect(isComposerBusy(inFlight)).toBe(true);
    expect(beginSubmit(inFlight, { now: NOW, online: true })).toBe(inFlight);
    expect(captionDraftChanged(inFlight, 'changed')).toBe(inFlight);
    expect(startPick(inFlight, 'camera')).toBe(inFlight);
    expect(closeComposer(inFlight)).toBe(inFlight);

    const noPhoto = openComposer(NOW);
    expect(beginSubmit(noPhoto, { now: NOW, online: true })).toBe(noPhoto);

    const tooLong = captionDraftChanged(ready, 'a'.repeat(201));
    expect(beginSubmit(tooLong, { now: NOW, online: true })).toBe(tooLong);
  });

  it('keeps the draft for an upload failure and reuses the submission id on retry', () => {
    const ready = withPhoto('caption', PNG, 'image/png');
    const inFlight = beginSubmit(ready, { now: NOW, online: true });
    const failed = submitFailed(inFlight, new Error('http 500 with token secret'), {
      online: true,
    });
    const error = errorState(failed);
    expect(error.error).toEqual({
      kind: 'upload_failed',
      message: COMPOSER_ERROR_COPY.upload_failed,
      retryable: true,
    });
    expect(error.submissionId).toBe(ready.submissionId);
    expect(error.photo).toBe(ready.photo);
    expect(error.caption).toBe('caption');
    expect(error.canPost).toBe(true);
    expect(JSON.stringify(failed)).not.toContain('token secret');

    const offlineFailed = errorState(submitFailed(inFlight, new Error('offline'), { online: false }));
    expect(offlineFailed.error.kind).toBe('offline');
    expect(offlineFailed.error.retryable).toBe(true);

    const retry = beginSubmit(error, { now: '2026-12-25T12:00:05.000Z', online: true });
    expect(submitting(retry).submissionId).toBe(ready.submissionId);
    expect(submitting(retry).startedAt).toBe(NOW_MS + 5000);

    expect(submitFailed(ready, new Error('ignored'), { online: true })).toBe(ready);
  });

  it('records success with an explicit completion time and closes cleanly', () => {
    const ready = withPhoto('caption', PNG, 'image/png');
    const inFlight = beginSubmit(ready, { now: NOW, online: true });
    const completedAt = '2026-12-25T12:00:03.000Z';
    const done = successState(
      submitSucceeded(
        inFlight,
        { uri: 'at:space/did:plc:alice/space.chatmo.community/self/did:plc:alice/space.chatmo.story/abc', cid: 'cid-1' },
        { now: completedAt },
      ),
    );
    expect(done.result).toEqual({
      uri: 'at:space/did:plc:alice/space.chatmo.community/self/did:plc:alice/space.chatmo.story/abc',
      cid: 'cid-1',
    });
    expect(done.completedAt).toBe(Date.parse(completedAt));
    expect(done.submissionId).toBe(ready.submissionId);
    expect(done.canPost).toBe(false);
    expect(submitSucceeded(ready, { uri: 'x', cid: 'y' }, { now: completedAt })).toBe(ready);
    expect(closeComposer(done).status).toBe('closed');
  });

  it('keeps one submission id per render across pick, failure, retry and success', () => {
    const opened = openComposer(NOW);
    const chosen = editing(pickSucceeded(startPick(opened, 'camera'), { bytes: PNG, mime: 'image/png' }));
    const captioned = editing(captionDraftChanged(chosen, 'hi'));
    const firstAttempt = submitting(beginSubmit(captioned, { now: NOW, online: true }));
    const failed = errorState(submitFailed(firstAttempt, new Error('boom'), { online: true }));
    const secondAttempt = submitting(
      beginSubmit(failed, { now: '2026-12-25T12:00:01.000Z', online: true }),
    );
    const done = successState(
      submitSucceeded(
        secondAttempt,
        { uri: 'at:space/did:plc:alice/x/y', cid: 'cid' },
        { now: '2026-12-25T12:00:02.000Z' },
      ),
    );

    expect(opened.submissionId).toBe(chosen.submissionId);
    expect(chosen.submissionId).toBe(captioned.submissionId);
    expect(captioned.submissionId).toBe(firstAttempt.submissionId);
    expect(firstAttempt.submissionId).toBe(failed.submissionId);
    expect(failed.submissionId).toBe(secondAttempt.submissionId);
    expect(secondAttempt.submissionId).toBe(done.submissionId);
    expect(closeComposer(failed).status).toBe('closed');
    expect(closeComposer(secondAttempt).status).toBe('submitting');
  });
});
