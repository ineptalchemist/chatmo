import { describe, expect, it } from 'vitest';
import {
  classifySpaceAccessError,
  evaluateCommentVisibility,
  evaluateMutual,
  evaluateOwnHalfCleanup,
  evaluateStoryVisibility,
} from '../../shared/mutual-rules';
import { newStorySubmissionId, isStorySubmissionId } from '../../shared/story-submission';
import { detectImageMimeType } from '../../shared/image-type';
import { MAX_AVATAR_BYTES, MAX_MEDIA_BLOB_BYTES } from '../../shared/media-limits';
import { payloadLimitsForTests } from './shared-contracts-fixture';
import fixtured from '../../fixtures/mutual-rules.json';

interface MutualFixture {
  mutual: Array<{ name: string; input: Parameters<typeof evaluateMutual>[0]; expected: ReturnType<typeof evaluateMutual> }>;
  storyVisibility: Array<{ name: string; input: Parameters<typeof evaluateStoryVisibility>[0]; expected: ReturnType<typeof evaluateStoryVisibility> }>;
  commentVisibility: Array<{ name: string; input: Parameters<typeof evaluateCommentVisibility>[0]; expected: ReturnType<typeof evaluateCommentVisibility> }>;
  ownHalfCleanup: Array<{ name: string; input: Parameters<typeof evaluateOwnHalfCleanup>[0]; expected: ReturnType<typeof evaluateOwnHalfCleanup> }>;
  errorClassification: Array<{ name: string; input: unknown; expected: { kind: string } }>;
}

const fixtures = fixtured as unknown as MutualFixture;

describe('shared contracts in native (D38)', () => {
  it('loads fixtures/mutual-rules.json and matches the shared evaluators', () => {
    for (const scenario of fixtures.mutual) {
      expect(evaluateMutual(scenario.input), scenario.name).toEqual(scenario.expected);
    }
    for (const scenario of fixtures.storyVisibility) {
      expect(evaluateStoryVisibility(scenario.input), scenario.name).toEqual(scenario.expected);
    }
    for (const scenario of fixtures.commentVisibility) {
      expect(evaluateCommentVisibility(scenario.input), scenario.name).toEqual(scenario.expected);
    }
    for (const scenario of fixtures.ownHalfCleanup) {
      expect(evaluateOwnHalfCleanup(scenario.input), scenario.name).toEqual(scenario.expected);
    }
    for (const scenario of fixtures.errorClassification) {
      expect(classifySpaceAccessError(scenario.input).kind, scenario.name).toBe(
        scenario.expected.kind,
      );
    }
  });

  it('platform-neutral story submission ids use Web Crypto', () => {
    const ids = Array.from({ length: 32 }, () => newStorySubmissionId());
    expect(new Set(ids).size).toBe(32);
    for (const id of ids) {
      expect(id).toHaveLength(13);
      expect(isStorySubmissionId(id)).toBe(true);
    }
  });

  it('shares image sniffing and media limits', () => {
    expect(detectImageMimeType(new Uint8Array([0xff, 0xd8, 0xff, 0x00]))).toBe('image/jpeg');
    expect(detectImageMimeType(new Uint8Array([0x00, 0x01]))).toBeNull();
    expect(MAX_MEDIA_BLOB_BYTES).toBe(10 * 1024 * 1024);
    expect(MAX_AVATAR_BYTES).toBe(2 * 1024 * 1024);
    expect(payloadLimitsForTests.story).toBe(6000);
  });
});
