import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENC1_PREFIX,
  PAYLOAD_LIMITS,
  PAYLOAD_MAX_LENGTH,
  PayloadError,
  countGraphemes,
  decodeMediaPayload,
  decodeMessagePayload,
  decodePayload,
  decodePostPayload,
  decodeProfilePayload,
  decodeStoryCommentPayload,
  decodeStoryPayload,
  encodeMediaPayload,
  encodeMessagePayload,
  encodePayload,
  encodePostPayload,
  encodeProfilePayload,
  encodeStoryCommentPayload,
  encodeStoryPayload,
  stripControlCharacters,
  utf8ByteLength,
  validatePayload,
} from './payload.ts';

// A single grapheme cluster that is many UTF-8 bytes long, for testing the
// byte caps independently of the grapheme caps.
const heavyGrapheme = '👨‍👩‍👧‍👦';

function assertPayloadError(fn: () => unknown, pattern: RegExp, label: string) {
  assert.throws(
    fn,
    (err: unknown) => {
      assert.ok(err instanceof PayloadError, `${label}: expected PayloadError, got ${String(err)}`);
      assert.match(err.message, pattern, `${label}: ${err.message}`);
      return true;
    },
    label,
  );
}

test('limits and payload maxLengths match D14', () => {
  assert.deepEqual(PAYLOAD_MAX_LENGTH, { post: 9000, story: 6000, media: 20000, profile: 4000, storyComment: 9000, message: 12000 });
  assert.deepEqual(PAYLOAD_LIMITS.post.text, { minGraphemes: 1, maxGraphemes: 300, maxBytes: 3000 });
  assert.deepEqual(PAYLOAD_LIMITS.story.text, { minGraphemes: 0, maxGraphemes: 200, maxBytes: 2000 });
  assert.deepEqual(PAYLOAD_LIMITS.media.caption, { minGraphemes: 0, maxGraphemes: 300, maxBytes: 3000 });
  assert.deepEqual(PAYLOAD_LIMITS.media.alt, { minGraphemes: 0, maxGraphemes: 300, maxBytes: 1000 });
  assert.deepEqual(PAYLOAD_LIMITS.profile.displayName, { minGraphemes: 1, maxGraphemes: 64, maxBytes: 256 });
  assert.deepEqual(PAYLOAD_LIMITS.profile.bio, { minGraphemes: 0, maxGraphemes: 256, maxBytes: 1000 });
  assert.deepEqual(PAYLOAD_LIMITS.storyComment.text, { minGraphemes: 1, maxGraphemes: 300, maxBytes: 3000 });
  assert.deepEqual(PAYLOAD_LIMITS.message.text, { minGraphemes: 1, maxGraphemes: 1000, maxBytes: 4000 });
  assert.equal(ENC1_PREFIX, 'enc1:');
});

test('grapheme counting and control-character stripping', () => {
  assert.equal(countGraphemes('abc'), 3);
  assert.equal(countGraphemes('e\u0301'), 1);
  assert.equal(countGraphemes(heavyGrapheme), 1);
  assert.equal(
    stripControlCharacters('a\u0000b\u0007c\u001Fd\u007Fe\u0080f\rg'),
    'abcdefg',
  );
  assert.equal(stripControlCharacters('a\nb\tc'), 'a\nb\tc');
});

test('post payload round-trips and uses the v: 1 envelope', () => {
  const encoded = encodePostPayload({ text: 'hello community' });
  assert.equal(encoded, '{"v":1,"text":"hello community"}');
  assert.deepEqual(decodePostPayload(encoded), { v: 1, text: 'hello community' });
  assert.deepEqual(validatePayload('post', encoded), { v: 1, text: 'hello community' });

  assert.equal(encodePayload('post', { text: 'generic' }), '{"v":1,"text":"generic"}');
  assert.deepEqual(decodePayload('post', '{"v":1,"text":"generic"}'), { v: 1, text: 'generic' });
});

