import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  candidateMutualDids,
  classifySpaceAccessError,
  evaluateCommentVisibility,
  evaluateMutual,
  evaluateOwnHalfCleanup,
  evaluateStoryVisibility,
  type CommentVisibilityInput,
  type CommentVisibilityReason,
  type MutualEvidence,
  type MutualEvaluation,
  type OwnHalfCleanupInput,
  type StoryVisibilityInput,
} from './mutual-rules';

interface Fixture {
  mutual: { name: string; input: MutualEvidence; expected: MutualEvaluation }[];
  storyVisibility: {
    name: string;
    input: StoryVisibilityInput;
    expected: { visible: boolean; reason: string };
  }[];
  commentVisibility: {
    name: string;
    input: CommentVisibilityInput;
    expected: { visible: boolean; reason: CommentVisibilityReason };
  }[];
  ownHalfCleanup: {
    name: string;
    input: OwnHalfCleanupInput;
    expected: { remove: boolean; reason: string };
  }[];
  errorClassification: {
    name: string;
    input: Record<string, unknown>;
    expected: { kind: string };
  }[];
}

const fixture = JSON.parse(
  readFileSync(new URL('../../fixtures/mutual-rules.json', import.meta.url), 'utf8'),
) as Fixture;

describe('mutual-rule contract fixtures (D34)', () => {
  it('evaluates the mutual predicate from both verified halves', () => {
    expect(fixture.mutual.length).toBeGreaterThanOrEqual(8);
    for (const scenario of fixture.mutual) {
      expect(evaluateMutual(scenario.input), scenario.name).toEqual(scenario.expected);
    }
  });

  it('lists own-roster candidates only when the own half is complete', () => {
    const alice = 'did:plc:alice';
    const bob = 'did:plc:bob';
    const carol = 'did:plc:carol';
    const rec = (subject: string, role = 'friend') => ({
      subject,
      role,
      addedAt: '2026-12-25T00:00:00.000Z',
    });
    expect(
      candidateMutualDids(
        {
          roster: [rec(bob), rec(bob), rec(carol, 'admin'), rec(alice)],
          members: [bob, carol],
        },
        alice,
      ),
    ).toEqual([bob]);
    expect(candidateMutualDids({ roster: [rec(bob)], members: null }, alice)).toEqual([]);
    expect(candidateMutualDids({ roster: null, members: [bob] }, alice)).toEqual([]);
  });

  it('evaluates story visibility (owner-only, expiry, mutual)', () => {
    for (const scenario of fixture.storyVisibility) {
      expect(evaluateStoryVisibility(scenario.input), scenario.name).toEqual(scenario.expected);
    }
  });

  it('evaluates comment visibility with owner roster gate and target checks', () => {
    for (const scenario of fixture.commentVisibility) {
      expect(evaluateCommentVisibility(scenario.input), scenario.name).toEqual(scenario.expected);
    }
  });

  it('allows own-half cleanup only for previously verified mutuals after repeated definitive denial and grace', () => {
    for (const scenario of fixture.ownHalfCleanup) {
      expect(evaluateOwnHalfCleanup(scenario.input), scenario.name).toEqual(scenario.expected);
    }
  });

  it('classifies access errors without treating scope/auth/transient failures as membership denial', () => {
    for (const scenario of fixture.errorClassification) {
      expect(classifySpaceAccessError(scenario.input).kind, scenario.name).toBe(
        scenario.expected.kind,
      );
    }
  });
});
