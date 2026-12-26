import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENC1_PREFIX,
  HOME_MAX_LINKS,
  HOME_MAX_PHOTOS_ALT,
  HOME_PAYLOAD_MAX_JSON_BYTES,
  PAYLOAD_LIMITS,
  PAYLOAD_MAX_LENGTH,
  PayloadError,
  countGraphemes,
  decodeHomePayload,
  decodeMediaPayload,
  decodeMessagePayload,
  decodePayload,
  decodePostPayload,
  decodeProfilePayload,
  decodeStoryCommentPayload,
  decodeStoryPayload,
  encodeHomePayload,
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
  assert.deepEqual(PAYLOAD_MAX_LENGTH, { post: 9000, story: 6000, media: 20000, profile: 4000, storyComment: 9000, message: 12000, home: 12000 });
  assert.deepEqual(PAYLOAD_LIMITS.post.text, { minGraphemes: 1, maxGraphemes: 300, maxBytes: 3000 });
  assert.deepEqual(PAYLOAD_LIMITS.story.text, { minGraphemes: 0, maxGraphemes: 200, maxBytes: 2000 });
  assert.deepEqual(PAYLOAD_LIMITS.media.caption, { minGraphemes: 0, maxGraphemes: 300, maxBytes: 3000 });
  assert.deepEqual(PAYLOAD_LIMITS.media.alt, { minGraphemes: 0, maxGraphemes: 300, maxBytes: 1000 });
  assert.deepEqual(PAYLOAD_LIMITS.profile.displayName, { minGraphemes: 1, maxGraphemes: 64, maxBytes: 256 });
  assert.deepEqual(PAYLOAD_LIMITS.profile.bio, { minGraphemes: 0, maxGraphemes: 256, maxBytes: 1000 });
  assert.deepEqual(PAYLOAD_LIMITS.storyComment.text, { minGraphemes: 1, maxGraphemes: 300, maxBytes: 3000 });
  assert.deepEqual(PAYLOAD_LIMITS.message.text, { minGraphemes: 1, maxGraphemes: 1000, maxBytes: 4000 });
  assert.deepEqual(PAYLOAD_LIMITS.home.theme, { minGraphemes: 0, maxGraphemes: 32, maxBytes: 128 });
  assert.deepEqual(PAYLOAD_LIMITS.home.headline, { minGraphemes: 0, maxGraphemes: 64, maxBytes: 256 });
  assert.deepEqual(PAYLOAD_LIMITS.home.status, { minGraphemes: 0, maxGraphemes: 64, maxBytes: 256 });
  assert.deepEqual(PAYLOAD_LIMITS.home.description, { minGraphemes: 0, maxGraphemes: 256, maxBytes: 2560 });
  assert.deepEqual(PAYLOAD_LIMITS.home.linkTitle, { minGraphemes: 1, maxGraphemes: 40, maxBytes: 320 });
  assert.deepEqual(PAYLOAD_LIMITS.home.linkUrl, { minGraphemes: 1, maxGraphemes: 512, maxBytes: 512 });
  assert.deepEqual(PAYLOAD_LIMITS.home.photosAlt, { minGraphemes: 0, maxGraphemes: 300, maxBytes: 1000 });
  assert.equal(HOME_PAYLOAD_MAX_JSON_BYTES, 8900);
  assert.equal(HOME_MAX_LINKS, 6);
  assert.equal(HOME_MAX_PHOTOS_ALT, 4);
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
    decodeHomePayload,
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