test('post text is 1..300 graphemes and at most 3000 UTF-8 bytes', () => {
  assert.equal(decodePostPayload(encodePostPayload({ text: 'a'.repeat(300) })).text, 'a'.repeat(300));
  assertPayloadError(() => encodePostPayload({ text: '' }), /at least 1 grapheme/, 'empty post text');
  assertPayloadError(() => encodePostPayload({ text: 'a'.repeat(301) }), /exceeds 300 graphemes/, '301 graphemes');

  const heavy = heavyGrapheme.repeat(200);
  assert.ok(countGraphemes(heavy) >= 200 && countGraphemes(heavy) <= 300);
  assert.ok(utf8ByteLength(heavy) > 3000);
  assertPayloadError(() => encodePostPayload({ text: heavy }), /exceeds 3000 UTF-8 bytes/, 'byte cap');
});

test('story payload treats {v:1} as empty and text is optional', () => {
  assert.equal(encodeStoryPayload(), '{"v":1}');
  assert.equal(encodeStoryPayload({}), '{"v":1}');
  assert.equal(encodeStoryPayload({ text: '' }), '{"v":1}');
  assert.deepEqual(decodeStoryPayload('{"v":1}'), { v: 1 });
  assert.deepEqual(decodeStoryPayload('{"v":1,"text":"caption"}'), { v: 1, text: 'caption' });
  assert.equal(encodeStoryPayload({ text: 'caption' }), '{"v":1,"text":"caption"}');
  assert.deepEqual(decodePayload('story', encodePayload('story', { text: 'hi' })), { v: 1, text: 'hi' });
});

test('story text is at most 200 graphemes and 2000 UTF-8 bytes', () => {
  assert.equal(decodeStoryPayload(encodeStoryPayload({ text: 'a'.repeat(200) })).text, 'a'.repeat(200));
  assertPayloadError(
    () => encodeStoryPayload({ text: 'a'.repeat(201) }),
    /exceeds 200 graphemes/,
    '201 graphemes',
  );

  const heavy = heavyGrapheme.repeat(120);
  assert.ok(countGraphemes(heavy) <= 200);
  assert.ok(utf8ByteLength(heavy) > 2000);
  assertPayloadError(() => encodeStoryPayload({ text: heavy }), /exceeds 2000 UTF-8 bytes/, 'byte cap');
});

test('media payload carries optional caption and one alt string per blob', () => {
  assert.equal(encodeMediaPayload(), '{"v":1}');
  assert.equal(encodeMediaPayload({ caption: '' }), '{"v":1}');
  assert.deepEqual(decodeMediaPayload('{"v":1}'), { v: 1 });

  const encoded = encodeMediaPayload({ caption: 'two photos', alt: ['first', 'second'] }, 2);
  assert.equal(encoded, '{"v":1,"caption":"two photos","alt":["first","second"]}');
  assert.deepEqual(decodeMediaPayload(encoded, 2), {
    v: 1,
    caption: 'two photos',
    alt: ['first', 'second'],
  });
  assert.deepEqual(
    decodePayload('media', encodePayload('media', { caption: 'one' })),
    { v: 1, caption: 'one' },
  );
});

