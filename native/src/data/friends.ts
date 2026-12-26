// Native friend lifecycle (D34/D38, slice C): own-half apply/remove/repair in
// the member's own personal space, mutual verification from authority rosters
// and space readability (shared mutual-rules), grace/TTL local observations,
// and the invite-facing flows built on the rendezvous client. Only the
// signed-in member's own half is ever written. Targeted invites only; display
// identities come from identity.ts (public DID document/profile) with the
// space profile copy as fallback.
// Tests: native/test/data-friends.test.ts.
import type { AccountAgent } from '@atproto/lex';
import { SpaceManager, MemberspacePolicyManager } from '@atproto/lex-space';
import * as MemberLex from '../../../src/lexicons/space/chatmo/member';
import {
  candidateMutualDids,
  evaluateMutual,
  isFriendMemberRecord,
  rosterHasSubject,
  type MemberRecordView,
  type MutualEvaluation,
  type OtherHalfEvidence,
  type OwnHalfEvidence,
  type SpaceAccessErrorKind,
} from '../../../shared/mutual-rules';
import { decodeProfilePayload } from '../../../shared/payload';
import { classifyFailure } from './errors';
import {
  evaluateGraceCleanup,
  type FriendLocalState,
  type FriendLocalStateStore,
} from './friend-state';
import type { DidDocumentView, PublicProfileView } from './identity';
import {
  InviteRpcError,
  type InviteCreateInput,
  type InviteDirection,
  type InviteListParams,
  type InviteRefInput,
  type InviteRendezvousClient,
  type InviteView,
} from './invites';
import {
  createMember,
  deleteMember,
  getProfile,
  listAllMembers,
  putMember,
  type MemberRecordInput,
} from './records';
import {
  SpacesService,
  ownSpaceUri,
  type SpaceReadClient,
  type SpaceStore,
} from './spaces';

export const FRIEND_ROLE = 'friend';
export const DEFAULT_CLAIM_LEASE_MS = 2 * 60 * 1000;
export const DEFAULT_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MUTUAL_CACHE_TTL_MS = 30_000;
export const NON_MUTUAL_CACHE_TTL_MS = 5_000;
export const FRIEND_VERIFICATION_CACHE_MAX = 512;

const DID_RE = /^did:[a-z][a-z0-9]*:[A-Za-z0-9._:%-]+$/;
const RECORD_KEY_RE = /^[A-Za-z0-9._:~-]{1,512}$/;
const HANDLE_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?\.[a-zA-Z]{2,}$/;

// ---------------------------------------------------------------------------
// Types shared with the views/screens (D38 slices D/F)
// ---------------------------------------------------------------------------

export interface FriendAvatar {
  cid: string;
  mimeType: string;
  size: number;
}

export interface FriendInfo {
  did: string;
  displayName?: string;
  avatar?: FriendAvatar;
  handle?: string;
}

export interface FriendInviteInfo {
  did: string;
  createdAt: string;
  id?: string;
  status?: 'pending' | 'accepting' | 'declined';
  expiresAt?: string;
  displayName?: string;
  avatar?: FriendAvatar;
  handle?: string;
}

export interface FriendsState {
  friends: FriendInfo[];
  incoming: FriendInviteInfo[];
  outgoing: FriendInviteInfo[];
}

export interface InviteResult {
  status: 'pending' | 'accepted' | 'already_mutual';
  did: string;
}

export interface AcceptInviteOptions {
  inviteId?: string;
  /** Open-link capability secret; native v1 only accepts targeted invites. */
  secret?: string;
}

export interface FriendMembershipEntry {
  did: string;
  read: boolean;
  write: boolean;
}

export interface FriendSpaceHandle {
  uri: string;
  space: SpaceStore;
}

/**
 * Injected space port for friends.ts. Production uses
 * `createDeviceFriendsSpaceAdapter`; tests use an in-memory FakeSpaceStore
 * adapter. `openOtherSpace` is where the space host enforces membership.
 */
export interface FriendsSpaceAdapter {
  ensureOwnSpace(viewerDid: string): Promise<FriendSpaceHandle>;
  openOwnSpace(viewerDid: string): Promise<FriendSpaceHandle>;
  openOtherSpace(viewerDid: string, ownerDid: string): Promise<SpaceReadClient>;
  listMembers(viewerDid: string, uri: string): Promise<FriendMembershipEntry[]>;
  putMembers(
    viewerDid: string,
    uri: string,
    members: FriendMembershipEntry[],
  ): Promise<void>;
  removeMembers(viewerDid: string, uri: string, dids: string[]): Promise<void>;
}

/** Subset of IdentityService used for display identities and handle lookup. */
export interface FriendIdentityResolver {
  resolveHandle(handle: string): Promise<string | null>;
  resolveDidDocument(did: string): Promise<DidDocumentView | null>;
  getPublicProfile(did: string): Promise<PublicProfileView | null>;
}

export interface FriendsServiceOptions {
  space: FriendsSpaceAdapter;
  invites: InviteRendezvousClient;
  friendState: FriendLocalStateStore;
  identity: FriendIdentityResolver;
  now?: () => number;
}

interface DecodedMemberRecord {
  did: string;
  role: string;
  addedAt: string;
}

interface OtherHalfDetailed {
  readable: boolean;
  roster: MemberRecordView[] | null;
  denialKind: SpaceAccessErrorKind;
}