test('home payload treats {v:1} as minimal and all fields as optional', () => {
  assert.equal(encodeHomePayload(), '{"v":1}');
  assert.equal(encodeHomePayload({}), '{"v":1}');
  assert.equal(
    encodeHomePayload({
      theme: '',
      headline: '\u0000\u0007',
      status: '',
      description: '\r',
      links: [],
      photosAlt: [],
    }),
    '{"v":1}',
  );
  assert.deepEqual(decodeHomePayload('{"v":1}'), { v: 1 });
  assert.deepEqual(validatePayload('home', '{"v":1}'), { v: 1 });
  assert.equal(encodePayload('home', {}), '{"v":1}');

  const input = {
    theme: 'chatmo',
    headline: 'Welcome',
    status: 'Building things',
    description: 'A longer note.',
    links: [{ title: 'Site', url: 'https://example.com/' }],
    photosAlt: ['a photo', ''],
  };
  const encoded = encodeHomePayload(input);
  assert.equal(
    encoded,
    '{"v":1,"theme":"chatmo","headline":"Welcome","status":"Building things","description":"A longer note.","links":[{"title":"Site","url":"https://example.com/"}],"photosAlt":["a photo",""]}',
  );
  assert.deepEqual(decodeHomePayload(encoded), { v: 1, ...input });
  assert.deepEqual(decodePayload('home', encoded), { v: 1, ...input });
  assert.deepEqual(validatePayload('home', encoded), { v: 1, ...input });
});

test('home text limits: theme 32 chars, headline/status 64 graphemes / 256 B, description 256 / 2560 B', () => {
  assert.equal(decodeHomePayload(encodeHomePayload({ theme: 'a'.repeat(32) })).theme, 'a'.repeat(32));
  assertPayloadError(
    () => encodeHomePayload({ theme: 'a'.repeat(33) }),
    /payload\.home\.theme exceeds 32 graphemes/,
    'theme graphemes',
  );

  for (const field of ['headline', 'status'] as const) {
    assert.equal(
      decodeHomePayload(encodeHomePayload({ [field]: 'a'.repeat(64) }))[field],
      'a'.repeat(64),
    );
    assertPayloadError(
      () => encodeHomePayload({ [field]: 'a'.repeat(65) }),
      new RegExp(`payload\\.home\\.${field} exceeds 64 graphemes`),
      `${field} graphemes`,
    );
    const heavy = heavyGrapheme.repeat(11);
    assert.ok(countGraphemes(heavy) <= 64);
    assert.ok(utf8ByteLength(heavy) > 256);
    assertPayloadError(
      () => encodeHomePayload({ [field]: heavy }),
      new RegExp(`payload\\.home\\.${field} exceeds 256 UTF-8 bytes`),
      `${field} bytes`,
    );
  }

  assert.equal(
    decodeHomePayload(encodeHomePayload({ description: 'a'.repeat(256) })).description,
    'a'.repeat(256),
  );
  assertPayloadError(
    () => encodeHomePayload({ description: 'a'.repeat(257) }),
    /payload\.home\.description exceeds 256 graphemes/,
    'description graphemes',
  );
  const heavyDescription = heavyGrapheme.repeat(103);
  assert.ok(countGraphemes(heavyDescription) <= 256);
  assert.ok(utf8ByteLength(heavyDescription) > 2560);
  assertPayloadError(
    () => encodeHomePayload({ description: heavyDescription }),
    /payload\.home\.description exceeds 2560 UTF-8 bytes/,
    'description bytes',
  );
});