test('media caption and alt limits are enforced', () => {
  assert.equal(
    decodeMediaPayload(encodeMediaPayload({ caption: 'a'.repeat(300) })).caption,
    'a'.repeat(300),
  );
  assertPayloadError(
    () => encodeMediaPayload({ caption: 'a'.repeat(301) }),
    /exceeds 300 graphemes/,
    'caption graphemes',
  );

  const heavyCaption = heavyGrapheme.repeat(200);
  assert.ok(countGraphemes(heavyCaption) <= 300);
  assert.ok(utf8ByteLength(heavyCaption) > 3000);
  assertPayloadError(
    () => encodeMediaPayload({ caption: heavyCaption }),
    /exceeds 3000 UTF-8 bytes/,
    'caption bytes',
  );

  assert.deepEqual(decodeMediaPayload(encodeMediaPayload({ alt: ['a'.repeat(300)] }, 1)).alt, [
    'a'.repeat(300),
  ]);
  assertPayloadError(
    () => encodeMediaPayload({ alt: ['a'.repeat(301)] }, 1),
    /exceeds 300 graphemes/,
    'alt graphemes',
  );

  const heavyAlt = heavyGrapheme.repeat(60);
  assert.ok(countGraphemes(heavyAlt) <= 300);
  assert.ok(utf8ByteLength(heavyAlt) > 1000);
  assertPayloadError(
    () => encodeMediaPayload({ alt: [heavyAlt] }, 1),
    /exceeds 1000 UTF-8 bytes/,
    'alt bytes',
  );

  assertPayloadError(
    () => encodeMediaPayload({ alt: ['one'] }, 2),
    /one string per blob/,
    'too few alt strings',
  );
  assertPayloadError(
    () => encodeMediaPayload({ alt: ['one', 'two'] }, 1),
    /one string per blob/,
    'too many alt strings',
  );
  assertPayloadError(
    () => decodeMediaPayload('{"v":1,"alt":["one"]}', 2),
    /one string per blob/,
    'decode checks alt count',
  );
  assertPayloadError(() => encodeMediaPayload({ alt: [] }), /one string per blob/, 'empty alt');
  assertPayloadError(
    () => encodeMediaPayload({ caption: 'x' }, 0),
    /between 1 and 4/,
    'blob count range',
  );
});

test('profile payload requires displayName and accepts optional bio', () => {
  assert.equal(
    encodeProfilePayload({ displayName: 'Alice' }),
    '{"v":1,"displayName":"Alice"}',
  );
  assert.equal(
    encodeProfilePayload({ displayName: 'Alice', bio: '' }),
    '{"v":1,"displayName":"Alice"}',
  );
  assert.deepEqual(decodeProfilePayload('{"v":1,"displayName":"Alice"}'), {
    v: 1,
    displayName: 'Alice',
  });
  assert.deepEqual(
    decodeProfilePayload(encodeProfilePayload({ displayName: 'Alice', bio: 'hi there' })),
    { v: 1, displayName: 'Alice', bio: 'hi there' },
  );
  assert.deepEqual(
    decodePayload('profile', encodePayload('profile', { displayName: 'Bob' })),
    { v: 1, displayName: 'Bob' },
  );
});

test('profile displayName is 1..64 graphemes / 256 bytes and bio is 256 graphemes / 1000 bytes', () => {
  assert.equal(
    decodeProfilePayload(encodeProfilePayload({ displayName: 'a'.repeat(64) })).displayName,
    'a'.repeat(64),
  );
  assertPayloadError(
    () => encodeProfilePayload({ displayName: '' }),
    /at least 1 grapheme/,
    'empty displayName',
  );
  assertPayloadError(
    () => encodeProfilePayload({ displayName: 'a'.repeat(65) }),
    /exceeds 64 graphemes/,
    'displayName graphemes',
  );

  const heavyName = heavyGrapheme.repeat(20);
  assert.ok(countGraphemes(heavyName) <= 64);
  assert.ok(utf8ByteLength(heavyName) > 256);
  assertPayloadError(
    () => encodeProfilePayload({ displayName: heavyName }),
    /exceeds 256 UTF-8 bytes/,
    'displayName bytes',
  );

  assert.equal(
    decodeProfilePayload(encodeProfilePayload({ displayName: 'A', bio: 'a'.repeat(256) })).bio,
    'a'.repeat(256),
  );
  assertPayloadError(
    () => encodeProfilePayload({ displayName: 'A', bio: 'a'.repeat(257) }),
    /exceeds 256 graphemes/,
    'bio graphemes',
  );

  const heavyBio = heavyGrapheme.repeat(60);
  assert.ok(countGraphemes(heavyBio) <= 256);
  assert.ok(utf8ByteLength(heavyBio) > 1000);
  assertPayloadError(
    () => encodeProfilePayload({ displayName: 'A', bio: heavyBio }),
    /exceeds 1000 UTF-8 bytes/,
    'bio bytes',
  );
});

