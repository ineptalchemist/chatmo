import { describe, expect, it } from 'vitest';
import { fakeSpaceView } from './fake-space';
import { storyRecordUri } from './space-view';

const alice = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
const bob = 'did:plc:p4n7w3x2q6z5v4b3m2k7r6yf';
const carol = 'did:plc:q3w5e7r9t2y4u6j8k2m4n6p7';
const dave = 'did:plc:y8z2a4b6c8d2e4f6g8h2j4k6';
const fin = 'did:plc:f1i2n3f4i5n6f7i8n9f0i1n2';
const gia = 'did:plc:g1i2a3g4i5a6g7i8a9g0i1a2';
const hugo = 'did:plc:h1u2g3o4h5u6g7o8h9u0g1o2';

describe('fake personal story space methods (D17/D18)', () => {
  it('serves feeds, comments, and friend invitations with fixture data', async () => {
    const feed = await fakeSpaceView.getStoryFeed(bob);
    expect(feed.errors).toEqual([]);
    expect(feed.own).toHaveLength(1);
    expect(feed.own[0]).toMatchObject({
      repo: bob,
      rkey: '3lbc8a1s2d3f',
      text: 'Morning fog over the community garden',
      author: {
        displayName: 'Bob',
        handle: 'bob.test',
        avatar: { cid: 'bafkreice2bokqon6tx72jqknkfoixrkmolucmx5o5wv2rnay7qxjq43wyi', mimeType: 'image/png', size: 74 },
      },
    });
    expect(feed.own[0]?.uri).toBe(storyRecordUri(bob, '3lbc8a1s2d3f'));
    expect(feed.own[0]?.cid).toEqual(expect.any(String));
    expect(feed.mutuals).toHaveLength(6);
    // Newest active mutual story first: Gia (6h old), then Hugo, Erin, Alice,
    // Carol and Fin (oldest).
    expect(feed.mutuals.map((story) => story.author?.displayName)).toEqual([
      'Gia',
      'Hugo',
      'Erin',
      'Alice',
      'Carol',
      'Fin',
    ]);
    expect(feed.mutuals[0]).toMatchObject({
      repo: gia,
      rkey: '3lbc8f4g5h6j',
      text: 'Coffee window opened early today',
      author: { displayName: 'Gia', handle: 'gia.test' },
    });
    expect(feed.mutuals.find((story) => story.repo === hugo)).toMatchObject({
      repo: hugo,
      text: 'Night market lanterns down the lane',
      author: { displayName: 'Hugo' },
    });
    expect(feed.mutuals.find((story) => story.repo === fin)).toMatchObject({
      repo: fin,
      text: 'First frost on the allotment',
      author: { displayName: 'Fin' },
    });
    expect(feed.mutuals.find((story) => story.repo === carol)).toMatchObject({
      repo: carol,
      text: 'Fresh loaves at the corner bakery',
      author: { displayName: 'Carol' },
    });

    const ref = { uri: feed.own[0]!.uri!, cid: feed.own[0]!.cid! };
    const comments = await fakeSpaceView.listStoryComments(bob, ref);
    expect(comments.items.map((c) => c.text)).toEqual([
      'That fog looks magical!',
      'Wish I had seen it before work.',
      'The garden was glowing this morning.',
      'The mist was thick that morning.',
      'Saved me a walk, thanks!',
    ]);
    expect(comments.items.map((c) => c.author?.displayName)).toEqual([
      'Carol',
      'Alice',
      'Erin',
      'Fin',
      'Gia',
    ]);
    expect(comments.items.map((c) => c.author?.handle)).toEqual([
      'carol.test',
      'alice.test',
      'erin.test',
      'fin.test',
      'gia.test',
    ]);

    // Switching to another story's expanded view yields its own comment list.
    const giaStory = feed.mutuals.find((story) => story.repo === gia)!;
    const giaComments = await fakeSpaceView.listStoryComments(bob, {
      uri: giaStory.uri!,
      cid: giaStory.cid!,
    });
    expect(giaComments.items.map((c) => c.text)).toEqual([
      'This is my favourite corner.',
      'Save me a seat next time?',
    ]);
    expect(giaComments.items.map((c) => c.author?.displayName)).toEqual(['Bob', 'Bob']);
    const hugoStory = feed.mutuals.find((story) => story.repo === hugo)!;
    const hugoComments = await fakeSpaceView.listStoryComments(bob, {
      uri: hugoStory.uri!,
      cid: hugoStory.cid!,
    });
    expect(hugoComments.items.map((c) => c.text)).toEqual(['The lanterns look unreal.']);
    const aliceStory = feed.mutuals.find((story) => story.repo === alice)!;
    const aliceComments = await fakeSpaceView.listStoryComments(bob, {
      uri: aliceStory.uri!,
      cid: aliceStory.cid!,
    });
    expect(aliceComments.items.map((c) => c.text)).toEqual(['The crate has seen things.']);

    // Dave is not Bob's mutual.
    await expect(fakeSpaceView.listStoryComments(dave, ref)).rejects.toThrow('not a mutual');

    const created = await fakeSpaceView.createStoryComment(alice, ref, 'Lovely light');
    expect(created.uri).toContain(`${alice}/space.chatmo.storyComment/`);
    const after = await fakeSpaceView.listStoryComments(bob, ref);
    expect(after.items.map((c) => c.text)).toContain('Lovely light');
    const own = await fakeSpaceView.createStoryComment(bob, ref, 'My own note');
    expect(own.uri).toContain(`${bob}/space.chatmo.storyComment/`);
    const ownView = await fakeSpaceView.listStoryComments(bob, ref);
    expect(ownView.items.find((c) => c.text === 'My own note')).toMatchObject({
      repo: bob,
      text: 'My own note',
      author: { displayName: 'Bob' },
    });
    const mutualView = await fakeSpaceView.listStoryComments(alice, ref);
    expect(mutualView.items.map((c) => c.text)).toContain('My own note');
    await expect(fakeSpaceView.createStoryComment(dave, ref, 'outsider')).rejects.toThrow(
      'only mutuals can comment',
    );
    await expect(fakeSpaceView.listStoryComments(dave, ref)).rejects.toThrow('not a mutual');

    const state = await fakeSpaceView.getFriendsState(bob);
    expect(state.friends).toHaveLength(6);
    expect(state.friends.map((f) => f.displayName)).toEqual([
      'Erin',
      'Fin',
      'Gia',
      'Hugo',
      'Alice',
      'Carol',
    ]);
    expect(state.friends.map((f) => f.handle)).toEqual([
      'erin.test',
      'fin.test',
      'gia.test',
      'hugo.test',
      'alice.test',
      'carol.test',
    ]);
    expect(state.friends.find((f) => f.did === alice)?.avatar?.cid).toBe(
      'bafkreif7yeehlme6jmawebx7h5oannf2zor45auq2chewt64ugwcu5piya',
    );
    expect(state.incoming.map((i) => i.did)).toEqual([dave]);
    expect(state.incoming[0]).toMatchObject({ displayName: 'Dave', handle: 'dave.test' });
    expect(state.incoming[0]?.avatar).toBeUndefined();
    expect(state.outgoing).toEqual([]);
    await fakeSpaceView.declineInvite(bob, dave);
    const invited = await fakeSpaceView.inviteFriend(bob, 'dave.test');
    expect(invited).toEqual({ status: 'pending', did: dave });
    const accepted = await fakeSpaceView.inviteFriend(dave, bob);
    expect(accepted).toEqual({ status: 'accepted', did: bob });
    expect((await fakeSpaceView.getFriendsState(bob)).friends.map((f) => f.did)).toContain(dave);
    await fakeSpaceView.unfriend(bob, dave);
    expect((await fakeSpaceView.getFriendsState(bob)).friends.map((f) => f.did)).not.toContain(dave);

    const ownStory = await fakeSpaceView.createOwnStory(
      alice,
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      'image/png',
      'hello',
    );
    expect(ownStory.uri).toContain(`at:space/${alice}/`);
    const aliceFeed = await fakeSpaceView.getStoryFeed(alice);
    expect(aliceFeed.own.map((s) => s.text)).toEqual([
      'hello',
      'Bike repair co-op finished the last crate',
    ]);

    // D35 read-only identity sources: the same fixture profile supplies the
    // profile button/identity header (with initials fallback when no avatar).
    expect(await fakeSpaceView.getMemberProfile(bob)).toMatchObject({
      displayName: 'Bob',
      handle: 'bob.test',
      avatar: { cid: 'bafkreice2bokqon6tx72jqknkfoixrkmolucmx5o5wv2rnay7qxjq43wyi' },
    });
    expect(await fakeSpaceView.getMemberProfile(dave)).toMatchObject({
      displayName: 'Dave',
      handle: 'dave.test',
    });
    expect((await fakeSpaceView.getMemberProfile(dave))?.avatar).toBeUndefined();
    expect(await fakeSpaceView.getMemberProfile('did:plc:not-in-fixture')).toBeNull();
  });
});
