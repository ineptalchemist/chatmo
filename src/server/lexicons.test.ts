import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { l, parseCid } from '@atproto/lex';
import { post, story, media, profile, home, member, communitySpace, directSpace, message, storyComment, inviteCreate, inviteList, inviteClaim, inviteConfirm, inviteAbort, inviteDecline, inviteCancel, inviteAck } from './lexicons.ts';

const createdAt = l.currentDatetimeString();
const did = 'did:plc:ewvi7nxzyoun6zhxrhs64oiz';
const cidString = 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku';
const cid = parseCid(cidString);

function makeBlob(mimeType = 'image/png', size = 1234) {
  return {
    $type: 'blob' as const,
    ref: cid,
    mimeType,
    size,
  };
}

const image = makeBlob();
const emptyPayload = JSON.stringify({ v: 1 });
const postPayload = JSON.stringify({ v: 1, text: 'hello community' });

const strongRef = {
  uri: 'at://did:plc:ewvi7nxzyoun6zhxrhs64oiz/space.chatmo.post/3k2yihcrp6f2c' as l.AtUriString,
  cid: cidString as l.CidString,
};

function assertRejected(
  schema: { $safeParse(value: unknown): { success: boolean } },
  value: unknown,
  label: string,
) {
  const result = schema.$safeParse(value);
  assert.equal(result.success, false, label);
}

test('valid post passes $safeParse, $validate, and $build', () => {
  const value = { $type: 'space.chatmo.post', createdAt, payload: postPayload };

  const parsed = post.$safeParse(value);
  assert.equal(parsed.success, true);

  assert.equal(post.$validate(value), value);

  const built = post.$build({ payload: postPayload, createdAt });
  assert.equal(built.$type, 'space.chatmo.post');
  assert.equal(built.payload, postPayload);
  assert.equal(built.createdAt, createdAt);
});

test('post accepts an optional reply ref with root and parent', () => {
  const value = {
    $type: 'space.chatmo.post',
    createdAt,
    payload: postPayload,
    reply: { root: strongRef, parent: strongRef },
  };
  assert.equal(post.$safeParse(value).success, true);

  const built = post.$build({
    payload: postPayload,
    createdAt,
    reply: { root: strongRef, parent: strongRef },
  });
  assert.deepEqual(built.reply, { root: strongRef, parent: strongRef });
});

test('invalid post records are rejected', () => {
  assertRejected(post, { $type: 'space.chatmo.post', createdAt }, 'missing payload');
  assertRejected(post, { $type: 'space.chatmo.post', payload: postPayload }, 'missing createdAt');
  assertRejected(
    post,
    { $type: 'space.chatmo.post', payload: 'x'.repeat(9001), createdAt },
    'payload exceeds 9000 bytes',
  );
  assertRejected(
    post,
    { $type: 'space.chatmo.post', payload: 'é'.repeat(4501), createdAt },
    'payload maxLength counts UTF-8 bytes',
  );
  assertRejected(
    post,
    { $type: 'space.chatmo.post', payload: postPayload, createdAt: 'not-a-datetime' },
    'bad createdAt format',
  );
  assertRejected(
    post,
    {
      $type: 'space.chatmo.post',
      payload: postPayload,
      createdAt,
      reply: { root: strongRef },
    },
    'reply missing parent',
  );
  assertRejected(
    post,
    {
      $type: 'space.chatmo.post',
      payload: postPayload,
      createdAt,
      reply: { parent: strongRef },
    },
    'reply missing root',
  );
  assertRejected(
    post,
    {
      $type: 'space.chatmo.post',
      payload: postPayload,
      createdAt,
      reply: { root: { ...strongRef, uri: 'not-an-at-uri' }, parent: strongRef },
    },
    'reply root url is not an at-uri',
  );
});