interface CachedVerification {
  evaluation: MutualEvaluation;
  otherReadable: boolean;
  otherListedViewer: boolean;
  otherDenialKind: SpaceAccessErrorKind;
  expiresAt: number;
}

interface ResolvedFriendIdentity {
  handle?: string;
  displayName?: string;
  avatar?: FriendAvatar;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeMemberRecord(value: unknown): DecodedMemberRecord | null {
  const parsed = MemberLex.main.$safeParse(value);
  if (!parsed.success) return null;
  const { subject, role, addedAt } = parsed.value;
  return { did: subject, role, addedAt };
}

function isSpaceMissingError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { status?: unknown; error?: unknown };
  if (candidate.status === 404) return true;
  const code = typeof candidate.error === 'string' ? candidate.error : '';
  return ['SpaceNotFound', 'RepoNotFound', 'NotFound'].includes(code);
}

function isDidSyntax(value: string): boolean {
  return value.length <= 2048 && DID_RE.test(value);
}

function parseAvatarBlob(value: unknown): FriendAvatar | undefined {
  if (!isRecord(value) || value.$type !== 'blob') return undefined;
  const ref = value.ref;
  let cid: string | undefined;
  if (isRecord(ref) && typeof ref.$link === 'string') cid = ref.$link;
  else if (typeof ref === 'string') cid = ref;
  const mimeType = typeof value.mimeType === 'string' && value.mimeType.length > 0
    ? value.mimeType
    : undefined;
  const size = typeof value.size === 'number' && Number.isFinite(value.size) && value.size >= 0
    ? value.size
    : 0;
  if (!cid || !mimeType) return undefined;
  return { cid, mimeType, size };
}

function parseInviteErrorCode(error: unknown): string | undefined {
  if (error instanceof InviteRpcError) return error.code;
  if (error && typeof error === 'object') {
    const candidate = error as { code?: unknown; error?: unknown };
    if (typeof candidate.code === 'string') return candidate.code;
    if (typeof candidate.error === 'string') return candidate.error;
  }
  return undefined;
}

function friendActionError(error: unknown): Error {
  const code = parseInviteErrorCode(error);
  if (code === 'RateLimited') return new Error('rate limit exceeded');
  if (code === 'InvalidRequest') return new Error('invalid friend request');
  if (code === 'NotFound' || code === 'Conflict') {
    return new Error('invitation not found or already answered');
  }
  if (
    code === 'Unauthorized' ||
    code === 'ServiceUnavailable' ||
    code === 'PayloadTooLarge' ||
    code === 'MethodNotAllowed' ||
    code === 'MethodNotFound' ||
    code === 'InternalError' ||
    code === 'ServiceAuthError' ||
    code === 'NetworkError' ||
    code === 'RequestTimeout' ||
    code === 'InvalidResponse'
  ) {
    return new Error('could not update friend state');
  }
  return error instanceof Error ? error : new Error('could not update friend state');
}

export class FriendsService {
  private readonly space: FriendsSpaceAdapter;
  private readonly invites: InviteRendezvousClient;
  private readonly friendState: FriendLocalStateStore;
  private readonly identity: FriendIdentityResolver;
  private readonly now: () => number;
  private readonly verificationCache = new Map<string, CachedVerification>();

  constructor(options: FriendsServiceOptions) {
    if (!options || !options.space || !options.invites || !options.friendState || !options.identity) {
      throw new TypeError('FriendsService requires space, invites, friendState and identity');
    }
    this.space = options.space;
    this.invites = options.invites;
    this.friendState = options.friendState;
    this.identity = options.identity;
    this.now = options.now ?? (() => Date.now());
  }

  // -------------------------------------------------------------------------
  // Own half (membership + authority member record)
  // -------------------------------------------------------------------------

  /**
   * Apply the viewer's own half for a friend: `putMembers` (read + write)
   * first, then the authority `space.chatmo.member` record keyed by the
   * friend DID. Idempotent; an existing valid record skips the record write.
   * If the member-record half fails, the operation rejects and the mutual
   * verification cache is invalidated immediately (no verified state).
   */
  async addMemberInOwnSpace(ownerDid: string, friendDid: string): Promise<void> {
    if (ownerDid === friendDid) throw new Error('cannot add yourself as a friend');
    try {
      const opened = await this.space.ensureOwnSpace(ownerDid);
      await this.space.putMembers(ownerDid, opened.uri, [
        { did: friendDid, read: true, write: true },
      ]);
      let existing = false;
      for await (const record of listAllMembers(opened.space, { repo: ownerDid })) {
        const decoded = decodeMemberRecord(record.value);
        if (decoded && decoded.did === friendDid) {
          existing = true;
          break;
        }
      }
      if (!existing) {
        const input: MemberRecordInput = {
          subject: friendDid as never,
          role: FRIEND_ROLE,
          addedAt: new Date(this.now()).toISOString() as never,
        };
        if (RECORD_KEY_RE.test(friendDid)) {
          await putMember(opened.space, input, friendDid);
        } else {
          await createMember(opened.space, input);
        }
      }
    } finally {
      this.invalidateMutualCache(ownerDid, friendDid);
    }
  }

