// Native story comment listing and creation (D38 slice B). Mirrors the web
// BFF's observable rules in src/server/space.ts: owner or verified mutual only,
// matching target story URI/CID and active expiry, owner-roster commenters,
// comment expiry bounded by the story expiry, malformed payloads skipped,
// opportunistic own-comment cleanup, best-effort profile copy and copied
// story expiry on create. Tests: native/test/data-comments.test.ts.
import {
  decodeProfilePayload,
  decodeStoryCommentPayload,
  encodeProfilePayload,
  encodeStoryCommentPayload,
} from '../../../shared/payload';
import { isFriendMemberRecord, type MemberRecordView } from '../../../shared/mutual-rules';
import { isNotFoundFailure } from './errors';
import {
  STORY_COMMENT_COLLECTION,
  createStoryComment as createStoryCommentRecord,
  deleteStoryComment,
  getProfile,
  getStory,
  listAllMembers,
  listAllStoryComments,
  makeStrongRef,
  putProfile,
  type RecordItem,
  type StoryCommentRecordInput,
  type StoryRecord,
} from './records';
import { ownSpaceUri, type SpaceStore, type SpacesService } from './spaces';
import {
  authorsForRepository,
  isMembershipNotReadyError,
  parseStoryRecordUri,
  recordRkeyFromUri,
  resolveNowMs,
  spaceRecordUri,
  storyRecordUri,
  timeValue,
  toErrorMessage,
  withAuthor,
  type AuthorIdentityLookup,
  type ListError,
  type MutualVerifier,
  type NowInput,
  type PublicProfile,
  type StrongRef,
} from './stories';
import { deleteExpiredStories, isExpiredStory, type ExpirableStoryEntry } from './story-cleanup';

export interface StoryCommentItem {
  repo: string;
  rkey: string;
  storyUri: string;
  text: string;
  createdAt: string;
  expiresAt: string;
  cid?: string;
  author?: PublicProfile;
}

export interface CommentListResult {
  items: StoryCommentItem[];
  errors: ListError[];
}

export interface CommentWriteResult {
  uri: string;
  cid: string;
}

export interface CommentDeps {
  spaces: SpacesService;
  identity: AuthorIdentityLookup;
  mutuals: MutualVerifier;
}

export interface CommentListOptions {
  now?: NowInput;
}