test('post payload accepts exactly 9000 UTF-8 bytes', () => {
  const value = { $type: 'space.chatmo.post', createdAt, payload: 'é'.repeat(4500) };
  assert.equal(post.$safeParse(value).success, true);
});

test('valid story passes $safeParse, $validate, and $build', () => {
  const value = { $type: 'space.chatmo.story', image, createdAt, expiresAt: createdAt, payload: emptyPayload };

  const parsed = story.$safeParse(value);
  assert.equal(parsed.success, true);
  assert.equal(story.$validate(value), value);

  const built = story.$build({
    image,
    createdAt,
    expiresAt: createdAt,
    payload: JSON.stringify({ v: 1, text: 'a caption' }),
  });
  assert.equal(built.$type, 'space.chatmo.story');
  assert.equal(built.payload, JSON.stringify({ v: 1, text: 'a caption' }));
});

test('story accepts each configured image mime type and the max size', () => {
  for (const mimeType of ['image/jpeg', 'image/png', 'image/webp', 'application/octet-stream']) {
    const value = {
      $type: 'space.chatmo.story',
      image: makeBlob(mimeType, 10485760),
      createdAt,
      expiresAt: createdAt,
      payload: emptyPayload,
    };
    assert.equal(story.$safeParse(value).success, true, `accepts ${mimeType}`);
  }
});

test('invalid story records are rejected', () => {
  assertRejected(
    story,
    { $type: 'space.chatmo.story', createdAt, expiresAt: createdAt, payload: emptyPayload },
    'missing image',
  );
  assertRejected(
    story,
    { $type: 'space.chatmo.story', image, expiresAt: createdAt, payload: emptyPayload },
    'missing createdAt',
  );
  assertRejected(
    story,
    { $type: 'space.chatmo.story', image, createdAt, payload: emptyPayload },
    'missing expiresAt',
  );
  assertRejected(
    story,
    { $type: 'space.chatmo.story', image, createdAt, expiresAt: createdAt },
    'missing payload',
  );
  assertRejected(
    story,
    { $type: 'space.chatmo.story', image, createdAt, expiresAt: 'yesterday', payload: emptyPayload },
    'bad expiresAt format',
  );
  assertRejected(
    story,
    { $type: 'space.chatmo.story', image: makeBlob('image/gif'), createdAt, expiresAt: createdAt, payload: emptyPayload },
    'unsupported image mime type',
  );
  assertRejected(
    story,
    { $type: 'space.chatmo.story', image: makeBlob('image/png', 10485761), createdAt, expiresAt: createdAt, payload: emptyPayload },
    'image exceeds 10 MiB',
  );
  assertRejected(
    story,
    { $type: 'space.chatmo.story', image, createdAt, expiresAt: createdAt, payload: 'x'.repeat(6001) },
    'payload exceeds 6000 bytes',
  );
  assertRejected(
    story,
    { $type: 'space.chatmo.post', image, createdAt, expiresAt: createdAt, payload: emptyPayload },
    'wrong $type',
  );
});

test('story payload accepts exactly 6000 bytes', () => {
  const value = {
    $type: 'space.chatmo.story',
    image,
    createdAt,
    expiresAt: createdAt,
    payload: 'é'.repeat(3000),
  };
  assert.equal(story.$safeParse(value).success, true);
});

test('valid media passes $safeParse, $validate, and $build', () => {
  const value = {
    $type: 'space.chatmo.media',
    blobs: [image],
    createdAt,
    payload: JSON.stringify({ v: 1, caption: 'a photo', alt: ['a photo'] }),
  };

  const parsed = media.$safeParse(value);
  assert.equal(parsed.success, true);
  assert.equal(media.$validate(value), value);

  const built = media.$build({
    blobs: [image, makeBlob('image/jpeg'), makeBlob('image/webp'), makeBlob('application/octet-stream')],
    createdAt,
    payload: emptyPayload,
  });
  assert.equal(built.$type, 'space.chatmo.media');
  assert.equal(built.blobs.length, 4);
  assert.equal(media.key, 'tid');
});