  /**
   * Remove the viewer's own half for a friend: `removeMembers` first, then
   * delete every matching authority `space.chatmo.member` record (DID-keyed
   * and legacy TID-keyed duplicates). Missing own space is treated as done.
   */
  async removeMemberFromOwnSpace(ownerDid: string, friendDid: string): Promise<void> {
    try {
      try {
        await this.space.removeMembers(ownerDid, ownSpaceUri(ownerDid), [friendDid]);
      } catch (error) {
        if (isSpaceMissingError(error)) return;
        throw error;
      }
      try {
        const opened = await this.space.openOwnSpace(ownerDid);
        const rkeys: string[] = [];
        for await (const record of listAllMembers(opened.space, { repo: ownerDid })) {
          const decoded = decodeMemberRecord(record.value);
          if (decoded && decoded.did === friendDid) rkeys.push(record.rkey);
        }
        for (const rkey of rkeys) {
          await deleteMember(opened.space, rkey);
        }
      } catch (error) {
        if (!isSpaceMissingError(error)) throw error;
      }
    } finally {
      this.invalidateMutualCache(ownerDid, friendDid);
    }
  }

  /** Apply only the signed-in member's own half (add or remove). */
  async applyOwnHalf(
    ownerDid: string,
    friendDid: string,
    action: 'add' | 'remove',
  ): Promise<void> {
    if (action === 'add') await this.addMemberInOwnSpace(ownerDid, friendDid);
    else await this.removeMemberFromOwnSpace(ownerDid, friendDid);
  }

  /** Check whether the viewer's own half currently includes otherDid. */
  async ownHalfHas(viewerDid: string, otherDid: string): Promise<boolean> {
    const own = await this.readOwnHalf(viewerDid);
    return Boolean(
      own.roster &&
        own.members &&
        rosterHasSubject(own.roster, otherDid) &&
        own.members.includes(otherDid),
    );
  }

  /**
   * D34 repair pass: membership without a valid friend record completes the
   * add (DID-keyed record); a friend record without membership completes the
   * removal (delete); duplicate records for a friend collapse to the DID-keyed
   * record. Best effort; failures retry on the next sync.
   */
  async repairOwnHalf(ownerDid: string): Promise<void> {
    let own: OwnHalfEvidence;
    try {
      own = await this.readOwnHalf(ownerDid);
    } catch {
      return;
    }
    if (!own.roster || !own.members) return;
    const rosterFriends = own.roster.filter(isFriendMemberRecord);
    const memberSet = new Set(own.members);
    const rosterSubjects = new Set(rosterFriends.map((record) => record.subject));
    const missingRecords = own.members.filter(
      (memberDid) =>
        memberDid !== ownerDid &&
        !rosterSubjects.has(memberDid) &&
        isDidSyntax(memberDid),
    );
    const staleSubjects = new Set(
      rosterFriends
        .filter((record) => !memberSet.has(record.subject))
        .map((record) => record.subject),
    );
    const duplicateSubjects = new Set(
      [...rosterSubjects].filter(
        (subject) =>
          memberSet.has(subject) &&
          rosterFriends.filter((record) => record.subject === subject).length > 1,
      ),
    );
    if (
      missingRecords.length === 0 &&
      staleSubjects.size === 0 &&
      duplicateSubjects.size === 0
    ) {
      return;
    }
    let opened: FriendSpaceHandle;
    try {
      opened = await this.space.openOwnSpace(ownerDid);
    } catch {
      return;
    }
    for (const memberDid of missingRecords) {
      try {
        const input: MemberRecordInput = {
          subject: memberDid as never,
          role: FRIEND_ROLE,
          addedAt: new Date(this.now()).toISOString() as never,
        };
        await putMember(opened.space, input, memberDid);
        this.invalidateMutualCache(ownerDid, memberDid);
      } catch {
        // Best effort; the next sync retries.
      }
    }
    if (staleSubjects.size > 0 || duplicateSubjects.size > 0) {
      try {
        const bySubject = new Map<string, Array<{ rkey: string; keyedByDid: boolean }>>();
        for await (const record of listAllMembers(opened.space, { repo: ownerDid })) {
          const decoded = decodeMemberRecord(record.value);
          if (!decoded) continue;
          if (!staleSubjects.has(decoded.did) && !duplicateSubjects.has(decoded.did)) continue;
          const entries = bySubject.get(decoded.did) ?? [];
          entries.push({ rkey: record.rkey, keyedByDid: record.rkey === decoded.did });
          bySubject.set(decoded.did, entries);
        }
        for (const [subject, entries] of bySubject) {
          const keep = staleSubjects.has(subject)
            ? null
            : (entries.find((entry) => entry.keyedByDid) ?? entries[0] ?? null);
          for (const entry of entries) {
            if (keep && entry.rkey === keep.rkey) continue;
            await deleteMember(opened.space, entry.rkey);
          }
          this.invalidateMutualCache(ownerDid, subject);
        }
      } catch {
        // Best effort; the next sync retries.
      }
    }
  }

  // -------------------------------------------------------------------------
  // Mutual verification (D34, shared evaluateMutual)
  // -------------------------------------------------------------------------

  private async readAuthorityRoster(
    space: SpaceReadClient,
    authorityDid: string,
  ): Promise<MemberRecordView[]> {
    const roster: MemberRecordView[] = [];
    for await (const record of listAllMembers(space, { repo: authorityDid })) {
      const decoded = decodeMemberRecord(record.value);
      if (!decoded) continue;
      roster.push({ subject: decoded.did, role: decoded.role, addedAt: decoded.addedAt });
    }
    return roster;
  }

