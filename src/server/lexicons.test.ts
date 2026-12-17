import test from 'node:test';
import assert from 'node:assert/strict';
import { l, parseCid } from '@atproto/lex';
import { post, story, member, communitySpace } from './lexicons.ts';

const createdAt = l.currentDatetimeString();
const did = 'did:plc:ewvi7nxzyoun6zhxrhs64oiz';
const image = {
  $type: 'blob' as const,
  ref: parseCid('bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku'),
  mimeType: 'image/png',
  size: 1234,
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
  const value = { $type: 'com.yapchat.post', text: 'hello community', createdAt };

  const parsed = post.$safeParse(value);
  assert.equal(parsed.success, true);

  assert.equal(post.$validate(value), value);

  const built = post.$build({ text: 'hello community', createdAt });
  assert.equal(built.$type, 'com.yapchat.post');
  assert.equal(built.text, 'hello community');
});

test('invalid post records are rejected', () => {
  assertRejected(post, { $type: 'com.yapchat.post', createdAt }, 'missing text');
  assertRejected(post, { $type: 'com.yapchat.post', text: 'hello' }, 'missing createdAt');
  assertRejected(
    post,
    { $type: 'com.yapchat.post', text: 'x'.repeat(3001), createdAt },
    'text exceeds 3000 characters',
  );
  assertRejected(
    post,
    { $type: 'com.yapchat.post', text: 'hello', createdAt: 'not-a-datetime' },
    'bad createdAt format',
  );
});

test('valid story passes $safeParse, $validate, and $build', () => {
  const value = { $type: 'com.yapchat.story', image, createdAt, expiresAt: createdAt };

  const parsed = story.$safeParse(value);
  assert.equal(parsed.success, true);
  assert.equal(story.$validate(value), value);

  const built = story.$build({ image, createdAt, expiresAt: createdAt });
  assert.equal(built.$type, 'com.yapchat.story');
});

test('valid story with optional text passes validation', () => {
  const value = {
    $type: 'com.yapchat.story',
    image,
    text: 'a caption',
    createdAt,
    expiresAt: createdAt,
  };
  assert.equal(story.$safeParse(value).success, true);
});

test('invalid story records are rejected', () => {
  assertRejected(
    story,
    { $type: 'com.yapchat.story', createdAt, expiresAt: createdAt },
    'missing image',
  );
  assertRejected(
    story,
    { $type: 'com.yapchat.story', image, createdAt },
    'missing expiresAt',
  );
  assertRejected(
    story,
    { $type: 'com.yapchat.story', image, createdAt, expiresAt: 'yesterday' },
    'bad expiresAt format',
  );
  assertRejected(
    story,
    { $type: 'com.yapchat.post', image, createdAt, expiresAt: createdAt },
    'wrong $type',
  );
});

test('valid member passes $safeParse, $validate, and $build', () => {
  const value = { $type: 'com.yapchat.member', subject: did, role: 'admin', addedAt: createdAt };

  const parsed = member.$safeParse(value);
  assert.equal(parsed.success, true);
  assert.equal(member.$validate(value), value);

  const built = member.$build({ subject: did as l.DidString, role: 'admin', addedAt: createdAt });
  assert.equal(built.$type, 'com.yapchat.member');
});

test('invalid member records are rejected', () => {
  assertRejected(
    member,
    { $type: 'com.yapchat.member', role: 'admin', addedAt: createdAt },
    'missing subject',
  );
  assertRejected(
    member,
    { $type: 'com.yapchat.member', subject: did, addedAt: createdAt },
    'missing role',
  );
  assertRejected(
    member,
    { $type: 'com.yapchat.member', subject: did, role: 'admin' },
    'missing addedAt',
  );
  assertRejected(
    member,
    { $type: 'com.yapchat.member', subject: 'not-a-did', role: 'admin', addedAt: createdAt },
    'subject is not a DID',
  );
  assertRejected(
    member,
    { $type: 'com.yapchat.member', subject: did, role: 'admin', addedAt: 'never' },
    'bad addedAt format',
  );
});

test('community space keeps its space type', () => {
  assert.equal(communitySpace.spaceType, 'com.yapchat.community');
});
