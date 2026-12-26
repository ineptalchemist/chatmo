// D34 mutual-rule contract (docs/friends.md). Pure evaluation shared by the
// web BFF, native client and the conformance fixtures in
// fixtures/mutual-rules.json. No sessions, network or storage access here.
// Tests: mutual-rules.unit.test.ts, test/protocol/*.test.ts.

export const FRIEND_ROLE = 'friend';
export const MIN_UNFRIEND_DENIAL_SYNCS = 2;
export const UNFRIEND_GRACE_MS = 24 * 60 * 60 * 1000;

export interface MemberRecordView {
  subject: string;
  role: string;
  addedAt: string;
}

export function isFriendMemberRecord(
  record: MemberRecordView | null | undefined,
): record is MemberRecordView {
  return Boolean(
    record &&
      typeof record.subject === 'string' &&
      record.subject.length > 0 &&
      record.role === FRIEND_ROLE &&
      typeof record.addedAt === 'string' &&
      Number.isFinite(Date.parse(record.addedAt)),
  );
}

// Authority-repo roster check: only valid `role: "friend"` member records count
// for the mutual rule; duplicates and legacy/malformed entries are ignored.
export function rosterHasSubject(
  roster: readonly MemberRecordView[] | null | undefined,
  subject: string,
): boolean {
  if (!roster) return false;
  return roster.some((record) => isFriendMemberRecord(record) && record.subject === subject);
}

export interface OwnHalfEvidence {
  roster: readonly MemberRecordView[] | null;
  members: readonly string[] | null;
}

export interface OtherHalfEvidence {
  readable: boolean;
  roster: readonly MemberRecordView[] | null;
}

// Candidates the viewer could consider mutuals: valid friend records in the
// viewer's own authority roster whose subject is also in the viewer's own
// membership list; the counterpart's half still has to verify.
export function candidateMutualDids(own: OwnHalfEvidence, selfDid: string): string[] {
  const members = new Set(own.members ?? []);
  const seen = new Set<string>();
  for (const record of own.roster ?? []) {
    if (!isFriendMemberRecord(record)) continue;
    if (record.subject === selfDid || !members.has(record.subject)) continue;
    seen.add(record.subject);
  }
  return [...seen].sort();
}

export interface MutualEvidence {
  viewerDid: string;
  otherDid: string;
  own: OwnHalfEvidence;
  other: OtherHalfEvidence;
}

export type MutualReason =
  | 'self'
  | 'verified'
  | 'own-unreadable'
  | 'own-roster-missing'
  | 'own-membership-missing'
  | 'other-unreadable'
  | 'other-roster-lacks-viewer';

export interface MutualEvaluation {
  self: boolean;
  mutual: boolean;
  hidden: boolean;
  ownHalf: boolean;
  otherHalf: boolean;
  reason: MutualReason;
}

export function evaluateMutual(evidence: MutualEvidence): MutualEvaluation {
  if (evidence.viewerDid === evidence.otherDid) {
    return {
      self: true,
      mutual: false,
      hidden: false,
      ownHalf: false,
      otherHalf: false,
      reason: 'self',
    };
  }
  const ownRoster = evidence.own.roster;
  const ownMembers = evidence.own.members;
  const ownRosterOk = rosterHasSubject(ownRoster, evidence.otherDid);
  const ownMembershipOk = ownMembers !== null && ownMembers.includes(evidence.otherDid);
  const ownHalf = ownRosterOk && ownMembershipOk;
  const otherHalf =
    evidence.other.readable && rosterHasSubject(evidence.other.roster, evidence.viewerDid);
  if (ownHalf && otherHalf) {
    return {
      self: false,
      mutual: true,
      hidden: false,
      ownHalf: true,
      otherHalf: true,
      reason: 'verified',
    };
  }
  let reason: MutualReason;
  if (ownRoster === null) reason = 'own-unreadable';
  else if (!ownRosterOk) reason = 'own-roster-missing';
  else if (ownMembers === null) reason = 'own-unreadable';
  else if (!ownMembershipOk) reason = 'own-membership-missing';
  else if (!evidence.other.readable) reason = 'other-unreadable';
  else if (evidence.other.roster === null) reason = 'other-unreadable';
  else reason = 'other-roster-lacks-viewer';
  return { self: false, mutual: false, hidden: true, ownHalf, otherHalf, reason };
}