  /** Read the viewer's own half: own authority roster + own membership list. */
  async readOwnHalf(viewerDid: string): Promise<OwnHalfEvidence> {
    let roster: MemberRecordView[] | null = null;
    let members: string[] | null = null;
    try {
      const opened = await this.space.openOwnSpace(viewerDid);
      roster = await this.readAuthorityRoster(opened.space, viewerDid);
    } catch {
      roster = null;
    }
    try {
      const entries = await this.space.listMembers(viewerDid, ownSpaceUri(viewerDid));
      members = entries.map((entry) => entry.did);
    } catch {
      members = null;
    }
    return { roster, members };
  }

  private async readOtherHalfDetailed(
    viewerDid: string,
    otherDid: string,
  ): Promise<OtherHalfDetailed> {
    try {
      const otherSpace = await this.space.openOtherSpace(viewerDid, otherDid);
      const roster = await this.readAuthorityRoster(otherSpace, otherDid);
      return { readable: true, roster, denialKind: 'definitive-denial' };
    } catch (error) {
      const classification = classifyFailure(error);
      return { readable: false, roster: null, denialKind: classification.kind };
    }
  }

  private invalidateMutualCache(a: string, b: string): void {
    this.verificationCache.delete(`${a}\u0000${b}`);
    this.verificationCache.delete(`${b}\u0000${a}`);
  }

  /** Clear cached verification results (for tests / sign-out). */
  clearMutualCache(): void {
    this.verificationCache.clear();
  }

  private storeCachedVerification(key: string, entry: CachedVerification): void {
    const now = this.now();
    for (const [existingKey, existing] of this.verificationCache) {
      if (existing.expiresAt <= now) this.verificationCache.delete(existingKey);
    }
    this.verificationCache.delete(key);
    this.verificationCache.set(key, entry);
    while (this.verificationCache.size > FRIEND_VERIFICATION_CACHE_MAX) {
      const oldest = this.verificationCache.keys().next().value;
      if (oldest === undefined) break;
      this.verificationCache.delete(oldest);
    }
  }

  private async verifyMutualDetailed(
    viewerDid: string,
    otherDid: string,
  ): Promise<CachedVerification> {
    const nowMs = this.now();
    if (viewerDid === otherDid) {
      const evaluation = evaluateMutual({
        viewerDid,
        otherDid,
        own: { roster: [], members: [] },
        other: { readable: true, roster: [] },
      });
      return {
        evaluation,
        otherReadable: true,
        otherListedViewer: false,
        otherDenialKind: 'unknown',
        expiresAt: nowMs + NON_MUTUAL_CACHE_TTL_MS,
      };
    }
    const key = `${viewerDid}\u0000${otherDid}`;
    const cached = this.verificationCache.get(key);
    if (cached && cached.expiresAt > nowMs) {
      if (cached.evaluation.mutual) {
        await this.friendState.recordVerified(viewerDid, otherDid, nowMs);
      }
      return cached;
    }
    const own = await this.readOwnHalf(viewerDid);
    const other = await this.readOtherHalfDetailed(viewerDid, otherDid);
    const evaluation = evaluateMutual({
      viewerDid,
      otherDid,
      own,
      other: { readable: other.readable, roster: other.roster },
    });
    const otherListedViewer =
      other.readable && rosterHasSubject(other.roster, viewerDid);
    const entry: CachedVerification = {
      evaluation,
      otherReadable: other.readable,
      otherListedViewer,
      otherDenialKind: other.denialKind,
      expiresAt:
        nowMs + (evaluation.mutual ? MUTUAL_CACHE_TTL_MS : NON_MUTUAL_CACHE_TTL_MS),
    };
    this.storeCachedVerification(key, entry);
    if (evaluation.mutual) {
      await this.friendState.recordVerified(viewerDid, otherDid, nowMs);
    } else if (!otherListedViewer) {
      const definitive =
        evaluation.reason === 'other-roster-lacks-viewer' ||
        (evaluation.reason === 'other-unreadable' && other.denialKind === 'definitive-denial');
      if (definitive) {
        const existing = await this.friendState.get(viewerDid, otherDid);
        const ownComplete = Boolean(
          own.roster &&
            own.members &&
            rosterHasSubject(own.roster, otherDid) &&
            own.members.includes(otherDid),
        );
        if (existing || ownComplete) {
          await this.friendState.recordDefinitiveDenial(viewerDid, otherDid, nowMs);
        }
      }
    }
    return entry;
  }

  /**
   * Verify a friendship from both authority rosters + the viewer's own
   * membership list + the counterpart space's readability with the viewer's
   * credential. Updates local observations (verified/denied) and uses a
   * short-TTL cache (30 s mutual / 5 s non-mutual), invalidated on local
   * add/remove.
   */
  async verifyMutual(viewerDid: string, otherDid: string): Promise<MutualEvaluation> {
    const detailed = await this.verifyMutualDetailed(viewerDid, otherDid);
    return detailed.evaluation;
  }

  // -------------------------------------------------------------------------
  // Invite listing helpers and reconciliation
  // -------------------------------------------------------------------------

  private async listAllInvites(
    did: string,
    direction: InviteDirection,
  ): Promise<InviteView[]> {
    const all: InviteView[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page += 1) {
      const params: InviteListParams = {
        direction,
        limit: 100,
        ...(cursor ? { cursor } : {}),
      };
      const result = await this.invites.listInvites(params);
      all.push(...result.invites);
      const next = result.nextCursor;
      if (!next || next === cursor) break;
      cursor = next;
    }
    return all;
  }

