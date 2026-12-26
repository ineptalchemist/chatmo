import { describe, expect, it } from 'vitest';
import {
  MEMBER_COLLECTION,
  PROFILE_COLLECTION,
  PROFILE_RKEY,
  STORY_COLLECTION,
  STORY_COMMENT_COLLECTION,
  createMember,
  createStory,
  createStoryComment,
  deleteMember,
  deleteProfile,
  deleteStory,
  deleteStoryComment,
  getMember,
  getProfile,
  getStory,
  getStoryComment,
  listAllStories,
  listMembers,
  listProfiles,
  listStories,
  listStoryComments,
  makeStrongRef,
  parseRecordUri,
  putMember,
  putProfile,
  putStory,
  putStoryComment,
  recordUri,
  rkeyFromUri,
  strongRefFromResult,
  strongRefMatches,
  type MemberRecordInput,
  type ProfileRecordInput,
  type StoryCommentRecordInput,
  type StoryRecordInput,
} from '../src/data/records';
import { FakeSpaceStore } from './fake-space-store';

const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bob';

const blob = {
  $type: 'blob',
  ref: { $link: 'bafyimage' },
  mimeType: 'image/png',
  size: 120,
} as never;

function storyInput(text = 'hello'): StoryRecordInput {
  return {
    image: blob,
    createdAt: '2026-12-25T00:00:00.000Z',
    expiresAt: '2026-12-26T00:00:00.000Z',
    payload: JSON.stringify({ v: 1, text }),
  };
}

function commentInput(uri: string, cid: string): StoryCommentRecordInput {
  return {
    story: makeStrongRef(uri, cid),
    createdAt: '2026-12-25T00:00:00.000Z',
    expiresAt: '2026-12-26T00:00:00.000Z',
    payload: JSON.stringify({ v: 1, text: 'nice' }),
  };
}

describe('record helpers (D38)', () => {
  it('builds and parses record URIs, rkeys and strong refs', () => {
    const uri = recordUri(ALICE, STORY_COLLECTION, '3jzfcijpj2z2a');
    expect(uri).toBe('at://did:plc:alice/space.chatmo.story/3jzfcijpj2z2a');
    expect(parseRecordUri(uri)).toEqual({
      repo: ALICE,
      collection: STORY_COLLECTION,
      rkey: '3jzfcijpj2z2a',
    });
    expect(rkeyFromUri(uri)).toBe('3jzfcijpj2z2a');
    expect(parseRecordUri('https://example.test/nope')).toBeNull();
    expect(rkeyFromUri('at://did:plc:alice/space.chatmo.story')).toBeNull();

    const ref = makeStrongRef(uri, 'bafycid');
    expect(ref).toMatchObject({
      $type: 'com.atproto.repo.strongRef',
      uri,
      cid: 'bafycid',
    });
    expect(strongRefMatches(ref, { uri, cid: 'bafycid' })).toBe(true);
    expect(strongRefMatches(ref, { uri, cid: 'other' })).toBe(false);
    expect(strongRefMatches(null, { uri, cid: 'bafycid' })).toBe(false);
    expect(strongRefFromResult({ uri, cid: 'bafycid' })).toEqual(ref);
  });
});