test('control characters other than newline and tab are stripped on encode and decode', () => {
  const encoded = encodePostPayload({ text: 'a\u0000b\u0007c\u001Fd\u007Fe\u0080f\rg' });
  assert.equal(encoded, '{"v":1,"text":"abcdefg"}');
  assert.equal(decodePostPayload(encoded).text, 'abcdefg');
  assert.equal(decodePostPayload('{"v":1,"text":"a\\u0000b"}').text, 'ab');

  assert.equal(encodePostPayload({ text: 'line 1\nline 2\tend' }), '{"v":1,"text":"line 1\\nline 2\\tend"}');
  assert.equal(decodePostPayload(encodePostPayload({ text: 'line 1\nline 2\tend' })).text, 'line 1\nline 2\tend');
});

test('encoded payload must fit the record payload maxLength', () => {
  const overlongPost = '{"v":1}' + ' '.repeat(PAYLOAD_MAX_LENGTH.post);
  assert.ok(utf8ByteLength(overlongPost) > PAYLOAD_MAX_LENGTH.post);
  assertPayloadError(() => decodePostPayload(overlongPost), /exceeds 9000 UTF-8 bytes/, 'post maxLength');

  const overlongStory = '{"v":1}' + ' '.repeat(PAYLOAD_MAX_LENGTH.story);
  assertPayloadError(() => decodeStoryPayload(overlongStory), /exceeds 6000 UTF-8 bytes/, 'story maxLength');

  const overlongMedia = '{"v":1}' + ' '.repeat(PAYLOAD_MAX_LENGTH.media);
  assertPayloadError(() => decodeMediaPayload(overlongMedia), /exceeds 20000 UTF-8 bytes/, 'media maxLength');

  const overlongProfile = '{"v":1}' + ' '.repeat(PAYLOAD_MAX_LENGTH.profile);
  assertPayloadError(
    () => decodeProfilePayload(overlongProfile),
    /exceeds 4000 UTF-8 bytes/,
    'profile maxLength',
  );

  // Exactly at the maxLength is accepted (valid JSON, padded with spaces).
  const atLimit = '{"v":1}' + ' '.repeat(PAYLOAD_MAX_LENGTH.story - 7);
  assert.equal(utf8ByteLength(atLimit), PAYLOAD_MAX_LENGTH.story);
  assert.deepEqual(decodeStoryPayload(atLimit), { v: 1 });
});

test('the reserved enc1: ciphertext marker is rejected as unsupported', () => {
  const ciphertext = 'enc1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  for (const decode of [
    decodePostPayload,
    decodeStoryPayload,
    decodeStoryCommentPayload,
    decodeMediaPayload,
    decodeProfilePayload,
    decodeMessagePayload,
  ]) {
    assertPayloadError(() => decode(ciphertext), /encrypted payloads .* not supported/, 'enc1 marker');
  }
  assertPayloadError(
    () => decodePayload('post', ciphertext),
    /not supported/,
    'enc1 via generic decode',
  );
  assertPayloadError(
    () => validatePayload('profile', ciphertext),
    /not supported/,
    'enc1 via validatePayload',
  );
});