  private async hasAcceptedInviteWith(did: string, otherDid: string): Promise<boolean> {
    const fromMe = (await this.listAllInvites(did, 'outgoing')).some(
      (invite) => invite.status === 'accepted' && invite.inviteeDid === otherDid,
    );
    if (fromMe) return true;
    return (await this.listAllInvites(did, 'incoming')).some(
      (invite) => invite.status === 'accepted' && invite.inviterDid === otherDid,
    );
  }

  private async isInviteAcceptedFor(inviteId: string, did: string): Promise<boolean> {
    try {
      const all = await this.listAllInvites(did, 'all');
      return all.some(
        (invite) =>
          invite.id === inviteId &&
          invite.status === 'accepted' &&
          (invite.inviteeDid === did || invite.inviterDid === did),
      );
    } catch {
      return false;
    }
  }

  /** The inviter learns acceptance from inviteList: apply own half then ack. */
  private async processAcceptedOutgoingInvites(viewerDid: string): Promise<void> {
    let outgoing: InviteView[];
    try {
      outgoing = await this.listAllInvites(viewerDid, 'outgoing');
    } catch {
      return;
    }
    for (const invite of outgoing) {
      if (invite.status !== 'accepted' || !invite.inviteeDid) continue;
      if (invite.inviterDid !== viewerDid) continue;
      try {
        await this.applyOwnHalf(viewerDid, invite.inviteeDid, 'add');
        await this.invites.ackInvite({ id: invite.id });
      } catch {
        // Retry on the next signed-in sync.
      }
    }
  }

  /**
   * D34 cleanup: only a previously verified mutual with a definitive denial
   * across >=2 syncs and >=24 h loses its own half; accepted-but-never-mutual
   * halves roll back after the invite TTL; never during a pending/accept
   * window. Transient or scope/auth failures never delete anything.
   */
  private async maybeCleanupOwnHalf(
    viewerDid: string,
    otherDid: string,
    nowMs: number,
  ): Promise<void> {
    const obs = await this.friendState.get(viewerDid, otherDid);
    if (!obs) return;
    const hasGraceEvidence = obs.previouslyVerifiedAt !== null;
    const hasPendingEvidence =
      obs.pendingHalfExpiresAt !== null && nowMs >= obs.pendingHalfExpiresAt;
    if (!hasGraceEvidence && !hasPendingEvidence) return;
    if (!hasGraceEvidence) {
      try {
        if (await this.hasAcceptedInviteWith(viewerDid, otherDid)) return;
      } catch {
        // Cannot check invite state safely; defer cleanup to the next sync.
        return;
      }
    }
    const detailed = await this.verifyMutualDetailed(viewerDid, otherDid);
    if (detailed.evaluation.mutual) return;
    if (detailed.otherReadable && detailed.otherListedViewer) return;
    const denialKind: SpaceAccessErrorKind = detailed.otherReadable
      ? 'definitive-denial'
      : detailed.otherDenialKind;
    if (denialKind !== 'definitive-denial') return;
    let shouldRemove = false;
    if (hasGraceEvidence) {
      const latest = (await this.friendState.get(viewerDid, otherDid)) ?? obs;
      const decision = evaluateGraceCleanup(latest, {
        denialKind: 'definitive',
        nowMs,
        activePendingOrAccept:
          latest.pendingHalfExpiresAt !== null && nowMs < latest.pendingHalfExpiresAt,
      });
      shouldRemove = decision.remove;
    } else {
      // Pending marker expired with no accepted invite and no mutual edge.
      shouldRemove = true;
    }
    if (!shouldRemove) return;
    try {
      await this.removeMemberFromOwnSpace(viewerDid, otherDid);
      await this.friendState.clearAfterOwnHalfRemoved(viewerDid, otherDid);
      this.invalidateMutualCache(viewerDid, otherDid);
    } catch {
      // Retry cleanup on the next sync.
    }
  }

  /**
   * Sweep observations and own-half candidates: verify, record denials, run
   * grace/TTL cleanup. Runs on Friends loads and story feed syncs.
   */
  private async sweepOwnFriendObservations(viewerDid: string, nowMs: number): Promise<void> {
    let observations: FriendLocalState[];
    try {
      observations = await this.friendState.listForViewer(viewerDid);
    } catch {
      observations = [];
    }
    const own = await this.readOwnHalf(viewerDid);
    const candidates = new Set<string>(candidateMutualDids(own, viewerDid));
    for (const obs of observations) {
      if (obs.otherDid === viewerDid) continue;
      if (obs.pendingHalfExpiresAt !== null || obs.previouslyVerifiedAt !== null) {
        candidates.add(obs.otherDid);
      }
    }
    for (const otherDid of candidates) {
      try {
        await this.verifyMutualDetailed(viewerDid, otherDid);
        await this.maybeCleanupOwnHalf(viewerDid, otherDid, nowMs);
      } catch {
        // Best effort; retry on the next sync.
      }
    }
  }

  /**
   * Signed-in friend reconciliation: own-half repair, accepted outgoing
   * invites (apply own half then ack), pending-half TTL rollback, grace
   * cleanup and denial accounting. Never touches another member's session.
   */
  async reconcileOwnFriendChanges(viewerDid: string): Promise<void> {
    const nowMs = this.now();
    try {
      await this.repairOwnHalf(viewerDid);
    } catch {
      // Best effort.
    }
    await this.processAcceptedOutgoingInvites(viewerDid);
    try {
      await this.sweepOwnFriendObservations(viewerDid, nowMs);
    } catch {
      // Best effort.
    }
  }

  // -------------------------------------------------------------------------
  // Friends state and display identities
  // -------------------------------------------------------------------------