test('home links: at most 6, title 1..40 graphemes / 320 B, url 1..512 B and https only', () => {
  const link = { title: 'Example', url: 'https://example.com/path' };
  assert.deepEqual(decodeHomePayload(encodeHomePayload({ links: [link] })).links, [link]);

  const six = Array.from({ length: 6 }, (_, index) => ({
    title: `Link ${index}`,
    url: `https://example.com/${index}`,
  }));
  assert.deepEqual(decodeHomePayload(encodeHomePayload({ links: six })).links, six);
  assertPayloadError(
    () =>
      encodeHomePayload({
        links: [...six, { title: 'Seven', url: 'https://example.com/6' }],
      }),
    /payload\.home\.links exceeds 6 links/,
    'seven links',
  );

  assert.equal(
    decodeHomePayload(
      encodeHomePayload({ links: [{ title: 'a'.repeat(40), url: 'https://example.com/' }] }),
    ).links?.[0].title,
    'a'.repeat(40),
  );
  assertPayloadError(
    () => encodeHomePayload({ links: [{ title: 'a'.repeat(41), url: 'https://example.com/' }] }),
    /payload\.home\.links\[0\]\.title exceeds 40 graphemes/,
    'link title graphemes',
  );
  assertPayloadError(
    () => encodeHomePayload({ links: [{ title: '', url: 'https://example.com/' }] }),
    /payload\.home\.links\[0\]\.title must be at least 1 grapheme/,
    'empty link title',
  );
  const heavyTitle = heavyGrapheme.repeat(12) + 'a'.repeat(21);
  assert.ok(countGraphemes(heavyTitle) <= 40);
  assert.ok(utf8ByteLength(heavyTitle) > 320);
  assertPayloadError(
    () => encodeHomePayload({ links: [{ title: heavyTitle, url: 'https://example.com/' }] }),
    /payload\.home\.links\[0\]\.title exceeds 320 UTF-8 bytes/,
    'link title bytes',
  );

  const longUrl = 'https://example.com/' + 'a'.repeat(512 - 'https://example.com/'.length);
  assert.equal(utf8ByteLength(longUrl), 512);
  assert.equal(
    decodeHomePayload(encodeHomePayload({ links: [{ title: 'Long', url: longUrl }] })).links?.[0]
      .url,
    longUrl,
  );
  assertPayloadError(
    () =>
      encodeHomePayload({
        links: [{ title: 'Long', url: 'https://example.com/' + 'a'.repeat(513 - 'https://example.com/'.length) }],
      }),
    /payload\.home\.links\[0\]\.url exceeds 512 graphemes/,
    'link url graphemes',
  );
  assertPayloadError(
    () =>
      encodeHomePayload({
        links: [{ title: 'Long', url: 'https://example.com/' + 'é'.repeat(250) }],
      }),
    /payload\.home\.links\[0\]\.url exceeds 512 UTF-8 bytes/,
    'link url bytes',
  );

  for (const bad of [
    'http://example.com/',
    'javascript:alert(1)',
    'data:text/html,hi',
    'ftp://example.com/',
    'not a url',
    '//example.com/',
  ]) {
    assertPayloadError(
      () => encodeHomePayload({ links: [{ title: 'Bad', url: bad }] }),
      /payload\.home\.links\[0\]\.url/,
      `rejects url ${bad}`,
    );
  }
  assertPayloadError(
    () => decodeHomePayload('{"v":1,"links":[{"title":"Bad","url":"javascript:alert(1)"}]}'),
    /must use the https scheme/,
    'decode rejects javascript url',
  );
});

test('home photosAlt: at most 4 strings, each 0..300 graphemes / 1000 B', () => {
  assert.deepEqual(decodeHomePayload(encodeHomePayload({ photosAlt: [''] })).photosAlt, ['']);
  const four = ['one', 'two', '', 'four'];
  assert.deepEqual(decodeHomePayload(encodeHomePayload({ photosAlt: four })).photosAlt, four);
  assertPayloadError(
    () => encodeHomePayload({ photosAlt: ['a', 'b', 'c', 'd', 'e'] }),
    /payload\.home\.photosAlt exceeds 4 entries/,
    'five alt entries',
  );
  assert.equal(
    decodeHomePayload(encodeHomePayload({ photosAlt: ['a'.repeat(300)] })).photosAlt?.[0],
    'a'.repeat(300),
  );
  assertPayloadError(
    () => encodeHomePayload({ photosAlt: ['a'.repeat(301)] }),
    /payload\.home\.photosAlt\[0\] exceeds 300 graphemes/,
    'alt graphemes',
  );
  const heavyAlt = heavyGrapheme.repeat(41);
  assert.ok(countGraphemes(heavyAlt) <= 300);
  assert.ok(utf8ByteLength(heavyAlt) > 1000);
  assertPayloadError(
    () => encodeHomePayload({ photosAlt: [heavyAlt] }),
    /payload\.home\.photosAlt\[0\] exceeds 1000 UTF-8 bytes/,
    'alt bytes',
  );
  assertPayloadError(
    () => decodeHomePayload('{"v":1,"photosAlt":"nope"}'),
    /photosAlt must be an array/,
    'photosAlt wrong type',
  );
});