test('invalid media records are rejected', () => {
  assertRejected(
    media,
    { $type: 'space.chatmo.media', createdAt, payload: emptyPayload },
    'missing blobs',
  );
  assertRejected(
    media,
    { $type: 'space.chatmo.media', blobs: [image], payload: emptyPayload },
    'missing createdAt',
  );
  assertRejected(
    media,
    { $type: 'space.chatmo.media', blobs: [image], createdAt },
    'missing payload',
  );
  assertRejected(
    media,
    { $type: 'space.chatmo.media', blobs: [], createdAt, payload: emptyPayload },
    'blobs minLength 1',
  );
  assertRejected(
    media,
    { $type: 'space.chatmo.media', blobs: [image, image, image, image, image], createdAt, payload: emptyPayload },
    'blobs maxLength 4',
  );
  assertRejected(
    media,
    { $type: 'space.chatmo.media', blobs: [makeBlob('image/gif')], createdAt, payload: emptyPayload },
    'unsupported blob mime type',
  );
  assertRejected(
    media,
    { $type: 'space.chatmo.media', blobs: [makeBlob('image/png', 10485761)], createdAt, payload: emptyPayload },
    'blob exceeds 10 MiB',
  );
  assertRejected(
    media,
    { $type: 'space.chatmo.media', blobs: [image], createdAt, payload: 'x'.repeat(20001) },
    'payload exceeds 20000 bytes',
  );
});

test('valid profile passes $safeParse, $validate, and $build', () => {
  const payload = JSON.stringify({ v: 1, displayName: 'Alice', bio: 'hello' });
  const value = { $type: 'space.chatmo.profile', updatedAt: createdAt, payload };

  const parsed = profile.$safeParse(value);
  assert.equal(parsed.success, true);
  assert.equal(profile.$validate(value), value);

  const built = profile.$build({ updatedAt: createdAt, payload, avatar: image });
  assert.equal(built.$type, 'space.chatmo.profile');
  assert.equal(built.avatar?.mimeType, 'image/png');
  assert.equal(profile.key, 'literal:self');

  const withoutAvatar = profile.$build({ updatedAt: createdAt, payload });
  assert.equal(withoutAvatar.avatar, undefined);
});

test('invalid profile records are rejected', () => {
  assertRejected(
    profile,
    { $type: 'space.chatmo.profile', payload: emptyPayload },
    'missing updatedAt',
  );
  assertRejected(
    profile,
    { $type: 'space.chatmo.profile', updatedAt: createdAt },
    'missing payload',
  );
  assertRejected(
    profile,
    { $type: 'space.chatmo.profile', updatedAt: 'never', payload: emptyPayload },
    'bad updatedAt format',
  );
  assertRejected(
    profile,
    { $type: 'space.chatmo.profile', updatedAt: createdAt, payload: emptyPayload, avatar: makeBlob('image/gif') },
    'unsupported avatar mime type',
  );
  assertRejected(
    profile,
    { $type: 'space.chatmo.profile', updatedAt: createdAt, payload: emptyPayload, avatar: makeBlob('image/png', 2097153) },
    'avatar exceeds 2 MiB',
  );
  assertRejected(
    profile,
    { $type: 'space.chatmo.profile', updatedAt: createdAt, payload: 'x'.repeat(6001) },
    'payload exceeds 6000 bytes',
  );
});

test('profile accepts the avatar max size and octet-stream', () => {
  for (const mimeType of ['image/jpeg', 'image/png', 'image/webp', 'application/octet-stream']) {
    const value = {
      $type: 'space.chatmo.profile',
      updatedAt: createdAt,
      payload: emptyPayload,
      avatar: makeBlob(mimeType, 2097152),
    };
    assert.equal(profile.$safeParse(value).success, true, `accepts ${mimeType} avatar`);
  }
});