  private async resolvePublicIdentity(did: string): Promise<ResolvedFriendIdentity> {
    if (!did) return {};
    try {
      const [doc, profile] = await Promise.all([
        this.identity.resolveDidDocument(did).catch(() => null),
        this.identity.getPublicProfile(did).catch(() => null),
      ]);
      const result: ResolvedFriendIdentity = {};
      if (doc && typeof doc.handle === 'string' && doc.handle.length > 0) {
        result.handle = doc.handle;
      }
      if (profile) {
        if (typeof profile.displayName === 'string' && profile.displayName.length > 0) {
          result.displayName = profile.displayName;
        }
        if (
          typeof profile.avatarCid === 'string' &&
          profile.avatarCid.length > 0 &&
          typeof profile.avatarMimeType === 'string' &&
          profile.avatarMimeType.length > 0
        ) {
          result.avatar = {
            cid: profile.avatarCid,
            mimeType: profile.avatarMimeType,
            size: profile.avatarSize ?? 0,
          };
        }
      }
      return result;
    } catch {
      return {};
    }
  }

  private async readSpaceProfile(
    viewerDid: string,
    otherDid: string,
  ): Promise<{ displayName?: string; avatar?: FriendAvatar }> {
    try {
      const space = await this.space.openOtherSpace(viewerDid, otherDid);
      const item = await getProfile(space, { repo: otherDid });
      if (!item) return {};
      const decoded = decodeProfilePayload(item.value.payload);
      const result: { displayName?: string; avatar?: FriendAvatar } = {};
      if (typeof decoded.displayName === 'string' && decoded.displayName.length > 0) {
        result.displayName = decoded.displayName;
      }
      const avatar = parseAvatarBlob(item.value.avatar);
      if (avatar) result.avatar = avatar;
      return result;
    } catch {
      return {};
    }
  }

  private mergeFriendFields(
    publicIdentity: ResolvedFriendIdentity | undefined,
    spaceProfile?: { displayName?: string; avatar?: FriendAvatar },
  ): Partial<FriendInfo> {
    const displayName = publicIdentity?.displayName ?? spaceProfile?.displayName;
    const avatar = publicIdentity?.avatar ?? spaceProfile?.avatar;
    const handle = publicIdentity?.handle;
    const fields: Partial<FriendInfo> = {};
    if (displayName !== undefined) fields.displayName = displayName;
    if (avatar !== undefined) fields.avatar = { ...avatar };
    if (handle !== undefined) fields.handle = handle;
    return fields;
  }

  async getFriendsState(viewerDid: string): Promise<FriendsState> {
    const nowMs = this.now();
    try {
      await this.reconcileOwnFriendChanges(viewerDid);
    } catch {
      // Continue with whatever can be read; reconciliation retries next sync.
    }
    const incomingAll = await this.listAllInvites(viewerDid, 'incoming');
    const outgoingAll = await this.listAllInvites(viewerDid, 'outgoing');
    const ownHalf = await this.readOwnHalf(viewerDid);
    const candidates = candidateMutualDids(ownHalf, viewerDid);
    const verifiedFriendDids: string[] = [];
    for (const otherDid of candidates) {
      let mutual = false;
      try {
        mutual = (await this.verifyMutual(viewerDid, otherDid)).mutual;
      } catch {
        mutual = false;
      }
      if (mutual) {
        verifiedFriendDids.push(otherDid);
      } else {
        try {
          await this.maybeCleanupOwnHalf(viewerDid, otherDid, nowMs);
        } catch {
          // Best effort; retry next sync.
        }
      }
    }
    const friendSet = new Set(verifiedFriendDids);
    const incomingRows = incomingAll.filter(
      (invite) =>
        (invite.status === 'pending' || invite.status === 'accepting') &&
        invite.inviteeDid === viewerDid &&
        !friendSet.has(invite.inviterDid),
    );
    const outgoingRows = outgoingAll.filter(
      (invite) =>
        invite.inviterDid === viewerDid &&
        (invite.status === 'pending' ||
          invite.status === 'accepting' ||
          invite.status === 'declined') &&
        (!invite.inviteeDid || !friendSet.has(invite.inviteeDid)),
    );
    const allDids = [
      ...new Set([
        ...verifiedFriendDids,
        ...incomingRows.map((invite) => invite.inviterDid),
        ...outgoingRows
          .map((invite) => invite.inviteeDid)
          .filter((value): value is string => Boolean(value)),
      ]),
    ];
    const identities = new Map<string, ResolvedFriendIdentity>();
    for (const did of allDids) {
      identities.set(did, await this.resolvePublicIdentity(did));
    }
    const friendList: FriendInfo[] = [];
    for (const friendDid of verifiedFriendDids) {
      const spaceProfile = await this.readSpaceProfile(viewerDid, friendDid);
      friendList.push({
        did: friendDid,
        ...this.mergeFriendFields(identities.get(friendDid), spaceProfile),
      });
    }
    const inviteFields = (otherDid: string): Partial<FriendInviteInfo> =>
      this.mergeFriendFields(identities.get(otherDid));
    const incoming: FriendInviteInfo[] = incomingRows.map((invite) => ({
      did: invite.inviterDid,
      createdAt: invite.createdAt,
      id: invite.id,
      status: invite.status === 'accepting' ? 'accepting' : 'pending',
      expiresAt: invite.expiresAt,
      ...inviteFields(invite.inviterDid),
    }));
    const outgoing: FriendInviteInfo[] = outgoingRows.map((invite) => {
      const otherDid = invite.inviteeDid ?? '';
      return {
        did: otherDid,
        createdAt: invite.createdAt,
        id: invite.id,
        status:
          invite.status === 'accepting'
            ? 'accepting'
            : invite.status === 'declined'
              ? 'declined'
              : 'pending',
        expiresAt: invite.expiresAt,
        ...inviteFields(otherDid),
      };
    });
    return { friends: friendList, incoming, outgoing };
  }