export interface CreateStoryCommentOptions {
  now?: NowInput;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toMemberView(value: unknown): MemberRecordView | null {
  if (!isRecord(value)) return null;
  const subject = value.subject;
  const role = value.role;
  const addedAt = value.addedAt;
  if (typeof subject !== 'string' || subject.length === 0) return null;
  if (typeof role !== 'string') return null;
  if (typeof addedAt !== 'string' || !Number.isFinite(Date.parse(addedAt))) return null;
  return { subject, role, addedAt };
}

async function readOwnerRoster(
  space: SpaceStore,
  ownerDid: string,
): Promise<MemberRecordView[]> {
  const roster: MemberRecordView[] = [];
  for await (const record of listAllMembers(space, { repo: ownerDid })) {
    const view = toMemberView(record.value);
    if (view) roster.push(view);
  }
  return roster;
}

async function ensureProfileInSpace(
  spaces: SpacesService,
  viewerDid: string,
  targetSpace: SpaceStore,
  nowMs: number,
): Promise<void> {
  try {
    const ownSpace = spaces.openOwnSpace(ownSpaceUri(viewerDid)).space;
    const ownProfile = await getProfile(ownSpace, { repo: viewerDid });
    if (!ownProfile) return;
    const value = ownProfile.value as unknown;
    if (!isRecord(value) || typeof value.payload !== 'string') return;
    const decoded = decodeProfilePayload(value.payload);
    const payload = encodeProfilePayload({
      displayName: decoded.displayName,
      ...(decoded.bio !== undefined ? { bio: decoded.bio } : {}),
    });
    await putProfile(targetSpace, {
      updatedAt: new Date(nowMs).toISOString() as never,
      payload,
    });
  } catch {
    /* profile copy is best effort and never fails comment creation */
  }
}

export async function listStoryComments(
  viewerDid: string,
  storyRef: StrongRef,
  deps: CommentDeps,
  options: CommentListOptions = {},
): Promise<CommentListResult> {
  const { owner, rkey } = parseStoryRecordUri(storyRef.uri);
  if (viewerDid !== owner) {
    const check = await deps.mutuals.verifyMutual(viewerDid, owner);
    if (!check || !check.mutual) throw new Error('not a mutual');
  }
  const nowMs = resolveNowMs(options.now);
  const space = deps.spaces.openOwnSpace(ownSpaceUri(owner)).space;

  let target: RecordItem<StoryRecord> | null;
  try {
    target = await getStory(space, rkey, { repo: owner });
  } catch (error) {
    if (isMembershipNotReadyError(error) || isNotFoundFailure(error)) {
      return { items: [], errors: [] };
    }
    throw error;
  }
  if (!target) return { items: [], errors: [] };
  const targetUri = storyRecordUri(owner, rkey);
  if (target.uri !== targetUri) return { items: [], errors: [] };
  if (storyRef.cid && target.cid !== storyRef.cid) return { items: [], errors: [] };

  const targetValue = target.value as unknown;
  const rawTargetExpires = isRecord(targetValue) ? targetValue.expiresAt : undefined;
  const storyExpiresMs = timeValue(rawTargetExpires);
  if (!(storyExpiresMs > nowMs)) return { items: [], errors: [] };
  const storyExpiresAt = rawTargetExpires as string;

  const errors: ListError[] = [];
  let ownerRoster: MemberRecordView[] = [];
  try {
    ownerRoster = await readOwnerRoster(space, owner);
  } catch (error) {
    if (!isMembershipNotReadyError(error)) {
      errors.push({ repo: owner, message: toErrorMessage(error) });
    }
  }
  const commenters = Array.from(
    new Set([owner, ...ownerRoster.filter(isFriendMemberRecord).map((record) => record.subject)]),
  );

  const items: StoryCommentItem[] = [];
  const ownExpired: ExpirableStoryEntry[] = [];
  for (const commenter of commenters) {
    try {
      for await (const record of listAllStoryComments(space, { repo: commenter })) {
        const value = record.value as unknown;
        if (!isRecord(value)) continue;
        if (commenter === viewerDid && isExpiredStory(value.expiresAt, nowMs)) {
          ownExpired.push({ repo: commenter, rkey: record.rkey, expiresAt: value.expiresAt });
          continue;
        }
        const storyRefValue = isRecord(value.story) ? value.story : null;
        if (
          !storyRefValue ||
          storyRefValue.uri !== targetUri ||
          storyRefValue.cid !== target.cid
        ) {
          continue;
        }
        const commentExpiresMs = timeValue(value.expiresAt);
        if (!(commentExpiresMs > nowMs) || commentExpiresMs > storyExpiresMs) continue;
        try {
          if (typeof value.payload !== 'string') continue;
          const payload = decodeStoryCommentPayload(value.payload);
          const createdAt = value.createdAt;
          const expiresAt = value.expiresAt;
          if (typeof createdAt !== 'string' || typeof expiresAt !== 'string') continue;
          items.push({
            repo: commenter,
            rkey: record.rkey,
            storyUri: storyRefValue.uri as string,
            text: payload.text,
            createdAt,
            expiresAt,
            cid: record.cid,
          });
        } catch {
          /* skip malformed comment payloads */
        }
      }
    } catch (error) {
      if (!isMembershipNotReadyError(error)) {
        errors.push({ repo: commenter, message: toErrorMessage(error) });
      }
    }
  }

  if (ownExpired.length > 0) {
    try {
      await deleteExpiredStories({
        entries: ownExpired,
        viewerDid,
        now: nowMs,
        deleteRecord: ({ rkey: expiredRkey }) => deleteStoryComment(space, expiredRkey),
      });
    } catch {
      /* opportunistic cleanup never fails the list */
    }
  }

  const allAuthors = new Map<string, PublicProfile>();
  const commentersWithItems = new Set(items.map((item) => item.repo));
  for (const commenter of commentersWithItems) {
    const authors = await authorsForRepository(space, commenter, deps.identity);
    for (const [key, value] of authors) allAuthors.set(key, value);
  }
  const ordered = items
    .sort(
      (a, b) =>
        timeValue(a.createdAt) - timeValue(b.createdAt) ||
        a.repo.localeCompare(b.repo) ||
        a.rkey.localeCompare(b.rkey),
    )
    .map((item) => withAuthor(item, allAuthors));
  return { items: ordered, errors };
}

export async function createStoryComment(
  viewerDid: string,
  storyRef: StrongRef,
  text: string,
  deps: CommentDeps,
  options: CreateStoryCommentOptions = {},
): Promise<CommentWriteResult> {
  const payload = encodeStoryCommentPayload({ text });
  const { owner, rkey } = parseStoryRecordUri(storyRef.uri);
  if (viewerDid !== owner) {
    const check = await deps.mutuals.verifyMutual(viewerDid, owner);
    if (!check || !check.mutual) {
      throw new Error('only mutuals can comment on this story');
    }
  }
  const nowMs = resolveNowMs(options.now);
  const space = deps.spaces.openOwnSpace(ownSpaceUri(owner)).space;

  let target: RecordItem<StoryRecord> | null;
  try {
    target = await getStory(space, rkey, { repo: owner });
  } catch {
    throw new Error('story not found');
  }
  if (!target) throw new Error('story not found');
  const targetUri = storyRecordUri(owner, rkey);
  if (target.uri !== targetUri) throw new Error('story reference mismatch');
  if (!storyRef.cid || target.cid !== storyRef.cid) {
    throw new Error('story reference mismatch');
  }
  const targetValue = target.value as unknown;
  const rawTargetExpires = isRecord(targetValue) ? targetValue.expiresAt : undefined;
  if (typeof rawTargetExpires !== 'string' || !(timeValue(rawTargetExpires) > nowMs)) {
    throw new Error('story has expired');
  }
  const storyExpiresAt = rawTargetExpires;

  await ensureProfileInSpace(deps.spaces, viewerDid, space, nowMs);

  const record: StoryCommentRecordInput = {
    story: makeStrongRef(targetUri, target.cid),
    createdAt: new Date(nowMs).toISOString() as never,
    expiresAt: storyExpiresAt as never,
    payload,
  };
  const result = await createStoryCommentRecord(space, record);
  const commentRkey = recordRkeyFromUri(result.uri);
  return {
    uri: spaceRecordUri(owner, viewerDid, STORY_COMMENT_COLLECTION, commentRkey),
    cid: result.cid,
  };
}
