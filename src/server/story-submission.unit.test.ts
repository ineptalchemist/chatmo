import { describe, expect, it } from 'vitest';
import { fakeSpaceView, fakeViewerDid } from './fake-space';
import {
  isStorySubmissionId,
  isSubmissionId,
  newStorySubmissionId,
  newSubmissionId,
} from './story-submission';

const PNG_HEADER = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('story submission ids (D32/D44)', () => {
  it('exports generic submission helpers alongside the D32 story aliases', () => {
    const genericId = newSubmissionId(1_735_000_000_000, 17);
    const storyId = newStorySubmissionId(1_735_000_000_000, 17);
    expect(genericId).toHaveLength(13);
    expect(storyId).toHaveLength(13);
    expect(isSubmissionId(genericId)).toBe(true);
    expect(isSubmissionId(storyId)).toBe(true);
    expect(isStorySubmissionId(genericId)).toBe(true);
    expect(isStorySubmissionId(storyId)).toBe(true);
    expect(isSubmissionId('not-a-tid')).toBe(false);
  });

  it('generates unique 13-character TID-shaped ids', () => {
    const ids = Array.from({ length: 64 }, () => newStorySubmissionId());
    for (const id of ids) {
      expect(id).toHaveLength(13);
      expect(isStorySubmissionId(id)).toBe(true);
    }
    expect(new Set(ids).size).toBe(64);
    expect(isStorySubmissionId(newStorySubmissionId(Date.now(), 0))).toBe(true);
    expect(isStorySubmissionId(newStorySubmissionId(Date.now(), 1023))).toBe(true);
  });

  it('accepts only the TID alphabet and length', () => {
    expect(isStorySubmissionId(newStorySubmissionId())).toBe(true);
    for (const invalid of [
      '',
      'short',
      '3lbc8a1s2d3f', // 12 chars (and 9/1/8 are outside TID base32)
      '3lbc8a1s2d3f45', // 14 chars
      '0bcdefghijklm', // 0 is not in the TID alphabet
      '1bcdefghijklm', // invalid leading digit
      '8bcdefghijklm',
      '9bcdefghijklm',
      'Abcdefghijklm', // uppercase is invalid
      '3bcdefghijkl0',
      undefined,
      null,
      42,
    ]) {
      expect(isStorySubmissionId(invalid), String(invalid)).toBe(false);
    }
  });

  it('replays the same story for a repeated submission id in fake mode', async () => {
    const submissionId = newStorySubmissionId();
    const first = await fakeSpaceView.createOwnStory(
      fakeViewerDid,
      PNG_HEADER,
      'image/png',
      'first caption',
      submissionId,
    );
    expect(first.uri.split('/').pop()).toBe(submissionId);
    const before = await fakeSpaceView.getStoryFeed(fakeViewerDid);

    const replay = await fakeSpaceView.createOwnStory(
      fakeViewerDid,
      PNG_HEADER,
      'image/png',
      'retry caption',
      submissionId,
    );
    expect(replay).toEqual(first);
    const after = await fakeSpaceView.getStoryFeed(fakeViewerDid);
    expect(after.own.map((s) => s.rkey)).toEqual(before.own.map((s) => s.rkey));
    const matching = after.own.filter((s) => s.rkey === submissionId);
    expect(matching).toHaveLength(1);
    expect(matching[0]?.text).toBe('first caption');

    // Missing/invalid ids keep the server-generated fallback and create a new record.
    const fallback = await fakeSpaceView.createOwnStory(
      fakeViewerDid,
      PNG_HEADER,
      'image/png',
      'fallback',
      'not-a-tid',
    );
    expect(fallback.uri).not.toBe(first.uri);
    expect(fallback.uri.split('/').pop()).toMatch(/^fakestory\d+$/);
  });
});