  // -------------------------------------------------------------------------
  // Friend actions (D34 flows built on invites.ts + own-half ops)
  // -------------------------------------------------------------------------

  private async resolveInviteTarget(handleOrDid: string): Promise<string> {
    const input = handleOrDid.trim().replace(/^@/, '');
    if (/^did:[a-z]+:[a-zA-Z0-9._:%-]+$/i.test(input)) return input;
    if (!HANDLE_RE.test(input)) throw new Error('enter a valid handle or DID');
    let did: string | null;
    try {
      did = await this.identity.resolveHandle(input);
    } catch {
      throw new Error('could not resolve that handle');
    }
    if (!did) throw new Error('could not resolve that handle');
    return did;
  }

  async inviteFriend(viewerDid: string, handleOrDid: string): Promise<InviteResult> {
    const target = await this.resolveInviteTarget(handleOrDid);
    if (target === viewerDid) throw new Error('cannot invite yourself');
    try {
      await this.reconcileOwnFriendChanges(viewerDid);
    } catch {
      // Still attempt the invite.
    }
    try {
      const existing = await this.verifyMutual(viewerDid, target);
      if (existing.mutual) return { status: 'already_mutual', did: target };
    } catch {
      // Verification is advisory here; creation enforces server limits.
    }
    try {
      await this.invites.createInvite({ inviteeDid: target } satisfies InviteCreateInput);
    } catch (error) {
      throw friendActionError(error);
    }
    return { status: 'pending', did: target };
  }

  /**
   * Race-safe accept: claim (short lease) -> write own half -> confirm. On any
   * failure, abort and roll the own half back unless the invite was accepted
   * concurrently. A pending-half marker expiring with the claim lease leaves
   * crash/TTL reconciliation evidence for the next sync.
   */
  async acceptInvite(
    viewerDid: string,
    inviterDid: string,
    options: AcceptInviteOptions = {},
  ): Promise<void> {
    const nowMs = this.now();
    let id = options.inviteId;
    if (!id) {
      if (!inviterDid) throw new Error('invitation not found or already answered');
      const incoming = await this.listAllInvites(viewerDid, 'incoming');
      const found = incoming.find(
        (invite) =>
          invite.inviterDid === inviterDid &&
          invite.inviteeDid === viewerDid &&
          (invite.status === 'pending' || invite.status === 'accepting'),
      );
      if (!found) throw new Error('invitation not found or already answered');
      id = found.id;
    }
    let view: InviteView;
    try {
      const claimInput: InviteRefInput = {
        id,
        ...(options.secret !== undefined ? { secret: options.secret } : {}),
      };
      view = (await this.invites.claimInvite(claimInput)).invite;
    } catch (error) {
      throw friendActionError(error);
    }
    if (view.inviterDid === viewerDid) throw new Error('cannot accept your own invitation');
    if (inviterDid && view.inviterDid !== inviterDid) {
      throw new Error('invitation not found or already answered');
    }
    if (view.status === 'declined') {
      throw new Error('invitation not found or already answered');
    }
    let hadHalf = false;
    let ownWriteStarted = false;
    let confirmed = view.status === 'accepted';
    const inviteExpiresMs = Date.parse(view.expiresAt);
    const acceptedExpiresAt = Number.isFinite(inviteExpiresMs)
      ? inviteExpiresMs
      : nowMs + DEFAULT_INVITE_TTL_MS;
    const claimExpiresMs = view.claimExpiresAt ? Date.parse(view.claimExpiresAt) : NaN;
    const pendingExpiresAt = Number.isFinite(claimExpiresMs)
      ? claimExpiresMs
      : nowMs + DEFAULT_CLAIM_LEASE_MS;
    try {
      try {
        hadHalf = await this.ownHalfHas(viewerDid, view.inviterDid);
      } catch {
        hadHalf = false;
      }
      if (!hadHalf) {
        await this.friendState.markAcceptedPending(viewerDid, view.inviterDid, pendingExpiresAt);
        ownWriteStarted = true;
        await this.addMemberInOwnSpace(viewerDid, view.inviterDid);
      }
      if (!confirmed) {
        await this.invites.confirmInvite({ id: view.id });
        confirmed = true;
      }
      if (!hadHalf) {
        await this.friendState.markAcceptedPending(
          viewerDid,
          view.inviterDid,
          acceptedExpiresAt,
        );
      }
    } catch (error) {
      const acceptedConcurrently = await this.isInviteAcceptedFor(view.id, viewerDid);
      let rolledBack = false;
      if (ownWriteStarted && !acceptedConcurrently) {
        try {
          await this.removeMemberFromOwnSpace(viewerDid, view.inviterDid);
          rolledBack = true;
        } catch {
          // Leave cleanup evidence for the next sync.
        }
      }
      if (rolledBack) {
        await this.friendState.clearAfterOwnHalfRemoved(viewerDid, view.inviterDid);
      }
      if (!confirmed && !acceptedConcurrently) {
        try {
          await this.invites.abortInvite({
            id: view.id,
            ...(options.secret !== undefined ? { secret: options.secret } : {}),
          });
        } catch {
          // Claim may already have expired or been resolved.
        }
      }
      this.invalidateMutualCache(viewerDid, view.inviterDid);
      throw friendActionError(error);
    }
    this.invalidateMutualCache(viewerDid, view.inviterDid);
    try {
      const mutualNow = (await this.verifyMutual(viewerDid, view.inviterDid)).mutual;
      if (!mutualNow) {
        await this.friendState.markAcceptedPending(
          viewerDid,
          view.inviterDid,
          Number.isFinite(inviteExpiresMs) ? inviteExpiresMs : nowMs + DEFAULT_INVITE_TTL_MS,
        );
      }
    } catch {
      // State will be reconciled on the next sync.
    }
  }

