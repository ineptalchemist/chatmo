// Typed record reads/writes for the community space collections (D38):
// space.chatmo.story, storyComment, member, profile. Pure helpers only (put/
// create/delete/list/get, rkey/CID/strongRef helpers); feature rules (feed
// verification, D32 replay, friend halves, expiry) belong to slices B/C.
// Records are built with the generated lexicons in src/lexicons (D14/D29).
// Tests: native/test/data-records.test.ts.
import * as StoryLex from '../../../src/lexicons/space/chatmo/story';
import * as StoryCommentLex from '../../../src/lexicons/space/chatmo/storyComment';
import * as MemberLex from '../../../src/lexicons/space/chatmo/member';
import * as ProfileLex from '../../../src/lexicons/space/chatmo/profile';
import * as StrongRefLex from '../../../src/lexicons/com/atproto/repo/strongRef';
import { isNotFoundFailure } from './errors';
import type { SpaceReadClient, SpaceStore } from './spaces';

export type StoryRecord = StoryLex.Main;
export type StoryRecordInput = Omit<StoryLex.Main, '$type'>;
export type StoryCommentRecord = StoryCommentLex.Main;
export type StoryCommentRecordInput = Omit<StoryCommentLex.Main, '$type'>;
export type MemberRecord = MemberLex.Main;
export type MemberRecordInput = Omit<MemberLex.Main, '$type'>;
export type ProfileRecord = ProfileLex.Main;
export type ProfileRecordInput = Omit<ProfileLex.Main, '$type'>;
export type StrongRefRecord = StrongRefLex.Main;

export const STORY_COLLECTION = StoryLex.$nsid;
export const STORY_COMMENT_COLLECTION = StoryCommentLex.$nsid;
export const MEMBER_COLLECTION = MemberLex.$nsid;
export const PROFILE_COLLECTION = ProfileLex.$nsid;
export const PROFILE_RKEY = 'self';

export interface RecordItem<T> {
  uri: string;
  cid: string;
  rkey: string;
  value: T;
}

export interface RecordWriteResult {
  uri: string;
  cid: string;
}

export interface ListedRecords<T> {
  records: RecordItem<T>[];
  cursor?: string;
}

export interface RecordListOptions {
  repo?: string;
  limit?: number;
  cursor?: string;
  signal?: AbortSignal;
}

export interface RecordGetOptions {
  repo?: string;
  signal?: AbortSignal;
}

export interface WriteRecordOptions {
  rkey?: string;
  validate?: boolean;
  signal?: AbortSignal;
}

// ---------------------------------------------------------------------------
// Record keys, URIs and strongRefs
// ---------------------------------------------------------------------------

export function recordUri(repoDid: string, collection: string, rkey: string): string {
  return `at://${repoDid}/${collection}/${rkey}`;
}