test('home strips control characters except newline and tab and rejects malformed fields', () => {
  assert.equal(
    encodeHomePayload({
      headline: 'a\u0000b\u0007c\r\nd\te',
      description: 'x\u007fy\u0080z',
      links: [{ title: 'T\u0000itle', url: 'https://exa\u0000mple.com/' }],
      photosAlt: ['p\u0007hoto'],
    }),
    '{"v":1,"headline":"abc\\nd\\te","description":"xyz","links":[{"title":"Title","url":"https://example.com/"}],"photosAlt":["photo"]}',
  );
  assert.deepEqual(decodeHomePayload('{"v":1,"headline":"a\\u0000b"}'), { v: 1, headline: 'ab' });

  assertPayloadError(
    () => decodeHomePayload('{"v":1,"theme":"chatmo","extra":true}'),
    /home payload has unknown field "extra"/,
    'home unknown field',
  );
  assertPayloadError(
    () => decodeHomePayload('{"v":1,"links":[{"title":"T","url":"https://example.com/","icon":"x"}]}'),
    /payload\.home\.links\[0\] has unknown field "icon"/,
    'link unknown field',
  );
  assertPayloadError(
    () => decodeHomePayload('{"v":1,"links":[{"title":"T"}]}'),
    /payload\.home\.links\[0\]\.url is required|payload\.home\.links\[0\]\.url must be a string/,
    'link missing url',
  );
  assertPayloadError(
    () => decodeHomePayload('{"v":1,"links":[{"url":"https://example.com/"}]}'),
    /payload\.home\.links\[0\]\.title/,
    'link missing title',
  );
  assertPayloadError(
    () => decodeHomePayload('{"v":1,"links":["x"]}'),
    /payload\.home\.links\[0\] must be an object/,
    'link not an object',
  );
  assertPayloadError(
    () => decodeHomePayload('{"v":1,"links":"nope"}'),
    /payload\.home\.links must be an array/,
    'links wrong type',
  );
  assertPayloadError(
    () => decodeHomePayload('{"v":1,"headline":7}'),
    /payload\.home\.headline must be a string/,
    'headline wrong type',
  );
  assertPayloadError(
    () => decodeHomePayload('{"v":1,"theme":[]}'),
    /payload\.home\.theme must be a string/,
    'theme wrong type',
  );
});

test('home JSON is capped at 8900 bytes so D14 ciphertext stays within 12000', () => {
  assert.equal(HOME_PAYLOAD_MAX_JSON_BYTES, 8900);
  assert.equal(5 + 4 * Math.ceil((8900 + 28) / 3), 11909);
  assert.ok(11909 <= PAYLOAD_MAX_LENGTH.home);

  const atLimit = '{"v":1}' + ' '.repeat(HOME_PAYLOAD_MAX_JSON_BYTES - 7);
  assert.equal(utf8ByteLength(atLimit), 8900);
  assert.deepEqual(decodeHomePayload(atLimit), { v: 1 });
  assertPayloadError(
    () => decodeHomePayload(atLimit + ' '),
    /home payload JSON exceeds 8900 UTF-8 bytes \(got 8901\)/,
    'home JSON 8901 bytes',
  );

  const heavyTitle = heavyGrapheme.repeat(12) + 'a'.repeat(20);
  const url = 'https://example.com/' + 'a'.repeat(512 - 'https://example.com/'.length);
  const overJson = encodePayloadInputOverCap(heavyTitle, url);
  assert.ok(utf8ByteLength(JSON.stringify({ v: 1, ...overJson })) > 8900);
  assertPayloadError(
    () => encodeHomePayload(overJson),
    /home payload JSON exceeds 8900 UTF-8 bytes/,
    'home encode JSON cap',
  );

  assertPayloadError(
    () => decodeHomePayload('{"v":1}' + ' '.repeat(PAYLOAD_MAX_LENGTH.home)),
    /exceeds 12000 UTF-8 bytes/,
    'home record maxLength 12000',
  );
});

function encodePayloadInputOverCap(
  heavyTitle: string,
  url: string,
): {
  description: string;
  links: { title: string; url: string }[];
  photosAlt: string[];
} {
  // Every field is at its own limit: 2560 B description (112 graphemes),
  // six links (320 B title, 512 B url) and four 1000 B alt entries.
  return {
    description: heavyGrapheme.repeat(102) + 'a'.repeat(10),
    links: Array.from({ length: 6 }, () => ({ title: heavyTitle, url })),
    photosAlt: Array.from({ length: 4 }, () => heavyGrapheme.repeat(40)),
  };
}