  async declineInvite(
    viewerDid: string,
    inviterDid: string,
    inviteId?: string,
  ): Promise<void> {
    let id = inviteId;
    if (!id) {
      const incoming = await this.listAllInvites(viewerDid, 'incoming');
      const found = incoming.find(
        (invite) =>
          invite.inviterDid === inviterDid &&
          invite.inviteeDid === viewerDid &&
          (invite.status === 'pending' || invite.status === 'accepting'),
      );
      if (!found) throw new Error('invitation not found or already answered');
      id = found.id;
    }
    try {
      await this.invites.declineInvite({ id });
    } catch (error) {
      throw friendActionError(error);
    }
  }

  async cancelInvite(
    viewerDid: string,
    inviteeDid: string,
    inviteId?: string,
  ): Promise<void> {
    const outgoing = await this.listAllInvites(viewerDid, 'outgoing');
    const row = inviteId
      ? outgoing.find((invite) => invite.id === inviteId)
      : outgoing.find(
          (invite) =>
            invite.inviteeDid === inviteeDid &&
            (invite.status === 'pending' ||
              invite.status === 'accepting' ||
              invite.status === 'declined'),
        );
    if (!row || row.inviterDid !== viewerDid) {
      throw new Error('invitation not found or already answered');
    }
    try {
      if (row.status === 'declined') {
        await this.invites.ackInvite({ id: row.id });
        return;
      }
      await this.invites.cancelInvite({ id: row.id });
    } catch (error) {
      throw friendActionError(error);
    }
  }

  async unfriend(viewerDid: string, friendDid: string): Promise<void> {
    if (viewerDid === friendDid) throw new Error('not a mutual');
    const hasOwn = await this.ownHalfHas(viewerDid, friendDid).catch(() => false);
    if (!hasOwn) throw new Error('not a mutual');
    await this.removeMemberFromOwnSpace(viewerDid, friendDid);
    this.invalidateMutualCache(viewerDid, friendDid);
    await this.friendState.clearAfterOwnHalfRemoved(viewerDid, friendDid);
  }
}

// ---------------------------------------------------------------------------
// Production space adapter (SpacesService + memberspace manager)
// ---------------------------------------------------------------------------

export interface DeviceFriendsSpaceOptions {
  spacesFor: (did: string) => SpacesService;
}

/**
 * Production adapter for friends.ts: each DID's SpacesService handles its own
 * personal space and credential provider; membership writes go through the
 * memberspace policy manager on the authority's agent.
 */
export function createDeviceFriendsSpaceAdapter(
  options: DeviceFriendsSpaceOptions,
): FriendsSpaceAdapter {
  const openMembershipManager = async (
    viewerDid: string,
    uri: string,
  ): Promise<MemberspacePolicyManager> => {
    const spaces = options.spacesFor(viewerDid);
    const manager = await SpaceManager.open(
      spaces.agent as unknown as AccountAgent,
      uri as never,
      { policies: [MemberspacePolicyManager] },
    );
    if (!(manager instanceof MemberspacePolicyManager)) {
      throw new Error('space memberspace policy is not supported');
    }
    return manager;
  };
  return {
    async ensureOwnSpace(viewerDid: string): Promise<FriendSpaceHandle> {
      const handle = await options.spacesFor(viewerDid).ensureOwnSpace();
      return { uri: handle.uri, space: handle.space };
    },
    async openOwnSpace(viewerDid: string): Promise<FriendSpaceHandle> {
      const spaces = options.spacesFor(viewerDid);
      const uri = ownSpaceUri(viewerDid);
      return { uri, space: spaces.openOwnSpace(uri).space };
    },
    async openOtherSpace(viewerDid: string, ownerDid: string): Promise<SpaceReadClient> {
      const spaces = options.spacesFor(viewerDid);
      return spaces.openOtherSpace(ownSpaceUri(ownerDid)).space;
    },
    async listMembers(viewerDid, uri): Promise<FriendMembershipEntry[]> {
      const manager = await openMembershipManager(viewerDid, uri);
      const members: FriendMembershipEntry[] = [];
      for await (const member of manager.members()) {
        members.push({ did: member.did, read: member.read, write: member.write });
      }
      return members;
    },
    async putMembers(viewerDid, uri, members): Promise<void> {
      const manager = await openMembershipManager(viewerDid, uri);
      await manager.putMembers(
        members.map((member) => ({
          did: member.did as never,
          read: member.read,
          write: member.write,
        })),
      );
    },
    async removeMembers(viewerDid, uri, dids): Promise<void> {
      const manager = await openMembershipManager(viewerDid, uri);
      await manager.removeMembers(dids.map((did) => did as never));
    },
  };
}