test('valid home passes $safeParse, $validate, and $build', () => {
  const payload = JSON.stringify({ v: 1, theme: 'chatmo', headline: 'Welcome' });
  const value = {
    $type: 'space.chatmo.home',
    updatedAt: createdAt,
    payload,
    banner: image,
    photos: [image, makeBlob('image/jpeg')],
  };

  const parsed = home.$safeParse(value);
  assert.equal(parsed.success, true);
  assert.equal(home.$validate(value), value);

  const built = home.$build({ updatedAt: createdAt, payload });
  assert.equal(built.$type, 'space.chatmo.home');
  assert.equal(built.updatedAt, createdAt);
  assert.equal(built.payload, payload);
  assert.equal(built.banner, undefined);
  assert.equal(built.photos, undefined);
  assert.equal(home.key, 'literal:self');
});

test('home accepts each configured blob mime type, four photos and the max size', () => {
  for (const mimeType of ['image/jpeg', 'image/png', 'image/webp', 'application/octet-stream']) {
    const blob = makeBlob(mimeType, 10485760);
    const value = {
      $type: 'space.chatmo.home',
      updatedAt: createdAt,
      payload: emptyPayload,
      banner: blob,
      photos: [blob, blob, blob, blob],
    };
    assert.equal(home.$safeParse(value).success, true, `accepts ${mimeType}`);
  }
});

test('invalid home records are rejected', () => {
  const base = { $type: 'space.chatmo.home', updatedAt: createdAt, payload: emptyPayload };
  assertRejected(home, { $type: 'space.chatmo.home', payload: emptyPayload }, 'missing updatedAt');
  assertRejected(home, { $type: 'space.chatmo.home', updatedAt: createdAt }, 'missing payload');
  assertRejected(home, { ...base, updatedAt: 'never' }, 'bad updatedAt format');
  assertRejected(home, { ...base, banner: makeBlob('image/gif') }, 'unsupported banner mime type');
  assertRejected(home, { ...base, banner: makeBlob('image/png', 10485761) }, 'banner exceeds 10 MiB');
  assertRejected(
    home,
    { ...base, photos: [image, image, image, image, image] },
    'photos maxLength 4',
  );
  assertRejected(home, { ...base, photos: [makeBlob('image/gif')] }, 'unsupported photo mime type');
  assertRejected(
    home,
    { ...base, photos: [makeBlob('image/png', 10485761)] },
    'photo exceeds 10 MiB',
  );
  assertRejected(home, { ...base, payload: 'x'.repeat(12001) }, 'payload exceeds 12000 bytes');
  assertRejected(home, { ...base, payload: 'é'.repeat(6001) }, 'payload maxLength counts UTF-8 bytes');
  assert.equal(
    home.$safeParse({ ...base, payload: 'é'.repeat(6000) }).success,
    true,
    'payload accepts exactly 12000 UTF-8 bytes',
  );
});

test('valid member passes $safeParse, $validate, and $build', () => {
  const value = { $type: 'space.chatmo.member', subject: did, role: 'admin', addedAt: createdAt };

  const parsed = member.$safeParse(value);
  assert.equal(parsed.success, true);
  assert.equal(member.$validate(value), value);

  const built = member.$build({ subject: did as l.DidString, role: 'admin', addedAt: createdAt });
  assert.equal(built.$type, 'space.chatmo.member');
});

test('invalid member records are rejected', () => {
  assertRejected(
    member,
    { $type: 'space.chatmo.member', role: 'admin', addedAt: createdAt },
    'missing subject',
  );
  assertRejected(
    member,
    { $type: 'space.chatmo.member', subject: did, addedAt: createdAt },
    'missing role',
  );
  assertRejected(
    member,
    { $type: 'space.chatmo.member', subject: did, role: 'admin' },
    'missing addedAt',
  );
  assertRejected(
    member,
    { $type: 'space.chatmo.member', subject: 'not-a-did', role: 'admin', addedAt: createdAt },
    'subject is not a DID',
  );
  assertRejected(
    member,
    { $type: 'space.chatmo.member', subject: did, role: 'admin', addedAt: 'never' },
    'bad addedAt format',
  );
});

