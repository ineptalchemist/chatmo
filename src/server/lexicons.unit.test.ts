import { describe, expect, it } from 'vitest';
import { l, parseCid } from '@atproto/lex';
import { communitySpace, directSpace, home, media, member, message, post, profile, story, storyComment } from './lexicons';

const createdAt = l.currentDatetimeString();
const did = 'did:plc:ewvi7nxzyoun6zhxrhs64oiz';
const cidString = 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku';
const cid = parseCid(cidString);

function makeBlob(mimeType = 'image/png', size = 1234) {
  return { $type: 'blob' as const, ref: cid, mimeType, size };
}

const image = makeBlob();
const postPayload = JSON.stringify({ v: 1, text: 'hello community' });
const emptyPayload = JSON.stringify({ v: 1 });
const strongRef = {
  uri: 'at://did:plc:ewvi7nxzyoun6zhxrhs64oiz/space.chatmo.post/3k2yihcrp6f2c' as l.AtUriString,
  cid: cidString as l.CidString,
};

describe('lexicon validation', () => {
  it('accepts a valid post through $safeParse, $validate and $build', () => {
    const value = { $type: 'space.chatmo.post', createdAt, payload: postPayload };
    expect(post.$safeParse(value).success).toBe(true);
    expect(post.$validate(value)).toEqual(value);

    const built = post.$build({ payload: postPayload, createdAt });
    expect(built.$type).toBe('space.chatmo.post');
    expect(built.payload).toBe(postPayload);
    expect(built.createdAt).toBe(createdAt);
  });

  it('accepts a post reply ref and rejects an incomplete one', () => {
    const value = {
      $type: 'space.chatmo.post',
      createdAt,
      payload: postPayload,
      reply: { root: strongRef, parent: strongRef },
    };
    expect(post.$safeParse(value).success).toBe(true);
    expect(
      post.$safeParse({
        $type: 'space.chatmo.post',
        createdAt,
        payload: postPayload,
        reply: { root: strongRef },
      }).success,
    ).toBe(false);
    expect(
      post.$safeParse({
        $type: 'space.chatmo.post',
        createdAt,
        payload: postPayload,
        reply: { root: { ...strongRef, uri: 'not-an-at-uri' }, parent: strongRef },
      }).success,
    ).toBe(false);
  });

  it('rejects malformed post records', () => {
    expect(post.$safeParse({ $type: 'space.chatmo.post', createdAt }).success).toBe(false);
    expect(post.$safeParse({ $type: 'space.chatmo.post', payload: postPayload }).success).toBe(false);
    expect(
      post.$safeParse({ $type: 'space.chatmo.post', payload: postPayload, createdAt: 'not-a-datetime' })
        .success,
    ).toBe(false);
    expect(
      post.$safeParse({ $type: 'space.chatmo.post', payload: 'x'.repeat(9001), createdAt }).success,
    ).toBe(false);
    expect(
      post.$safeParse({ $type: 'space.chatmo.post', payload: 'é'.repeat(4501), createdAt }).success,
    ).toBe(false);
    expect(
      post.$safeParse({ $type: 'space.chatmo.post', payload: 'é'.repeat(4500), createdAt }).success,
    ).toBe(true);
  });

  it('validates story fields, image mime types and size limits', () => {
    const value = { $type: 'space.chatmo.story', image, createdAt, expiresAt: createdAt, payload: emptyPayload };
    expect(story.$safeParse(value).success).toBe(true);

    for (const mimeType of ['image/jpeg', 'image/png', 'image/webp', 'application/octet-stream']) {
      expect(
        story.$safeParse({
          $type: 'space.chatmo.story',
          image: makeBlob(mimeType, 10485760),
          createdAt,
          expiresAt: createdAt,
          payload: emptyPayload,
        }).success,
      ).toBe(true);
    }

    expect(
      story.$safeParse({ $type: 'space.chatmo.story', image, createdAt, payload: emptyPayload }).success,
    ).toBe(false);
    expect(
      story.$safeParse({ $type: 'space.chatmo.story', image, createdAt, expiresAt: 'yesterday', payload: emptyPayload })
        .success,
    ).toBe(false);
    expect(
      story.$safeParse({
        $type: 'space.chatmo.story',
        image: makeBlob('image/gif'),
        createdAt,
        expiresAt: createdAt,
        payload: emptyPayload,
      }).success,
    ).toBe(false);
    expect(
      story.$safeParse({
        $type: 'space.chatmo.story',
        image: makeBlob('image/png', 10485761),
        createdAt,
        expiresAt: createdAt,
        payload: emptyPayload,
      }).success,
    ).toBe(false);
    expect(
      story.$safeParse({ $type: 'space.chatmo.story', image, createdAt, expiresAt: createdAt, payload: 'x'.repeat(6001) })
        .success,
    ).toBe(false);
  });

  it('validates media, profile and member records', () => {
    expect(
      media.$safeParse({
        $type: 'space.chatmo.media',
        blobs: [image],
        createdAt,
        payload: JSON.stringify({ v: 1, caption: 'a photo', alt: ['a photo'] }),
      }).success,
    ).toBe(true);
    expect(
      media.$safeParse({ $type: 'space.chatmo.media', blobs: [], createdAt, payload: emptyPayload }).success,
    ).toBe(false);
    expect(
      media.$safeParse({
        $type: 'space.chatmo.media',
        blobs: [image, image, image, image, image],
        createdAt,
        payload: emptyPayload,
      }).success,
    ).toBe(false);

    expect(
      profile.$safeParse({
        $type: 'space.chatmo.profile',
        updatedAt: createdAt,
        payload: JSON.stringify({ v: 1, displayName: 'Alice', bio: 'hello' }),
      }).success,
    ).toBe(true);
    expect(
      profile.$safeParse({
        $type: 'space.chatmo.profile',
        updatedAt: createdAt,
        payload: emptyPayload,
        avatar: makeBlob('image/gif'),
      }).success,
    ).toBe(false);

    expect(
      member.$safeParse({ $type: 'space.chatmo.member', subject: did, role: 'admin', addedAt: createdAt }).success,
    ).toBe(true);
    expect(
      member.$safeParse({ $type: 'space.chatmo.member', subject: 'not-a-did', role: 'admin', addedAt: createdAt })
        .success,
    ).toBe(false);
    expect(
      member.$safeParse({ $type: 'space.chatmo.member', subject: did, addedAt: createdAt }).success,
    ).toBe(false);
  });

  it('keeps the community space type and its seven recommended records', () => {
    expect(communitySpace.spaceType).toBe('space.chatmo.community');
    expect(communitySpace.collections.map((c) => c.$type)).toEqual([
      'space.chatmo.post',
      'space.chatmo.story',
      'space.chatmo.media',
      'space.chatmo.profile',
      'space.chatmo.member',
      'space.chatmo.storyComment',
      'space.chatmo.home',
    ]);
  });

  it('validates home record fields, banner/photos blobs and the 12000-byte payload cap', () => {
    const value = { $type: 'space.chatmo.home', updatedAt: createdAt, payload: emptyPayload };
    expect(home.$safeParse(value).success).toBe(true);
    expect(home.$validate(value)).toEqual(value);
    const built = home.$build({ updatedAt: createdAt, payload: emptyPayload });
    expect(built.$type).toBe('space.chatmo.home');
    expect(home.key).toBe('literal:self');

    for (const mimeType of ['image/jpeg', 'image/png', 'image/webp', 'application/octet-stream']) {
      const blob = makeBlob(mimeType, 10485760);
      expect(
        home.$safeParse({
          ...value,
          banner: blob,
          photos: [blob, blob, blob, blob],
        }).success,
      ).toBe(true);
    }

    expect(home.$safeParse({ $type: 'space.chatmo.home', payload: emptyPayload }).success).toBe(false);
    expect(home.$safeParse({ $type: 'space.chatmo.home', updatedAt: createdAt }).success).toBe(false);
    expect(home.$safeParse({ ...value, updatedAt: 'not-a-datetime' }).success).toBe(false);
    expect(home.$safeParse({ ...value, banner: makeBlob('image/gif') }).success).toBe(false);
    expect(home.$safeParse({ ...value, banner: makeBlob('image/png', 10485761) }).success).toBe(false);
    expect(home.$safeParse({ ...value, photos: [image, image, image, image, image] }).success).toBe(false);
    expect(home.$safeParse({ ...value, photos: [makeBlob('image/gif')] }).success).toBe(false);
    expect(home.$safeParse({ ...value, payload: 'x'.repeat(12001) }).success).toBe(false);
    expect(home.$safeParse({ ...value, payload: 'é'.repeat(6001) }).success).toBe(false);
    expect(home.$safeParse({ ...value, payload: 'é'.repeat(6000) }).success).toBe(true);
  });

  it('validates storyComment refs, timestamps, and the 9000-byte payload cap', () => {
    const value = {
      $type: 'space.chatmo.storyComment',
      story: strongRef,
      createdAt,
      expiresAt: createdAt,
      payload: JSON.stringify({ v: 1, text: 'hello' }),
    };
    expect(storyComment.$safeParse(value).success).toBe(true);
    expect(storyComment.$safeParse({ ...value, story: { ...strongRef, uri: 'bad' } }).success).toBe(false);
    expect(storyComment.$safeParse({ ...value, expiresAt: 'nope' }).success).toBe(false);
    expect(storyComment.$safeParse({ ...value, payload: 'x'.repeat(9001) }).success).toBe(false);
  });

  it('keeps the direct space type and its single message collection', () => {
    expect(directSpace.spaceType).toBe('space.chatmo.direct');
    expect(directSpace.collections.map((c) => c.$type)).toEqual(['space.chatmo.message']);
    expect(directSpace.key).toBe('any');
  });

  it('accepts a valid message and rejects missing fields, bad timestamps and overlong payloads', () => {
    const value = { $type: 'space.chatmo.message', createdAt, payload: JSON.stringify({ v: 1, text: 'hi' }) };
    expect(message.$safeParse(value).success).toBe(true);
    expect(message.$validate(value)).toEqual(value);
    const built = message.$build({ createdAt, payload: value.payload });
    expect(built.$type).toBe('space.chatmo.message');
    expect(message.key).toBe('tid');

    expect(message.$safeParse({ $type: 'space.chatmo.message', createdAt }).success).toBe(false);
    expect(message.$safeParse({ $type: 'space.chatmo.message', payload: value.payload }).success).toBe(false);
    expect(message.$safeParse({ ...value, createdAt: 'not-a-datetime' }).success).toBe(false);
    expect(message.$safeParse({ ...value, payload: 'x'.repeat(12001) }).success).toBe(false);
    expect(message.$safeParse({ ...value, payload: 'é'.repeat(6001) }).success).toBe(false);
    expect(message.$safeParse({ ...value, payload: 'é'.repeat(6000) }).success).toBe(true);
  });
});