export function parseRecordUri(
  uri: string,
): { repo: string; collection: string; rkey: string } | null {
  if (typeof uri !== 'string') return null;
  const match = /^at:\/\/([^/]+)\/([^/]+)\/([^/?#]+)$/.exec(uri);
  if (!match) return null;
  const [, repo, collection, rkey] = match;
  if (!repo || !collection || !rkey) return null;
  return { repo, collection, rkey };
}

export function rkeyFromUri(uri: string): string | null {
  return parseRecordUri(uri)?.rkey ?? null;
}

export function makeStrongRef(uri: string, cid: string): StrongRefRecord {
  return StrongRefLex.$build({ uri, cid } as never) as StrongRefRecord;
}

export function strongRefFromResult(result: RecordWriteResult): StrongRefRecord {
  return makeStrongRef(result.uri, result.cid);
}

export function strongRefMatches(
  ref: { uri?: unknown; cid?: unknown } | null | undefined,
  target: { uri: string; cid: string },
): boolean {
  return Boolean(
    ref &&
      typeof ref.uri === 'string' &&
      typeof ref.cid === 'string' &&
      ref.uri === target.uri &&
      ref.cid === target.cid,
  );
}

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

function resolveRepo(space: SpaceReadClient, repo: string | undefined): string {
  const did = repo ?? space.did;
  if (typeof did !== 'string' || did.length === 0) {
    throw new TypeError('A repo DID is required (pass options.repo or use a space with a DID)');
  }
  return did;
}

function listedItem<T>(
  did: string,
  collection: string,
  raw: { rkey: string; cid: string; valid?: boolean; value?: unknown },
): RecordItem<T> | null {
  if (raw.valid === false || raw.value === undefined) return null;
  return {
    uri: recordUri(did, collection, raw.rkey),
    cid: raw.cid,
    rkey: raw.rkey,
    value: raw.value as T,
  };
}

async function listTyped<T>(
  space: SpaceReadClient,
  collection: string,
  options: RecordListOptions = {},
): Promise<ListedRecords<T>> {
  const did = resolveRepo(space, options.repo);
  const page = await space.list(collection, {
    repo: did,
    ...(options.limit !== undefined ? { limit: options.limit } : {}),
    ...(options.cursor ? { cursor: options.cursor } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
  const records: RecordItem<T>[] = [];
  for (const raw of page.records ?? []) {
    if (raw.collection && raw.collection !== collection) continue;
    const item = listedItem<T>(did, collection, raw);
    if (item) records.push(item);
  }
  return { records, ...(page.cursor ? { cursor: page.cursor } : {}) };
}

async function* listAllTyped<T>(
  space: SpaceReadClient,
  collection: string,
  options: Omit<RecordListOptions, 'cursor'> = {},
): AsyncGenerator<RecordItem<T>> {
  let cursor: string | undefined;
  const seenCursors = new Set<string>();
  for (;;) {
    const page = await listTyped<T>(space, collection, {
      ...options,
      ...(cursor ? { cursor } : {}),
    });
    for (const record of page.records) yield record;
    cursor = page.cursor;
    if (!cursor || seenCursors.has(cursor)) return;
    seenCursors.add(cursor);
  }
}

async function getTyped<T>(
  space: SpaceReadClient,
  collection: string,
  rkey: string,
  options: RecordGetOptions = {},
): Promise<RecordItem<T> | null> {
  try {
    const result = await space.get(collection, {
      rkey,
      ...(options.repo ? { repo: options.repo } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
    const did = options.repo ?? space.did ?? '';
    const uri = typeof result.uri === 'string' && result.uri.length > 0
      ? result.uri
      : recordUri(did, collection, rkey);
    return { uri, cid: result.cid, rkey, value: result.value as T };
  } catch (error) {
    if (isNotFoundFailure(error)) return null;
    throw error;
  }
}

function writeResult(result: RecordWriteResult): RecordWriteResult {
  return { uri: result.uri, cid: result.cid };
}

function writeOptions(options: WriteRecordOptions, rkey?: string): WriteRecordOptions {
  const out: WriteRecordOptions = {};
  if (rkey !== undefined) out.rkey = rkey;
  if (options.validate !== undefined) out.validate = options.validate;
  if (options.signal) out.signal = options.signal;
  return out;
}

// ---------------------------------------------------------------------------
// space.chatmo.story
// ---------------------------------------------------------------------------

export async function createStory(
  space: SpaceStore,
  record: StoryRecordInput,
  options: WriteRecordOptions = {},
): Promise<RecordWriteResult> {
  const built = StoryLex.$build(record);
  const result = await space.create(built, writeOptions(options, options.rkey));
  return writeResult(result);
}

export async function putStory(
  space: SpaceStore,
  record: StoryRecordInput,
  rkey: string,
  options: Omit<WriteRecordOptions, 'rkey'> = {},
): Promise<RecordWriteResult> {
  const built = StoryLex.$build(record);
  return writeResult(await space.put(built, writeOptions(options, rkey)));
}

export function getStory(
  space: SpaceReadClient,
  rkey: string,
  options: RecordGetOptions = {},
): Promise<RecordItem<StoryRecord> | null> {
  return getTyped<StoryRecord>(space, STORY_COLLECTION, rkey, options);
}

export function listStories(
  space: SpaceReadClient,
  options: RecordListOptions = {},
): Promise<ListedRecords<StoryRecord>> {
  return listTyped<StoryRecord>(space, STORY_COLLECTION, options);
}

export function listAllStories(
  space: SpaceReadClient,
  options: Omit<RecordListOptions, 'cursor'> = {},
): AsyncGenerator<RecordItem<StoryRecord>> {
  return listAllTyped<StoryRecord>(space, STORY_COLLECTION, options);
}

export async function deleteStory(
  space: SpaceStore,
  rkey: string,
  options: { signal?: AbortSignal } = {},
): Promise<void> {
  await space.delete(STORY_COLLECTION, {
    rkey,
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

// ---------------------------------------------------------------------------
// space.chatmo.storyComment
// ---------------------------------------------------------------------------

export async function createStoryComment(
  space: SpaceStore,
  record: StoryCommentRecordInput,
  options: WriteRecordOptions = {},
): Promise<RecordWriteResult> {
  const built = StoryCommentLex.$build(record);
  const result = await space.create(built, writeOptions(options, options.rkey));
  return writeResult(result);
}

export async function putStoryComment(
  space: SpaceStore,
  record: StoryCommentRecordInput,
  rkey: string,
  options: Omit<WriteRecordOptions, 'rkey'> = {},
): Promise<RecordWriteResult> {
  const built = StoryCommentLex.$build(record);
  return writeResult(await space.put(built, writeOptions(options, rkey)));
}

export function getStoryComment(
  space: SpaceReadClient,
  rkey: string,
  options: RecordGetOptions = {},
): Promise<RecordItem<StoryCommentRecord> | null> {
  return getTyped<StoryCommentRecord>(space, STORY_COMMENT_COLLECTION, rkey, options);
}

export function listStoryComments(
  space: SpaceReadClient,
  options: RecordListOptions = {},
): Promise<ListedRecords<StoryCommentRecord>> {
  return listTyped<StoryCommentRecord>(space, STORY_COMMENT_COLLECTION, options);
}

export function listAllStoryComments(
  space: SpaceReadClient,
  options: Omit<RecordListOptions, 'cursor'> = {},
): AsyncGenerator<RecordItem<StoryCommentRecord>> {
  return listAllTyped<StoryCommentRecord>(space, STORY_COMMENT_COLLECTION, options);
}

export async function deleteStoryComment(
  space: SpaceStore,
  rkey: string,
  options: { signal?: AbortSignal } = {},
): Promise<void> {
  await space.delete(STORY_COMMENT_COLLECTION, {
    rkey,
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

// ---------------------------------------------------------------------------
// space.chatmo.member
// ---------------------------------------------------------------------------

export async function createMember(
  space: SpaceStore,
  record: MemberRecordInput,
  options: WriteRecordOptions = {},
): Promise<RecordWriteResult> {
  const built = MemberLex.$build(record);
  const result = await space.create(built, writeOptions(options, options.rkey));
  return writeResult(result);
}

export async function putMember(
  space: SpaceStore,
  record: MemberRecordInput,
  rkey: string,
  options: Omit<WriteRecordOptions, 'rkey'> = {},
): Promise<RecordWriteResult> {
  const built = MemberLex.$build(record);
  return writeResult(await space.put(built, writeOptions(options, rkey)));
}

export function getMember(
  space: SpaceReadClient,
  rkey: string,
  options: RecordGetOptions = {},
): Promise<RecordItem<MemberRecord> | null> {
  return getTyped<MemberRecord>(space, MEMBER_COLLECTION, rkey, options);
}

export function listMembers(
  space: SpaceReadClient,
  options: RecordListOptions = {},
): Promise<ListedRecords<MemberRecord>> {
  return listTyped<MemberRecord>(space, MEMBER_COLLECTION, options);
}

export function listAllMembers(
  space: SpaceReadClient,
  options: Omit<RecordListOptions, 'cursor'> = {},
): AsyncGenerator<RecordItem<MemberRecord>> {
  return listAllTyped<MemberRecord>(space, MEMBER_COLLECTION, options);
}

export async function deleteMember(
  space: SpaceStore,
  rkey: string,
  options: { signal?: AbortSignal } = {},
): Promise<void> {
  await space.delete(MEMBER_COLLECTION, {
    rkey,
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

// ---------------------------------------------------------------------------
// space.chatmo.profile (literal self key)
// ---------------------------------------------------------------------------

export async function putProfile(
  space: SpaceStore,
  record: ProfileRecordInput,
  options: Omit<WriteRecordOptions, 'rkey'> = {},
): Promise<RecordWriteResult> {
  const built = ProfileLex.$build(record);
  return writeResult(await space.put(built, writeOptions(options, PROFILE_RKEY)));
}

export function getProfile(
  space: SpaceReadClient,
  options: RecordGetOptions = {},
): Promise<RecordItem<ProfileRecord> | null> {
  return getTyped<ProfileRecord>(space, PROFILE_COLLECTION, PROFILE_RKEY, options);
}

export function listProfiles(
  space: SpaceReadClient,
  options: RecordListOptions = {},
): Promise<ListedRecords<ProfileRecord>> {
  return listTyped<ProfileRecord>(space, PROFILE_COLLECTION, options);
}

export async function deleteProfile(
  space: SpaceStore,
  options: { signal?: AbortSignal } = {},
): Promise<void> {
  await space.delete(PROFILE_COLLECTION, {
    rkey: PROFILE_RKEY,
    ...(options.signal ? { signal: options.signal } : {}),
  });
}