test('community space keeps its space type and recommends all seven records', () => {
  assert.equal(communitySpace.spaceType, 'space.chatmo.community');
  assert.deepEqual(
    communitySpace.collections.map((c) => c.$type),
    [
      'space.chatmo.post',
      'space.chatmo.story',
      'space.chatmo.media',
      'space.chatmo.profile',
      'space.chatmo.member',
      'space.chatmo.storyComment',
      'space.chatmo.home',
    ],
  );
});

test('community space declaration carries the consent-screen title', () => {
  const schema = JSON.parse(
    readFileSync(new URL('../../lexicons/space/chatmo/community.json', import.meta.url), 'utf8'),
  ) as { defs: { main: { title?: string } } };
  assert.equal(schema.defs.main.title, 'chatmo');
});

test('valid storyComment passes $safeParse, $validate, and $build', () => {
  const spaceRef = {
    uri: `at:space/${did}/space.chatmo.community/self/${did}/space.chatmo.story/3n4tvsdxz2222` as l.AtUriString,
    cid: cidString as l.CidString,
  };
  const value = {
    $type: 'space.chatmo.storyComment',
    story: spaceRef,
    createdAt,
    expiresAt: createdAt,
    payload: JSON.stringify({ v: 1, text: 'nice one' }),
  };
  const parsed = storyComment.$safeParse(value);
  assert.equal(parsed.success, true);
  assert.equal(storyComment.$validate(value), value);
  const built = storyComment.$build({
    story: spaceRef,
    createdAt,
    expiresAt: createdAt,
    payload: JSON.stringify({ v: 1, text: 'nice one' }),
  });
  assert.equal(built.$type, 'space.chatmo.storyComment');
});

test('invalid storyComment records are rejected', () => {
  const payload = JSON.stringify({ v: 1, text: 'nice one' });
  const base = { $type: 'space.chatmo.storyComment', story: strongRef, createdAt, expiresAt: createdAt, payload };
  assertRejected(storyComment, { ...base, payload: undefined }, 'missing payload');
  assertRejected(storyComment, { ...base, story: undefined }, 'missing story ref');
  assertRejected(storyComment, { ...base, story: { ...strongRef, uri: 'not-an-at-uri' } }, 'bad story uri');
  assertRejected(storyComment, { ...base, story: { ...strongRef, cid: 'not-a-cid' } }, 'bad story cid');
  assertRejected(storyComment, { ...base, createdAt: 'never' }, 'bad createdAt');
  assertRejected(storyComment, { ...base, expiresAt: 'never' }, 'bad expiresAt');
  assertRejected(storyComment, { ...base, payload: 'x'.repeat(9001) }, 'payload exceeds 9000 bytes');
  assert.equal(storyComment.$safeParse({ ...base, payload: 'x'.repeat(9000) }).success, true);
});

test('direct space keeps its space type and single message collection', () => {
  assert.equal(directSpace.spaceType, 'space.chatmo.direct');
  assert.equal(directSpace.key, 'any');
  assert.deepEqual(
    directSpace.collections.map((c) => c.$type),
    ['space.chatmo.message'],
  );
});

test('direct space declaration carries the consent-screen title and only message collection', () => {
  const schema = JSON.parse(
    readFileSync(new URL('../../lexicons/space/chatmo/direct.json', import.meta.url), 'utf8'),
  ) as { defs: { main: { title?: string; key?: string; collections?: string[] } } };
  assert.equal(schema.defs.main.title, 'chatmo direct');
  assert.equal(schema.defs.main.key, 'any');
  assert.deepEqual(schema.defs.main.collections, ['space.chatmo.message']);
});