test('malformed payload JSON and envelopes are rejected', () => {
  assertPayloadError(() => decodePostPayload('not json'), /not valid JSON/, 'invalid JSON');
  assertPayloadError(() => decodePostPayload('[]'), /must be a JSON object/, 'array payload');
  assertPayloadError(() => decodePostPayload('"text"'), /must be a JSON object/, 'string payload');
  assertPayloadError(() => decodePostPayload('null'), /must be a JSON object/, 'null payload');
  assertPayloadError(() => decodePostPayload('{"text":"hi"}'), /numeric "v"/, 'missing v');
  assertPayloadError(() => decodePostPayload('{"v":"1","text":"hi"}'), /numeric "v"/, 'string v');
  assertPayloadError(() => decodePostPayload('{"v":2,"text":"hi"}'), /unsupported .* version/, 'unknown v');
  assertPayloadError(() => decodePostPayload('{"v":1}'), /post\.text is required/, 'post text missing');
  assertPayloadError(
    () => decodePostPayload('{"v":1,"text":42}'),
    /post\.text must be a string/,
    'post text wrong type',
  );
  assertPayloadError(
    () => decodePostPayload('{"v":1,"text":"hi","extra":true}'),
    /unknown field "extra"/,
    'unknown field',
  );
  assertPayloadError(() => decodeStoryPayload('{"v":1,"text":5}'), /story\.text must be a string/, 'story text type');
  assertPayloadError(
    () => decodeProfilePayload('{"v":1}'),
    /profile\.displayName is required/,
    'displayName missing',
  );
  assertPayloadError(
    () => decodeProfilePayload('{"v":1,"displayName":"A","bio":7}'),
    /profile\.bio must be a string/,
    'bio wrong type',
  );
  assertPayloadError(
    () => decodeMediaPayload('{"v":1,"alt":"nope"}'),
    /alt must be an array/,
    'alt wrong type',
  );
  assertPayloadError(
    () => decodeMediaPayload('{"v":1,"alt":[7]}'),
    /alt\[0\] must be a string/,
    'alt entry wrong type',
  );
  assertPayloadError(
    () => decodeMediaPayload('{"v":1,"caption":[]}'),
    /media\.caption must be a string/,
    'caption wrong type',
  );
});

test('storyComment payload carries 1..300 graphemes and at most 3000 UTF-8 bytes', () => {
  assert.equal(
    encodeStoryCommentPayload({ text: 'nice one' }),
    '{"v":1,"text":"nice one"}',
  );
  assert.deepEqual(decodeStoryCommentPayload('{"v":1,"text":"nice one"}'), {
    v: 1,
    text: 'nice one',
  });
  assert.equal(
    decodeStoryCommentPayload(encodeStoryCommentPayload({ text: 'a'.repeat(300) })).text.length,
    300,
  );
  assertPayloadError(
    () => encodeStoryCommentPayload({ text: '' }),
    /storyComment\.text/,
    'empty comment',
  );
  assertPayloadError(
    () => encodeStoryCommentPayload({ text: 'a'.repeat(301) }),
    /300 graphemes/,
    'comment graphemes',
  );
  assertPayloadError(
    () => encodeStoryCommentPayload({ text: heavyGrapheme.repeat(121) }),
    /3000 UTF-8 bytes/,
    'comment bytes',
  );
  assert.equal(
    decodeStoryCommentPayload(encodeStoryCommentPayload({ text: heavyGrapheme.repeat(120) })).text,
    heavyGrapheme.repeat(120),
  );
});

test('storyComment payload fits the D18 worst-case ciphertext budget in maxLength 9000', () => {
  const worstCasePlaintext = 'a'.repeat(3000);
  const jsonBytes = utf8ByteLength(JSON.stringify({ v: 1, text: worstCasePlaintext }));
  const ciphertextBytes = 5 + 4 * Math.ceil((jsonBytes + 28) / 3);
  assert.ok(ciphertextBytes <= PAYLOAD_MAX_LENGTH.storyComment);
  const atLimit = '{"v":1,"text":"x"}' + ' '.repeat(PAYLOAD_MAX_LENGTH.storyComment - 18);
  assert.equal(utf8ByteLength(atLimit), PAYLOAD_MAX_LENGTH.storyComment);
  assert.equal(decodeStoryCommentPayload(atLimit).text, 'x');
  assertPayloadError(
    () => decodeStoryCommentPayload('{"v":1,"text":"x"}' + ' '.repeat(PAYLOAD_MAX_LENGTH.storyComment)),
    /exceeds 9000 UTF-8 bytes/,
    'storyComment maxLength',
  );
});