describe('story records', () => {
  it('creates, gets, lists and deletes stories', async () => {
    const space = new FakeSpaceStore(ALICE);
    const created = await createStory(space, storyInput(), { rkey: '3jzfcijpj2z2a' });
    expect(created.uri).toBe(`at://${ALICE}/${STORY_COLLECTION}/3jzfcijpj2z2a`);
    expect(created.cid).toMatch(/^bafy/);
    expect(space.calls[0]?.method).toBe('create');
    expect((space.calls[0]?.args[0] as { $type: string }).$type).toBe(STORY_COLLECTION);

    const got = await getStory(space, '3jzfcijpj2z2a');
    expect(got).toEqual({
      uri: created.uri,
      cid: created.cid,
      rkey: '3jzfcijpj2z2a',
      value: {
        $type: STORY_COLLECTION,
        image: blob,
        createdAt: '2026-12-25T00:00:00.000Z',
        expiresAt: '2026-12-26T00:00:00.000Z',
        payload: JSON.stringify({ v: 1, text: 'hello' }),
      },
    });

    const listed = await listStories(space);
    expect(listed.records).toHaveLength(1);
    expect(listed.records[0]?.uri).toBe(created.uri);
    expect(listed.records[0]?.cid).toBe(created.cid);

    await deleteStory(space, '3jzfcijpj2z2a');
    expect(await getStory(space, '3jzfcijpj2z2a')).toBeNull();
  });

  it('puts updates, skips invalid records and paginates listAll', async () => {
    const space = new FakeSpaceStore(ALICE);
    space.pageSizeOverride = 2;
    for (let i = 0; i < 5; i += 1) {
      await putStory(space, storyInput(`story-${i}`), `rkey${i}`);
    }
    space.putStored({
      collection: STORY_COLLECTION,
      rkey: 'zzzinvalid',
      cid: 'bafyinvalid',
      value: { $type: STORY_COLLECTION },
      valid: false,
    });
    const firstPage = await listStories(space, { limit: 2 });
    expect(firstPage.records).toHaveLength(2);
    expect(firstPage.cursor).toBeDefined();

    const all = [];
    for await (const item of listAllStories(space, { limit: 2 })) all.push(item);
    expect(all.map((item) => item.rkey)).toEqual(['rkey0', 'rkey1', 'rkey2', 'rkey3', 'rkey4']);
    const updated = await putStory(space, storyInput('updated'), 'rkey0');
    expect(updated.uri).toBe(`at://${ALICE}/${STORY_COLLECTION}/rkey0`);
    expect((await getStory(space, 'rkey0'))?.value.payload).toContain('updated');
  });

  it('reads another repo when repo is passed', async () => {
    const space = new FakeSpaceStore(ALICE);
    space.putStored({
      collection: STORY_COLLECTION,
      rkey: 'abc',
      cid: 'cid-abc',
      value: { $type: STORY_COLLECTION },
      valid: true,
    });
    const listed = await listStories(space, { repo: BOB });
    expect(listed.records[0]?.uri).toBe(`at://${BOB}/${STORY_COLLECTION}/abc`);
    const got = await getStory(space, 'abc', { repo: BOB });
    expect(got?.uri).toBe(`at://${BOB}/${STORY_COLLECTION}/abc`);
    const missing = await getStory(space, 'missing');
    expect(missing).toBeNull();
  });
});

describe('comment, member and profile records', () => {
  it('round-trips storyComment records with strongRefs', async () => {
    const space = new FakeSpaceStore(ALICE);
    const storyUri = recordUri(ALICE, STORY_COLLECTION, 'storykey');
    const created = await createStoryComment(
      space,
      commentInput(storyUri, 'storycid'),
      { rkey: 'commentkey' },
    );
    const got = await getStoryComment(space, 'commentkey');
    expect(got?.cid).toBe(created.cid);
    expect(got?.value.$type).toBe(STORY_COMMENT_COLLECTION);
    expect(strongRefMatches(got?.value.story, { uri: storyUri, cid: 'storycid' })).toBe(true);

    await putStoryComment(space, commentInput(storyUri, 'storycid2'), 'commentkey');
    const updated = await getStoryComment(space, 'commentkey');
    expect(updated?.value.story.cid).toBe('storycid2');
    expect((await listStoryComments(space)).records.map((r) => r.rkey)).toEqual(['commentkey']);
    await deleteStoryComment(space, 'commentkey');
    expect(await getStoryComment(space, 'commentkey')).toBeNull();
  });

  it('round-trips DID-keyed member records', async () => {
    const space = new FakeSpaceStore(ALICE);
    const input: MemberRecordInput = {
      subject: BOB,
      role: 'friend',
      addedAt: '2026-12-25T00:00:00.000Z',
    };
    const created = await putMember(space, input, BOB);
    expect(created.uri).toBe(`at://${ALICE}/${MEMBER_COLLECTION}/${BOB}`);
    const got = await getMember(space, BOB);
    expect(got?.value).toMatchObject({ $type: MEMBER_COLLECTION, subject: BOB, role: 'friend' });
    expect((await listMembers(space)).records).toHaveLength(1);
    await createMember(space, { ...input, subject: 'did:plc:carol' }, { rkey: 'did:plc:carol' });
    expect((await listMembers(space)).records).toHaveLength(2);
    await deleteMember(space, BOB);
    expect(await getMember(space, BOB)).toBeNull();
  });

  it('round-trips the literal self profile record', async () => {
    const space = new FakeSpaceStore(ALICE);
    const input: ProfileRecordInput = {
      updatedAt: '2026-12-25T00:00:00.000Z',
      avatar: blob,
      payload: JSON.stringify({ v: 1, displayName: 'Alice' }),
    };
    const created = await putProfile(space, input);
    expect(created.uri).toBe(`at://${ALICE}/${PROFILE_COLLECTION}/${PROFILE_RKEY}`);
    expect(PROFILE_RKEY).toBe('self');
    const got = await getProfile(space);
    expect(got?.rkey).toBe('self');
    expect(got?.value.$type).toBe(PROFILE_COLLECTION);
    expect((await listProfiles(space)).records).toHaveLength(1);
    await deleteProfile(space);
    expect(await getProfile(space)).toBeNull();
  });
});