test('valid message passes $safeParse, $validate, and $build', () => {
  const payload = JSON.stringify({ v: 1, text: 'hello friend' });
  const value = { $type: 'space.chatmo.message', createdAt, payload };
  const parsed = message.$safeParse(value);
  assert.equal(parsed.success, true);
  assert.equal(message.$validate(value), value);
  const built = message.$build({ createdAt, payload });
  assert.equal(built.$type, 'space.chatmo.message');
  assert.equal(built.payload, payload);
  assert.equal(message.key, 'tid');
});

test('invalid message records are rejected', () => {
  const payload = JSON.stringify({ v: 1, text: 'hello friend' });
  const base = { $type: 'space.chatmo.message', createdAt, payload };
  assertRejected(message, { ...base, payload: undefined }, 'missing payload');
  assertRejected(message, { ...base, createdAt: undefined }, 'missing createdAt');
  assertRejected(message, { ...base, createdAt: 'never' }, 'bad createdAt format');
  assertRejected(message, { ...base, payload: 'x'.repeat(12001) }, 'payload exceeds 12000 bytes');
  assertRejected(message, { ...base, payload: 'é'.repeat(6001) }, 'payload maxLength counts UTF-8 bytes');
  assert.equal(message.$safeParse({ ...base, payload: 'é'.repeat(6000) }).success, true);
});

test('message record schema has no author, reply or blob fields', () => {
  const schema = JSON.parse(
    readFileSync(new URL('../../lexicons/space/chatmo/message.json', import.meta.url), 'utf8'),
  ) as { defs: { main: { type: string; key: string; record: { required?: string[]; properties?: Record<string, unknown> } } } };
  assert.equal(schema.defs.main.type, 'record');
  assert.equal(schema.defs.main.key, 'tid');
  assert.deepEqual(schema.defs.main.record.required, ['createdAt', 'payload']);
  assert.deepEqual(Object.keys(schema.defs.main.record.properties ?? {}), ['createdAt', 'payload']);
});

test('invite XRPC method lexicons are generated and match INVITE_NSIDS', () => {
  const expected = {
    create: 'space.chatmo.inviteCreate',
    list: 'space.chatmo.inviteList',
    claim: 'space.chatmo.inviteClaim',
    confirm: 'space.chatmo.inviteConfirm',
    abort: 'space.chatmo.inviteAbort',
    decline: 'space.chatmo.inviteDecline',
    cancel: 'space.chatmo.inviteCancel',
    ack: 'space.chatmo.inviteAck',
  } as const;
  const methods = {
    create: inviteCreate,
    list: inviteList,
    claim: inviteClaim,
    confirm: inviteConfirm,
    abort: inviteAbort,
    decline: inviteDecline,
    cancel: inviteCancel,
    ack: inviteAck,
  } as const;
  for (const [action, method] of Object.entries(methods) as [
    keyof typeof methods,
    (typeof methods)[keyof typeof methods],
  ][]) {
    assert.equal(method.nsid, expected[action]);
    assert.equal(method.type, action === 'list' ? 'query' : 'procedure');
  }
  const view = {
    id: 'abcdefghijklmnopqrstuv',
    inviterDid: did,
    inviteeDid: null,
    status: 'pending' as const,
    createdAt,
    expiresAt: createdAt,
    requiresSecret: true,
  };
  assert.equal(
    inviteCreate.output.schema?.safeParse({ invite: view, secret: 's'.repeat(43), reused: false })
      .success,
    true,
  );
  assert.equal(inviteList.parameters.fromURLSearchParams('direction=incoming').direction, 'incoming');
  assert.equal(inviteCancel.output.schema?.safeParse({ id: view.id, status: 'cancelled' }).success, true);
  assert.equal(inviteAck.output.schema?.safeParse({ id: view.id, acknowledged: true }).success, true);
});
