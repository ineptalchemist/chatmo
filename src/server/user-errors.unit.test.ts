import { describe, expect, it, vi } from 'vitest';
import {
  ERROR_COPY,
  friendsActionErrorMessage,
  logServerError,
  storyUploadErrorMessage,
} from './user-errors';

describe('fixed user-facing error copy (#67)', () => {
  it('maps story upload codes to fixed copy and hides unknown details', () => {
    expect(storyUploadErrorMessage(Object.assign(new Error('raw /secret/path'), { code: 'required' }))).toBe(
      ERROR_COPY.storyImageRequired,
    );
    expect(
      storyUploadErrorMessage(Object.assign(new Error('raw /secret/path'), { code: 'unsupported' })),
    ).toBe(ERROR_COPY.storyImageUnsupported);
    expect(
      storyUploadErrorMessage(Object.assign(new Error('raw /secret/path'), { code: 'too-large' })),
    ).toBe(ERROR_COPY.storyImageTooLarge);
    const unknown = storyUploadErrorMessage(new Error('upstream token=SUPERSECRET'));
    expect(unknown).toBe(ERROR_COPY.storyPostFailed);
    expect(unknown).not.toContain('SUPERSECRET');
  });

  it('maps known friend errors to fixed copy and never echoes raw messages', () => {
    expect(friendsActionErrorMessage(new Error('enter a valid handle or DID'))).toBe(
      'enter a valid handle or DID.',
    );
    expect(friendsActionErrorMessage(new Error('could not resolve that handle'))).toBe(
      "couldn't find that handle — check the spelling.",
    );
    expect(friendsActionErrorMessage(new Error('not a mutual'))).toBe(
      'that person is no longer in your circle.',
    );
    expect(friendsActionErrorMessage(new Error('invitation not found or already answered'))).toBe(
      'that invitation is no longer available.',
    );
    const unknown = friendsActionErrorMessage(new Error('upstream token=SUPERSECRET'));
    expect(unknown).toBe(ERROR_COPY.friendsActionFailed);
    expect(unknown).not.toContain('SUPERSECRET');
    expect(friendsActionErrorMessage('raw string')).toBe(ERROR_COPY.friendsActionFailed);
  });

  it('logs details with the server context', () => {
    const detail = new Error('upstream detail');
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      logServerError('could not do the thing', detail);
      expect(spy).toHaveBeenCalledWith('chatmo: could not do the thing:', detail);
    } finally {
      spy.mockRestore();
    }
  });
});