export interface StoryVisibilityInput {
  authorityDid: string;
  recordRepoDid: string;
  expiresAt: string;
  nowMs: number;
  viewerIsAuthority: boolean;
  viewerVerifiedMutual: boolean;
}

export type StoryVisibilityReason =
  | 'visible'
  | 'non-owner-story'
  | 'expired'
  | 'not-mutual';

export function evaluateStoryVisibility(input: StoryVisibilityInput): {
  visible: boolean;
  reason: StoryVisibilityReason;
} {
  if (input.recordRepoDid !== input.authorityDid) {
    return { visible: false, reason: 'non-owner-story' };
  }
  if (!(Date.parse(input.expiresAt) > input.nowMs)) {
    return { visible: false, reason: 'expired' };
  }
  if (!input.viewerIsAuthority && !input.viewerVerifiedMutual) {
    return { visible: false, reason: 'not-mutual' };
  }
  return { visible: true, reason: 'visible' };
}

export interface StoryRefView {
  authorityDid: string;
  recordRepoDid: string;
  uri: string;
  cid: string;
  expiresAt: string;
}

export interface CommentView {
  repoDid: string;
  targetUri: string;
  targetCid: string;
  expiresAt: string;
  valid: boolean;
}

export interface CommentVisibilityInput {
  ownerDid: string;
  viewerDid: string;
  viewerVerifiedMutualWithOwner: boolean;
  story: StoryRefView | null;
  comment: CommentView | null;
  ownerRoster: readonly MemberRecordView[] | null;
  nowMs: number;
}

export type CommentVisibilityReason =
  | 'visible'
  | 'viewer-not-mutual'
  | 'story-unavailable'
  | 'non-owner-story'
  | 'story-expired'
  | 'invalid-comment'
  | 'target-mismatch'
  | 'comment-expired'
  | 'comment-expires-after-story'
  | 'commenter-not-on-owner-roster';

// Display rule: the viewer is the owner or a verified mutual of the owner; the
// story is an active owner-authored story; the comment is a valid signed record
// targeting that story; and the commenter is the owner or in the owner's
// authority roster (the commenter's own half is enforced at creation and not
// readable by a third-party viewer).
export function evaluateCommentVisibility(input: CommentVisibilityInput): {
  visible: boolean;
  reason: CommentVisibilityReason;
} {
  const viewerIsOwner = input.viewerDid === input.ownerDid;
  if (!viewerIsOwner && !input.viewerVerifiedMutualWithOwner) {
    return { visible: false, reason: 'viewer-not-mutual' };
  }
  const story = input.story;
  if (!story) return { visible: false, reason: 'story-unavailable' };
  if (story.authorityDid !== input.ownerDid || story.recordRepoDid !== input.ownerDid) {
    return { visible: false, reason: 'non-owner-story' };
  }
  const storyExpires = Date.parse(story.expiresAt);
  if (!(storyExpires > input.nowMs)) return { visible: false, reason: 'story-expired' };
  const comment = input.comment;
  if (!comment || !comment.valid) return { visible: false, reason: 'invalid-comment' };
  if (comment.targetUri !== story.uri || comment.targetCid !== story.cid) {
    return { visible: false, reason: 'target-mismatch' };
  }
  const commentExpires = Date.parse(comment.expiresAt);
  if (!(commentExpires > input.nowMs)) return { visible: false, reason: 'comment-expired' };
  if (commentExpires > storyExpires) {
    return { visible: false, reason: 'comment-expires-after-story' };
  }
  if (comment.repoDid !== input.ownerDid && !rosterHasSubject(input.ownerRoster, comment.repoDid)) {
    return { visible: false, reason: 'commenter-not-on-owner-roster' };
  }
  return { visible: true, reason: 'visible' };
}