test('message payload round-trips with the v: 1 envelope', () => {
  const encoded = encodeMessagePayload({ text: 'hello friend' });
  assert.equal(encoded, '{"v":1,"text":"hello friend"}');
  assert.deepEqual(decodeMessagePayload(encoded), { v: 1, text: 'hello friend' });
  assert.deepEqual(validatePayload('message', encoded), { v: 1, text: 'hello friend' });
  assert.equal(encodePayload('message', { text: 'generic' }), '{"v":1,"text":"generic"}');
  assert.deepEqual(decodePayload('message', '{"v":1,"text":"generic"}'), { v: 1, text: 'generic' });
});

test('message text is 1..1000 graphemes and at most 4000 UTF-8 bytes', () => {
  assert.equal(decodeMessagePayload(encodeMessagePayload({ text: 'a'.repeat(1000) })).text, 'a'.repeat(1000));
  assertPayloadError(() => encodeMessagePayload({ text: '' }), /at least 1 grapheme/, 'empty message text');
  assertPayloadError(
    () => encodeMessagePayload({ text: 'a'.repeat(1001) }),
    /exceeds 1000 graphemes/,
    'message graphemes',
  );

  const heavy = heavyGrapheme.repeat(161);
  assert.ok(countGraphemes(heavy) <= 1000);
  assert.ok(utf8ByteLength(heavy) > 4000);
  assertPayloadError(() => encodeMessagePayload({ text: heavy }), /exceeds 4000 UTF-8 bytes/, 'message byte cap');
  assert.equal(
    decodeMessagePayload(encodeMessagePayload({ text: heavyGrapheme.repeat(160) })).text,
    heavyGrapheme.repeat(160),
  );
});

test('message strips control characters except newline and tab and rejects malformed payloads', () => {
  assert.equal(encodeMessagePayload({ text: 'a\u0000b\u0007c\r\nd\te' }), '{"v":1,"text":"abc\\nd\\te"}');
  assert.equal(decodeMessagePayload('{"v":1,"text":"a\\u0000b"}').text, 'ab');
  assertPayloadError(() => decodeMessagePayload('{"v":1}'), /message\.text is required/, 'message text missing');
  assertPayloadError(
    () => decodeMessagePayload('{"v":1,"text":42}'),
    /message\.text must be a string/,
    'message text wrong type',
  );
  assertPayloadError(
    () => decodeMessagePayload('{"v":1,"text":"hi","extra":true}'),
    /unknown field "extra"/,
    'message unknown field',
  );
  assertPayloadError(() => decodeMessagePayload('not json'), /not valid JSON/, 'message invalid JSON');
});

test('message payload fits the D39 worst-case ciphertext budget in maxLength 12000', () => {
  // D14 documents 8,017 B worst-case JSON (4,000 B text doubled by escaping)
  // -> 10,733 B ciphertext, fitting maxLength 12000.
  const documentedCiphertextBytes = 5 + 4 * Math.ceil((8017 + 28) / 3);
  assert.equal(documentedCiphertextBytes, 10733);
  assert.ok(documentedCiphertextBytes <= PAYLOAD_MAX_LENGTH.message);

  // At both caps together (1,000 graphemes, 4,000 UTF-8 bytes) the encoded
  // JSON is 4,017 B, still far below the limit.
  const atByteCap = encodeMessagePayload({ text: '😀'.repeat(1000) });
  assert.equal(utf8ByteLength(atByteCap), 4017);
  assert.equal(5 + 4 * Math.ceil((4017 + 28) / 3), 5401);

  const atLimit = '{"v":1,"text":"x"}' + ' '.repeat(PAYLOAD_MAX_LENGTH.message - 18);
  assert.equal(utf8ByteLength(atLimit), PAYLOAD_MAX_LENGTH.message);
  assert.equal(decodeMessagePayload(atLimit).text, 'x');
  assertPayloadError(
    () => decodeMessagePayload('{"v":1,"text":"x"}' + ' '.repeat(PAYLOAD_MAX_LENGTH.message)),
    /exceeds 12000 UTF-8 bytes/,
    'message maxLength',
  );
});
