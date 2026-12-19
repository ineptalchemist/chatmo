import { describe, expect, it } from 'vitest';
import { fakeSpaceView } from './fake-space';
import { storyRecordUri } from './space-view';

const alice = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
const bob = 'did:plc:p4n7w3x2q6z5v4b3m2k7r6yf';
const carol = 'did:plc:q3w5e7r9t2y4u6j8k2m4n6p7';
const dave = 'did:plc:y8z2a4b6c8d2e4f6g8h2j4k6';

describe('fake personal story space methods (D17/D18)', () => {
  it('serves feeds, comments, and friend invitations with fixture data', async () => {
    const feed = await fakeSpaceView.getStoryFeed(bob);
    expect(feed.errors).toEqual([]);
    expect(feed.own).toHaveLength(1);
    expect(feed.own[0]).toMatchObject({
      repo: bob,
      rkey: '3lbc8a1s2d3f',
      text: 'Morning fog over the community garden',
      author: { displayName: 'Bob' },
    });
    expect(feed.own[0]?.uri).toBe(storyRecordUri(bob, '3lbc8a1s2d3f'));
    expect(feed.own[0]?.cid).toEqual(expect.any(String));
    expect(feed.mutuals).toHaveLength(1);
    expect(feed.mutuals[0]).toMatchObject({
      repo: carol,
      text: 'Fresh loaves at the corner bakery',
      author: { displayName: 'Carol' },
    });

    const ref = { uri: feed.own[0]!.uri!, cid: feed.own[0]!.cid! };
    const comments = await fakeSpaceView.listStoryComments(bob, ref);
    expect(comments.items.map((c) => c.text)).toEqual([
      'That fog looks magical!',
      'Wish I had seen it before work.',
    ]);
    expect(comments.items.map((c) => c.author?.displayName)).toEqual(['Carol', 'Alice']);
    // Dave is not Bob's mutual.
    await expect(fakeSpaceView.listStoryComments(dave, ref)).rejects.toThrow('not a mutual');

    const created = await fakeSpaceView.createStoryComment(alice, ref, 'Lovely light');
    expect(created.uri).toContain(`${alice}/com.yapchat.storyComment/`);
    const after = await fakeSpaceView.listStoryComments(bob, ref);
    expect(after.items.map((c) => c.text)).toContain('Lovely light');
    await expect(fakeSpaceView.createStoryComment(bob, ref, 'own')).rejects.toThrow(
      'cannot comment on your own story',
    );
    await expect(fakeSpaceView.createStoryComment(dave, ref, 'outsider')).rejects.toThrow(
      'only mutuals can comment',
    );

    const state = await fakeSpaceView.getFriendsState(bob);
    expect(state.friends.map((f) => f.displayName)).toEqual(['Alice', 'Carol']);
    expect(state.incoming.map((i) => i.did)).toEqual([dave]);
    expect(state.outgoing).toEqual([]);
    await fakeSpaceView.declineInvite(bob, dave);
    const invited = await fakeSpaceView.inviteFriend(bob, 'dave.test');
    expect(invited).toEqual({ status: 'pending', did: dave });
    const accepted = await fakeSpaceView.inviteFriend(dave, bob);
    expect(accepted).toEqual({ status: 'accepted', did: bob });
    expect((await fakeSpaceView.getFriendsState(bob)).friends.map((f) => f.did)).toContain(dave);
    await fakeSpaceView.unfriend(bob, dave);
    expect((await fakeSpaceView.getFriendsState(bob)).friends.map((f) => f.did)).not.toContain(dave);

    const ownStory = await fakeSpaceView.createOwnStory(alice, new Uint8Array([1, 2, 3]), 'image/png', 'hello');
    expect(ownStory.uri).toContain(`at:space/${alice}/`);
    const aliceFeed = await fakeSpaceView.getStoryFeed(alice);
    expect(aliceFeed.own.map((s) => s.text)).toEqual(['hello']);
  });
});