export type CleanupDenialKind = 'definitive' | 'transient' | 'scope-or-auth' | 'unknown';

export interface OwnHalfCleanupInput {
  previouslyVerified: boolean;
  denialKind: CleanupDenialKind;
  denialSyncs: number;
  firstDeniedAtMs: number;
  nowMs: number;
}

export type OwnHalfCleanupReason =
  | 'remove'
  | 'not-previously-verified'
  | 'not-definitive-denial'
  | 'awaiting-second-sync'
  | 'within-grace';

export function evaluateOwnHalfCleanup(input: OwnHalfCleanupInput): {
  remove: boolean;
  reason: OwnHalfCleanupReason;
} {
  if (!input.previouslyVerified) {
    return { remove: false, reason: 'not-previously-verified' };
  }
  if (input.denialKind !== 'definitive') {
    return { remove: false, reason: 'not-definitive-denial' };
  }
  if (input.denialSyncs < MIN_UNFRIEND_DENIAL_SYNCS) {
    return { remove: false, reason: 'awaiting-second-sync' };
  }
  if (input.nowMs - input.firstDeniedAtMs < UNFRIEND_GRACE_MS) {
    return { remove: false, reason: 'within-grace' };
  }
  return { remove: true, reason: 'remove' };
}

export type SpaceAccessErrorKind =
  | 'definitive-denial'
  | 'scope-or-auth'
  | 'transient'
  | 'unknown';

export interface SpaceAccessErrorClassification {
  kind: SpaceAccessErrorKind;
  status?: number;
  code: string;
}

const DEFINITIVE_DENIAL_CODES = new Set([
  'SpaceNotFound',
  'RepoNotFound',
  'Forbidden',
  'PermissionDenied',
  'AccessDenied',
  'NotFound',
]);

const SCOPE_OR_AUTH_CODES = new Set([
  'authenticationrequired',
  'expiredtoken',
  'invalidtoken',
  'tokenrevoked',
  'insufficient_scope',
  'insufficientscope',
  'scopemissingerror',
  'missing_scope',
  'credentialrevoked',
  'invalidcredential',
]);

const SCOPE_OR_AUTH_PATTERN =
  /missing required scope|insufficient scope|token .*revoked|invalid token|expired token/i;
const TRANSIENT_PATTERN =
  /fetch failed|network|timeout|timed out|econn|enotfound|socket|aborted|unavailable/i;

// Classify a space access failure for the cleanup rule: scope/credential
// errors and transient failures must never look like membership denial.
export function classifySpaceAccessError(error: unknown): SpaceAccessErrorClassification {
  if (!error || typeof error !== 'object') return { kind: 'unknown', code: '' };
  const candidate = error as { status?: unknown; error?: unknown; message?: unknown };
  const status = typeof candidate.status === 'number' ? candidate.status : undefined;
  const code = typeof candidate.error === 'string' ? candidate.error : '';
  const message = typeof candidate.message === 'string' ? candidate.message : '';
  const lowerCode = code.toLowerCase();
  const base = { ...(status !== undefined ? { status } : {}), code };
  if (
    status === 401 ||
    SCOPE_OR_AUTH_CODES.has(lowerCode) ||
    SCOPE_OR_AUTH_PATTERN.test(message)
  ) {
    return { ...base, kind: 'scope-or-auth' };
  }
  if (DEFINITIVE_DENIAL_CODES.has(code) || status === 404 || status === 403) {
    return { ...base, kind: 'definitive-denial' };
  }
  if (status === undefined || status === 408 || status === 429 || status >= 500) {
    if (status !== undefined || TRANSIENT_PATTERN.test(message)) {
      return { ...base, kind: 'transient' };
    }
  }
  return { ...base, kind: 'unknown' };
}
