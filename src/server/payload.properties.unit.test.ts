// Property-test pilot (D14) for src/server/payload.ts.
//
// Every property is one explicit law with a bounded fast-check run. On a
// failure fast-check prints the seed (and shrinking path) plus the minimal
// counterexample; to replay it, copy the reported seed into that test's
// fc.assert options, e.g. `{ numRuns: 150, seed: 123456789 }` (and `path` when
// shown). The oracles below pin the documented D14 limits and UTF-8/grapheme
// behaviour independently instead of importing the production tables.
//
// Run focused:
//   nix develop -c pnpm exec vitest run src/server/payload.properties.unit.test.ts
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  ENC1_PREFIX,
  HOME_MAX_LINKS,
  HOME_MAX_PHOTOS_ALT,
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
  type PayloadInputByKind,
  type PayloadKind,
} from './payload';

const KINDS = ['post', 'story', 'media', 'profile', 'storyComment', 'message', 'home'] as const satisfies readonly PayloadKind[];
type Kind = (typeof KINDS)[number];

interface DocLimit {
  readonly minGraphemes: number;
  readonly maxGraphemes: number;
  readonly maxBytes: number;
  /** True when cleanString receives `required = false` (empty optional omitted). */
  readonly optional: boolean;
}

// Documented D14 field limits, written out independently of the module tables.
const DOC_LIMITS = {
  post: {
    text: { minGraphemes: 1, maxGraphemes: 300, maxBytes: 3000, optional: false },
  },
  story: {
    text: { minGraphemes: 0, maxGraphemes: 200, maxBytes: 2000, optional: true },
  },
  media: {
    caption: { minGraphemes: 0, maxGraphemes: 300, maxBytes: 3000, optional: true },
    alt: { minGraphemes: 0, maxGraphemes: 300, maxBytes: 1000, optional: false },
  },
  profile: {
    displayName: { minGraphemes: 1, maxGraphemes: 64, maxBytes: 256, optional: false },
    bio: { minGraphemes: 0, maxGraphemes: 256, maxBytes: 1000, optional: true },
  },
  storyComment: {
    text: { minGraphemes: 1, maxGraphemes: 300, maxBytes: 3000, optional: false },
  },
  message: {
    text: { minGraphemes: 1, maxGraphemes: 1000, maxBytes: 4000, optional: false },
  },
  home: {
    theme: { minGraphemes: 0, maxGraphemes: 32, maxBytes: 128, optional: true },
    headline: { minGraphemes: 0, maxGraphemes: 64, maxBytes: 256, optional: true },
    status: { minGraphemes: 0, maxGraphemes: 64, maxBytes: 256, optional: true },
    description: { minGraphemes: 0, maxGraphemes: 256, maxBytes: 2560, optional: true },
    linkTitle: { minGraphemes: 1, maxGraphemes: 40, maxBytes: 320, optional: false },
    linkUrl: { minGraphemes: 1, maxGraphemes: 512, maxBytes: 512, optional: false },
    photosAlt: { minGraphemes: 0, maxGraphemes: 300, maxBytes: 1000, optional: false },
  },
} as const satisfies Record<Kind, Record<string, DocLimit>>;

// Documented record payload maxLength in UTF-8 bytes. D42 home has a 12000
// record envelope but caps unencrypted JSON at 8900 bytes (ciphertext fits).
const DOC_PAYLOAD_MAX_BYTES: Record<Kind, number> = {
  post: 9000,
  story: 6000,
  media: 20000,
  profile: 4000,
  storyComment: 9000,
  message: 12000,
  home: 8900,
};

const ALLOWED_KEYS: Record<Kind, readonly string[]> = {
  post: ['v', 'text'],
  story: ['v', 'text'],
  media: ['v', 'caption', 'alt'],
  profile: ['v', 'displayName', 'bio'],
  storyComment: ['v', 'text'],
  message: ['v', 'text'],
  home: ['v', 'theme', 'headline', 'status', 'description', 'links', 'photosAlt'],
};

// ---- independent oracles -------------------------------------------------

const oracleSegmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
const oracleEncoder = new TextEncoder();

function oracleGraphemes(value: string): number {
  let count = 0;
  for (const _segment of oracleSegmenter.segment(value)) count += 1;
  return count;
}

function oracleBytes(value: string): number {
  return oracleEncoder.encode(value).length;
}

function isStrippedControlCode(code: number): boolean {
  return code <= 0x08 || (code >= 0x0b && code <= 0x1f) || (code >= 0x7f && code <= 0x9f);
}

// Same documented rule as D14: strip C0 except \n and \t, plus DEL and C1.
function oracleStripControls(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (!isStrippedControlCode(code)) out += value[i];
  }
  return out;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((value, index) => deepEqual(value, b[index]));
  }
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') {
    const aKeys = Object.keys(a).sort();
    const bKeys = Object.keys(b).sort();
    if (aKeys.length !== bKeys.length || aKeys.some((key, index) => key !== bKeys[index])) return false;
    return aKeys.every((key) =>
      deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    );
  }
  return false;
}

function short(value: string): string {
  return value.length > 160 ? `${JSON.stringify(value.slice(0, 160))}...(${value.length} chars)` : JSON.stringify(value);
}

// ---- generators for normalized valid inputs ------------------------------

const ATOMS = [
  'a',
  'Z',
  ' ',
  '\n',
  '\t',
  'e\u0301',
  '\u0301',
  '👨‍👩‍👧‍👦',
  '😀',
  '中',
  '\u0000',
  '\u0007',
  '\u001f',
  '\r',
  '\u007f',
  '\u0080',
  '\u009f',
];

const atomArb = fc.constantFrom(...ATOMS);
const textArb = fc.array(atomArb, { maxLength: 8 }).map((parts) => parts.join(''));
// Prefix with a plain letter so required fields survive control-stripping.
const requiredTextArb = fc.array(atomArb, { maxLength: 8 }).map((parts) => `a${parts.join('')}`);
const optionalTextArb = fc.option(textArb, { nil: undefined });

interface PayloadCase {
  readonly kind: Kind;
  readonly input: unknown;
  readonly blobCount?: number;
  readonly expected: Record<string, unknown>;
}

const postCaseArb: fc.Arbitrary<PayloadCase> = requiredTextArb.map((text) => ({
  kind: 'post',
  input: { text },
  expected: { v: 1, text: oracleStripControls(text) },
}));

const storyCaseArb: fc.Arbitrary<PayloadCase> = optionalTextArb.map((text) => {
  const cleaned = text === undefined ? undefined : oracleStripControls(text);
  const expected: Record<string, unknown> =
    cleaned === undefined || cleaned === '' ? { v: 1 } : { v: 1, text: cleaned };
  return {
    kind: 'story',
    input: text === undefined ? {} : { text },
    expected,
  };
});

const blobCountArb = fc.integer({ min: 1, max: 4 });

const mediaCaseArb: fc.Arbitrary<PayloadCase> = blobCountArb.chain((blobCount) =>
  fc
    .record({
      caption: optionalTextArb,
      alt: fc.option(fc.array(textArb, { minLength: blobCount, maxLength: blobCount }), { nil: undefined }),
    })
    .map(({ caption, alt }) => {
      const input: PayloadInputByKind['media'] = {
        ...(caption !== undefined ? { caption } : {}),
        ...(alt !== undefined ? { alt } : {}),
      };
      const fields: Record<string, unknown> = {};
      if (caption !== undefined) {
        const cleaned = oracleStripControls(caption);
        if (cleaned !== '') fields.caption = cleaned;
      }
      if (alt !== undefined) fields.alt = alt.map((entry) => oracleStripControls(entry));
      return { kind: 'media', input, blobCount, expected: { v: 1, ...fields } };
    }),
);

const profileCaseArb: fc.Arbitrary<PayloadCase> = fc
  .record({ displayName: requiredTextArb, bio: optionalTextArb })
  .map(({ displayName, bio }) => {
    const input: PayloadInputByKind['profile'] = {
      displayName,
      ...(bio !== undefined ? { bio } : {}),
    };
    const fields: Record<string, unknown> = { displayName: oracleStripControls(displayName) };
    if (bio !== undefined) {
      const cleaned = oracleStripControls(bio);
      if (cleaned !== '') fields.bio = cleaned;
    }
    return { kind: 'profile', input, expected: { v: 1, ...fields } };
  });

const storyCommentCaseArb: fc.Arbitrary<PayloadCase> = requiredTextArb.map((text) => ({
  kind: 'storyComment',
  input: { text },
  expected: { v: 1, text: oracleStripControls(text) },
}));

const messageCaseArb: fc.Arbitrary<PayloadCase> = requiredTextArb.map((text) => ({
  kind: 'message',
  input: { text },
  expected: { v: 1, text: oracleStripControls(text) },
}));

const homeSlugArb = fc.array(fc.constantFrom('a', 'b', 'c', '1', '2', '-'), { maxLength: 6 });
const homeLinkArb = fc.record({
  title: requiredTextArb,
  url: homeSlugArb.map((parts) => `https://example.com/${parts.join('')}`),
});
const homeLinksArb = fc.option(fc.array(homeLinkArb, { maxLength: 3 }), { nil: undefined });
const homePhotosAltArb = fc.option(fc.array(textArb, { maxLength: 3 }), { nil: undefined });

const homeCaseArb: fc.Arbitrary<PayloadCase> = fc
  .record({
    theme: optionalTextArb,
    headline: optionalTextArb,
    status: optionalTextArb,
    description: optionalTextArb,
    links: homeLinksArb,
    photosAlt: homePhotosAltArb,
  })
  .map(({ theme, headline, status, description, links, photosAlt }) => {
    const input: PayloadInputByKind['home'] = {};
    const fields: Record<string, unknown> = {};
    for (const [field, value] of [
      ['theme', theme],
      ['headline', headline],
      ['status', status],
      ['description', description],
    ] as const) {
      if (value === undefined) continue;
      (input as Record<string, unknown>)[field] = value;
      const cleaned = oracleStripControls(value);
      if (cleaned !== '') fields[field] = cleaned;
    }
    if (links !== undefined) {
      input.links = links;
      const cleanedLinks = links.map((link) => ({
        title: oracleStripControls(link.title),
        url: oracleStripControls(link.url),
      }));
      if (cleanedLinks.length > 0) fields.links = cleanedLinks;
    }
    if (photosAlt !== undefined) {
      input.photosAlt = photosAlt;
      const cleanedAlt = photosAlt.map((entry) => oracleStripControls(entry));
      if (cleanedAlt.length > 0) fields.photosAlt = cleanedAlt;
    }
    return { kind: 'home', input, expected: { v: 1, ...fields } };
  });

const payloadCaseArb: fc.Arbitrary<PayloadCase> = fc.oneof(
  postCaseArb,
  storyCaseArb,
  mediaCaseArb,
  profileCaseArb,
  storyCommentCaseArb,
  messageCaseArb,
  homeCaseArb,
);

function encodeCase(c: PayloadCase): string {
  switch (c.kind) {
    case 'post':
      return encodePostPayload(c.input as PayloadInputByKind['post']);
    case 'story':
      return encodeStoryPayload(c.input as PayloadInputByKind['story']);
    case 'media':
      return encodeMediaPayload(c.input as PayloadInputByKind['media'], c.blobCount);
    case 'profile':
      return encodeProfilePayload(c.input as PayloadInputByKind['profile']);
    case 'storyComment':
      return encodeStoryCommentPayload(c.input as PayloadInputByKind['storyComment']);
    case 'message':
      return encodeMessagePayload(c.input as PayloadInputByKind['message']);
    case 'home':
      return encodeHomePayload(c.input as PayloadInputByKind['home']);
  }
}

function decodeCase(c: PayloadCase, payload: string): unknown {
  switch (c.kind) {
    case 'post':
      return decodePostPayload(payload);
    case 'story':
      return decodeStoryPayload(payload);
    case 'media':
      return decodeMediaPayload(payload, c.blobCount);
    case 'profile':
      return decodeProfilePayload(payload);
    case 'storyComment':
      return decodeStoryCommentPayload(payload);
    case 'message':
      return decodeMessagePayload(payload);
    case 'home':
      return decodeHomePayload(payload);
  }
}

function decodeByKind(kind: Kind, payload: string, blobCount?: number): unknown {
  switch (kind) {
    case 'post':
      return decodePostPayload(payload);
    case 'story':
      return decodeStoryPayload(payload);
    case 'media':
      return decodeMediaPayload(payload, blobCount);
    case 'profile':
      return decodeProfilePayload(payload);
    case 'storyComment':
      return decodeStoryCommentPayload(payload);
    case 'message':
      return decodeMessagePayload(payload);
    case 'home':
      return decodeHomePayload(payload);
  }
}

function encodeDecodedByKind(kind: Kind, decoded: Record<string, unknown>, blobCount?: number): string {
  switch (kind) {
    case 'post':
      return encodePostPayload(decoded as unknown as PayloadInputByKind['post']);
    case 'story':
      return encodeStoryPayload(decoded as unknown as PayloadInputByKind['story']);
    case 'media':
      return encodeMediaPayload(decoded as unknown as PayloadInputByKind['media'], blobCount);
    case 'profile':
      return encodeProfilePayload(decoded as unknown as PayloadInputByKind['profile']);
    case 'storyComment':
      return encodeStoryCommentPayload(decoded as unknown as PayloadInputByKind['storyComment']);
    case 'message':
      return encodeMessagePayload(decoded as unknown as PayloadInputByKind['message']);
    case 'home':
      return encodeHomePayload(decoded as unknown as PayloadInputByKind['home']);
  }
}

// ---- decode-output contract oracle ---------------------------------------

function limitProblem(value: string, limit: DocLimit): string | undefined {
  if (oracleStripControls(value) !== value) return 'contains a stripped control character';
  const graphemes = oracleGraphemes(value);
  if (graphemes < limit.minGraphemes) return `has ${graphemes} graphemes (< ${limit.minGraphemes})`;
  if (graphemes > limit.maxGraphemes) return `has ${graphemes} graphemes (> ${limit.maxGraphemes})`;
  const bytes = oracleBytes(value);
  if (bytes > limit.maxBytes) return `has ${bytes} UTF-8 bytes (> ${limit.maxBytes})`;
  return undefined;
}

function decodedContractProblem(
  kind: Kind,
  decoded: unknown,
  blobCount: number | undefined,
): string | undefined {
  if (decoded === null || typeof decoded !== 'object' || Array.isArray(decoded)) {
    return 'did not return a plain object';
  }
  const record = decoded as Record<string, unknown>;
  if (record.v !== 1) return `returned v=${String(record.v)}`;
  for (const key of Object.keys(record)) {
    if (!ALLOWED_KEYS[kind].includes(key)) return `returned unknown key "${key}"`;
  }

  const checkField = (field: string, limit: DocLimit): string | undefined => {
    const value = record[field];
    if (typeof value !== 'string') return `field ${field} is not a string`;
    const problem = limitProblem(value, limit);
    if (problem) return `field ${field} ${problem}`;
    if (limit.optional && value === '') return `optional field ${field} was not omitted`;
    return undefined;
  };

  switch (kind) {
    case 'post':
    case 'storyComment':
    case 'message': {
      if (!('text' in record)) return 'required field text is missing';
      return checkField('text', DOC_LIMITS[kind].text);
    }
    case 'story': {
      if (!('text' in record)) return undefined;
      return checkField('text', DOC_LIMITS.story.text);
    }
    case 'profile': {
      if (!('displayName' in record)) return 'required field displayName is missing';
      const nameProblem = checkField('displayName', DOC_LIMITS.profile.displayName);
      if (nameProblem) return nameProblem;
      if (!('bio' in record)) return undefined;
      return checkField('bio', DOC_LIMITS.profile.bio);
    }
    case 'media': {
      if ('caption' in record) {
        const captionProblem = checkField('caption', DOC_LIMITS.media.caption);
        if (captionProblem) return captionProblem;
      }
      if ('alt' in record) {
        const alt = record.alt;
        if (!Array.isArray(alt) || alt.length === 0) return 'field alt must be a non-empty array';
        if (blobCount !== undefined && alt.length !== blobCount) {
          return `field alt length ${alt.length} != blobCount ${blobCount}`;
        }
        for (let index = 0; index < alt.length; index += 1) {
          const entry = alt[index];
          if (typeof entry !== 'string') return `field alt[${index}] is not a string`;
          const problem = limitProblem(entry, DOC_LIMITS.media.alt);
          if (problem) return `field alt[${index}] ${problem}`;
        }
      }
      return undefined;
    }
    case 'home': {
      for (const field of ['theme', 'headline', 'status', 'description'] as const) {
        if (!(field in record)) continue;
        const problem = checkField(field, DOC_LIMITS.home[field]);
        if (problem) return problem;
      }
      if ('links' in record) {
        const links = record.links;
        if (!Array.isArray(links) || links.length === 0) {
          return 'field links must be a non-empty array';
        }
        if (links.length > HOME_MAX_LINKS) return `field links has ${links.length} entries`;
        for (let index = 0; index < links.length; index += 1) {
          const entry = links[index];
          if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
            return `field links[${index}] is not an object`;
          }
          const link = entry as Record<string, unknown>;
          const keys = Object.keys(link).sort();
          if (keys.join(',') !== 'title,url') return `field links[${index}] has keys ${keys.join(',')}`;
          if (typeof link.title !== 'string') return `field links[${index}].title is not a string`;
          const titleProblem = limitProblem(link.title, DOC_LIMITS.home.linkTitle);
          if (titleProblem) return `field links[${index}].title ${titleProblem}`;
          if (typeof link.url !== 'string') return `field links[${index}].url is not a string`;
          const urlProblem = limitProblem(link.url, DOC_LIMITS.home.linkUrl);
          if (urlProblem) return `field links[${index}].url ${urlProblem}`;
          let parsed: URL;
          try {
            parsed = new URL(link.url);
          } catch {
            return `field links[${index}].url is not a URL`;
          }
          if (parsed.protocol !== 'https:') return `field links[${index}].url is not https`;
        }
      }
      if ('photosAlt' in record) {
        const photosAlt = record.photosAlt;
        if (!Array.isArray(photosAlt) || photosAlt.length === 0) {
          return 'field photosAlt must be a non-empty array';
        }
        if (photosAlt.length > HOME_MAX_PHOTOS_ALT) {
          return `field photosAlt has ${photosAlt.length} entries`;
        }
        for (let index = 0; index < photosAlt.length; index += 1) {
          const entry = photosAlt[index];
          if (typeof entry !== 'string') return `field photosAlt[${index}] is not a string`;
          const problem = limitProblem(entry, DOC_LIMITS.home.photosAlt);
          if (problem) return `field photosAlt[${index}] ${problem}`;
        }
      }
      return undefined;
    }
  }
}

// ---- field-limit generator -----------------------------------------------

// Each unit is exactly one grapheme cluster with a known UTF-8 byte count.
const UNIT_TABLE = [
  { unit: 'a', bytes: 1 },
  { unit: '\n', bytes: 1 },
  { unit: '\t', bytes: 1 },
  { unit: 'e\u0301', bytes: 3 },
  { unit: '中', bytes: 3 },
  { unit: '😀', bytes: 4 },
  { unit: '👨‍👩‍👧‍👦', bytes: 25 },
] as const;

interface FieldSpec {
  readonly label: string;
  readonly limit: DocLimit;
  readonly encode: (candidate: string) => string;
  readonly decode: (encoded: string) => unknown;
  readonly expected: (cleaned: string | undefined) => Record<string, unknown>;
}

const FIELD_SPECS: readonly FieldSpec[] = [
  {
    label: 'post.text',
    limit: DOC_LIMITS.post.text,
    encode: (candidate) => encodePostPayload({ text: candidate }),
    decode: (encoded) => decodePostPayload(encoded),
    expected: (cleaned) => ({ v: 1, text: cleaned as string }),
  },
  {
    label: 'story.text',
    limit: DOC_LIMITS.story.text,
    encode: (candidate) => encodeStoryPayload({ text: candidate }),
    decode: (encoded) => decodeStoryPayload(encoded),
    expected: (cleaned) => (cleaned === undefined ? { v: 1 } : { v: 1, text: cleaned }),
  },
  {
    label: 'media.caption',
    limit: DOC_LIMITS.media.caption,
    encode: (candidate) => encodeMediaPayload({ caption: candidate }),
    decode: (encoded) => decodeMediaPayload(encoded),
    expected: (cleaned) => (cleaned === undefined ? { v: 1 } : { v: 1, caption: cleaned }),
  },
  {
    label: 'media.alt',
    limit: DOC_LIMITS.media.alt,
    encode: (candidate) => encodeMediaPayload({ alt: [candidate] }, 1),
    decode: (encoded) => decodeMediaPayload(encoded, 1),
    expected: (cleaned) => ({ v: 1, alt: [cleaned as string] }),
  },
  {
    label: 'profile.displayName',
    limit: DOC_LIMITS.profile.displayName,
    encode: (candidate) => encodeProfilePayload({ displayName: candidate }),
    decode: (encoded) => decodeProfilePayload(encoded),
    expected: (cleaned) => ({ v: 1, displayName: cleaned as string }),
  },
  {
    label: 'profile.bio',
    limit: DOC_LIMITS.profile.bio,
    encode: (candidate) => encodeProfilePayload({ displayName: 'A', bio: candidate }),
    decode: (encoded) => decodeProfilePayload(encoded),
    expected: (cleaned) =>
      cleaned === undefined ? { v: 1, displayName: 'A' } : { v: 1, displayName: 'A', bio: cleaned },
  },
  {
    label: 'storyComment.text',
    limit: DOC_LIMITS.storyComment.text,
    encode: (candidate) => encodeStoryCommentPayload({ text: candidate }),
    decode: (encoded) => decodeStoryCommentPayload(encoded),
    expected: (cleaned) => ({ v: 1, text: cleaned as string }),
  },
  {
    label: 'message.text',
    limit: DOC_LIMITS.message.text,
    encode: (candidate) => encodeMessagePayload({ text: candidate }),
    decode: (encoded) => decodeMessagePayload(encoded),
    expected: (cleaned) => ({ v: 1, text: cleaned as string }),
  },
  {
    label: 'home.theme',
    limit: DOC_LIMITS.home.theme,
    encode: (candidate) => encodeHomePayload({ theme: candidate }),
    decode: (encoded) => decodeHomePayload(encoded),
    expected: (cleaned) => (cleaned === undefined ? { v: 1 } : { v: 1, theme: cleaned }),
  },
  {
    label: 'home.headline',
    limit: DOC_LIMITS.home.headline,
    encode: (candidate) => encodeHomePayload({ headline: candidate }),
    decode: (encoded) => decodeHomePayload(encoded),
    expected: (cleaned) => (cleaned === undefined ? { v: 1 } : { v: 1, headline: cleaned }),
  },
  {
    label: 'home.status',
    limit: DOC_LIMITS.home.status,
    encode: (candidate) => encodeHomePayload({ status: candidate }),
    decode: (encoded) => decodeHomePayload(encoded),
    expected: (cleaned) => (cleaned === undefined ? { v: 1 } : { v: 1, status: cleaned }),
  },
  {
    label: 'home.description',
    limit: DOC_LIMITS.home.description,
    encode: (candidate) => encodeHomePayload({ description: candidate }),
    decode: (encoded) => decodeHomePayload(encoded),
    expected: (cleaned) =>
      cleaned === undefined ? { v: 1 } : { v: 1, description: cleaned },
  },
  {
    label: 'home.links.title',
    limit: DOC_LIMITS.home.linkTitle,
    encode: (candidate) =>
      encodeHomePayload({ links: [{ title: candidate, url: 'https://example.com/' }] }),
    decode: (encoded) => decodeHomePayload(encoded),
    expected: (cleaned) => ({
      v: 1,
      links: [{ title: cleaned as string, url: 'https://example.com/' }],
    }),
  },
  {
    label: 'home.photosAlt',
    limit: DOC_LIMITS.home.photosAlt,
    encode: (candidate) => encodeHomePayload({ photosAlt: [candidate] }),
    decode: (encoded) => decodeHomePayload(encoded),
    expected: (cleaned) => ({ v: 1, photosAlt: [cleaned as string] }),
  },
];

const controlNoiseArb = fc
  .array(fc.constantFrom('\u0000', '\u0007', '\u001f', '\r', '\u007f', '\u0080', '\u009f'), {
    maxLength: 2,
  })
  .map((parts) => parts.join(''));

interface FieldCandidate {
  readonly spec: FieldSpec;
  readonly candidate: string;
}

const fieldCandidateArb: fc.Arbitrary<FieldCandidate> = fc
  .constantFrom(...FIELD_SPECS.map((_, index) => index))
  .chain((index) => {
    const spec = FIELD_SPECS[index] as FieldSpec;
    const maxGraphemes = spec.limit.maxGraphemes;
    const maxBytes = spec.limit.maxBytes;
    const byteBoundaryCounts = UNIT_TABLE.flatMap((entry) => {
      const boundary = Math.floor(maxBytes / entry.bytes);
      return [boundary - 1, boundary, boundary + 1];
    });
    const boundaryCounts = [
      ...new Set([maxGraphemes - 1, maxGraphemes, maxGraphemes + 1, ...byteBoundaryCounts]),
    ]
      .filter((count) => count >= 0)
      .sort((a, b) => a - b);
    const countArb = fc.oneof(
      { weight: 2, arbitrary: fc.integer({ min: 0, max: Math.min(maxGraphemes + 2, 8) }) },
      { weight: 4, arbitrary: fc.constantFrom(...boundaryCounts) },
    );
    return fc
      .tuple(fc.constantFrom(...UNIT_TABLE), countArb, controlNoiseArb, controlNoiseArb)
      .map(([unit, count, before, after]) => ({
        spec,
        candidate: `${before}${unit.unit.repeat(count)}${after}`,
      }));
  });

// ---- generators for arbitrary decode input -------------------------------

const primitiveArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.string({ maxLength: 30 }),
  fc.integer({ min: -10, max: 10 }),
  fc.boolean(),
  fc.constant(null),
);

const jsonValueArb: fc.Arbitrary<unknown> = fc.oneof(
  primitiveArb,
  fc.array(primitiveArb, { maxLength: 4 }),
  fc.dictionary(fc.string({ maxLength: 6 }), primitiveArb, { maxKeys: 3 }),
);

const vChoiceArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constant(1),
  fc.constant(0),
  fc.constant(2),
  fc.constant('1'),
  fc.constant(null),
);

const jsonRecordPayloadArb: fc.Arbitrary<string> = fc
  .record({
    fields: fc.dictionary(
      fc.constantFrom(
        'text',
        'caption',
        'alt',
        'displayName',
        'bio',
        'theme',
        'headline',
        'status',
        'description',
        'links',
        'photosAlt',
        'extra',
        'x',
      ),
      jsonValueArb,
      { maxKeys: 4 },
    ),
    vChoice: fc.option(vChoiceArb, { nil: undefined }),
  })
  .map(({ fields, vChoice }) => JSON.stringify(vChoice === undefined ? fields : { v: vChoice, ...fields }));

const enc1PayloadArb: fc.Arbitrary<string> = fc.string({ maxLength: 60 }).map((body) => `enc1:${body}`);

const overMaxPayloadArb: fc.Arbitrary<string> = fc.constantFrom(
  ...KINDS.map((kind) => `{"v":1}${' '.repeat(DOC_PAYLOAD_MAX_BYTES[kind])}`),
);

const malformedPayloadArb: fc.Arbitrary<string> = fc.constantFrom(
  '',
  'not json',
  '{',
  '[]',
  'null',
  '"text"',
  '42',
  'true',
  '{"v":1}',
  '{"v":2,"text":"x"}',
  '{"v":"1","text":"x"}',
  '{"v":1,"text":42}',
  '{"v":1,"text":"x","extra":true}',
  '{"v":1,"text":"x"} trailing',
  'enc1:AAAA',
);

// Valid encodings of every kind, so law 3's accept/re-encode branch is reached
// for post, story, media, profile and storyComment instead of being vacuous.
const validEncodedPayloadArb: fc.Arbitrary<string> = payloadCaseArb.map(encodeCase);

const arbitraryPayloadArb: fc.Arbitrary<string> = fc.oneof(
  { weight: 4, arbitrary: validEncodedPayloadArb },
  { weight: 4, arbitrary: fc.string({ maxLength: 120 }) },
  { weight: 4, arbitrary: jsonRecordPayloadArb },
  { weight: 1, arbitrary: enc1PayloadArb },
  { weight: 1, arbitrary: overMaxPayloadArb },
  { weight: 1, arbitrary: malformedPayloadArb },
);

// ---- laws ----------------------------------------------------------------

describe('payload properties (D14)', () => {
  it('law 1: encode/decode round-trips normalized input and re-encoding is idempotent', async () => {
    await fc.assert(
      fc.property(payloadCaseArb, (payloadCase) => {
        const encoded = encodeCase(payloadCase);
        const decoded = decodeCase(payloadCase, encoded);
        if (!deepEqual(decoded, payloadCase.expected)) {
          throw new Error(
            `round-trip mismatch for ${payloadCase.kind}: encoded=${short(encoded)} decoded=${JSON.stringify(decoded)} expected=${JSON.stringify(payloadCase.expected)}`,
          );
        }
        const reencoded = encodeCase({ ...payloadCase, input: decoded });
        if (reencoded !== encoded) {
          throw new Error(
            `re-encoding is not idempotent for ${payloadCase.kind}: ${short(encoded)} -> ${short(reencoded)}`,
          );
        }
        if (!deepEqual(decodeCase(payloadCase, reencoded), payloadCase.expected)) {
          throw new Error(`decoding re-encoded ${payloadCase.kind} payload changed the value`);
        }
      }),
      { numRuns: 150 },
    );
  });

  it('law 2: encoded form is canonical JSON with only documented keys, no stripped controls and within byte max', async () => {
    await fc.assert(
      fc.property(payloadCaseArb, (payloadCase) => {
        const encoded = encodeCase(payloadCase);
        const bytes = oracleBytes(encoded);
        const maxBytes = DOC_PAYLOAD_MAX_BYTES[payloadCase.kind];
        if (bytes > maxBytes) {
          throw new Error(`${payloadCase.kind} payload has ${bytes} bytes (> ${maxBytes})`);
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(encoded);
        } catch {
          throw new Error(`${payloadCase.kind} encoded payload is not valid JSON: ${short(encoded)}`);
        }
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error(`${payloadCase.kind} encoded payload is not a JSON object: ${short(encoded)}`);
        }
        const record = parsed as Record<string, unknown>;
        if (record.v !== 1) {
          throw new Error(`${payloadCase.kind} encoded payload v is ${String(record.v)}`);
        }
        for (const key of Object.keys(record)) {
          if (!ALLOWED_KEYS[payloadCase.kind].includes(key)) {
            throw new Error(`${payloadCase.kind} encoded payload has unexpected key "${key}"`);
          }
        }
        if (!deepEqual(record, payloadCase.expected)) {
          throw new Error(
            `encoded JSON mismatch for ${payloadCase.kind}: ${JSON.stringify(record)} != ${JSON.stringify(payloadCase.expected)}`,
          );
        }
        const problem = decodedContractProblem(payloadCase.kind, record, payloadCase.blobCount);
        if (problem) throw new Error(`encoded ${payloadCase.kind} payload ${problem}`);
        // Check every string value (including alt/link entries) is control-clean.
        for (const value of Object.values(record)) {
          if (typeof value === 'string' && oracleStripControls(value) !== value) {
            throw new Error(`${payloadCase.kind} encoded payload retains a stripped control character`);
          }
          if (Array.isArray(value)) {
            for (const entry of value) {
              if (typeof entry === 'string' && oracleStripControls(entry) !== entry) {
                throw new Error(`${payloadCase.kind} alt entry retains a stripped control character`);
              }
              if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) {
                for (const nested of Object.values(entry)) {
                  if (typeof nested === 'string' && oracleStripControls(nested) !== nested) {
                    throw new Error(
                      `${payloadCase.kind} link entry retains a stripped control character`,
                    );
                  }
                }
              }
            }
          }
        }
      }),
      { numRuns: 150 },
    );
  });

  it('law 3: arbitrary decode inputs either throw PayloadError or return a value that re-encodes within documented limits', async () => {
    const blobCountOptionArb = fc.option(blobCountArb, { nil: undefined });
    await fc.assert(
      fc.property(arbitraryPayloadArb, blobCountOptionArb, (payload, blobCountOption) => {
        for (const kind of KINDS) {
          const blobCount = kind === 'media' ? blobCountOption : undefined;
          let decoded: unknown;
          try {
            decoded = decodeByKind(kind, payload, blobCount);
          } catch (error) {
            if (!(error instanceof PayloadError)) {
              throw new Error(
                `decode(${kind}) threw ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)} for payload ${short(payload)}`,
              );
            }
            continue;
          }
          const problem = decodedContractProblem(kind, decoded, blobCount);
          if (problem) {
            throw new Error(`decode(${kind}) accepted payload ${short(payload)} but ${problem}`);
          }
          const record = decoded as Record<string, unknown>;
          let reencoded: string;
          try {
            reencoded = encodeDecodedByKind(kind, record, blobCount);
          } catch (error) {
            throw new Error(
              `re-encoding accepted decode(${kind}) failed for payload ${short(payload)}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
          if (oracleBytes(reencoded) > DOC_PAYLOAD_MAX_BYTES[kind]) {
            throw new Error(
              `re-encoded ${kind} payload exceeds ${DOC_PAYLOAD_MAX_BYTES[kind]} bytes for input ${short(payload)}`,
            );
          }
          let decodedAgain: unknown;
          try {
            decodedAgain = decodeByKind(kind, reencoded, blobCount);
          } catch (error) {
            throw new Error(
              `re-decoding canonical ${kind} payload failed for input ${short(payload)}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
          if (!deepEqual(decodedAgain, decoded)) {
            throw new Error(`decode(encode(decode(x))) is not stable for ${kind} on ${short(payload)}`);
          }
        }
      }),
      { numRuns: 150 },
    );
  });

  it('law 4: documented grapheme/byte limits and media blob/alt boundaries are enforced', async () => {
    await fc.assert(
      fc.property(fieldCandidateArb, ({ spec, candidate }) => {
        const cleaned = oracleStripControls(candidate);
        let shouldSucceed: boolean;
        let expectedValue: string | undefined;
        if (spec.limit.optional && cleaned === '') {
          shouldSucceed = true;
          expectedValue = undefined;
        } else {
          const graphemes = oracleGraphemes(cleaned);
          const bytes = oracleBytes(cleaned);
          shouldSucceed =
            graphemes >= spec.limit.minGraphemes &&
            graphemes <= spec.limit.maxGraphemes &&
            bytes <= spec.limit.maxBytes;
          expectedValue = cleaned;
        }

        let encoded: string | undefined;
        try {
          encoded = spec.encode(candidate);
        } catch (error) {
          if (!(error instanceof PayloadError)) {
            throw new Error(
              `${spec.label} threw ${error instanceof Error ? error.name : String(error)} for candidate ${short(candidate)}`,
            );
          }
          if (shouldSucceed) {
            throw new Error(
              `${spec.label} unexpectedly rejected candidate ${short(candidate)} (${cleaned.length} chars, ${oracleGraphemes(cleaned)} graphemes, ${oracleBytes(cleaned)} bytes)`,
            );
          }
          return;
        }
        if (!shouldSucceed) {
          throw new Error(
            `${spec.label} unexpectedly accepted over-limit candidate ${short(candidate)} (${oracleGraphemes(cleaned)} graphemes, ${oracleBytes(cleaned)} bytes): ${short(encoded)}`,
          );
        }
        const decoded = spec.decode(encoded);
        const expected = spec.expected(expectedValue);
        if (!deepEqual(decoded, expected)) {
          throw new Error(
            `${spec.label} normalized mismatch: got ${JSON.stringify(decoded)}, expected ${JSON.stringify(expected)}`,
          );
        }
      }),
      { numRuns: 160 },
    );

    // Blob count must be an integer in 1..4; alt array length must equal it.
    const rawBlobCountArb = fc.oneof(
      fc.integer({ min: -2, max: 6 }),
      fc.constantFrom(1.5, -0.5, 2.0001, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
    );
    await fc.assert(
      fc.property(rawBlobCountArb, (blobCount) => {
        const valid = Number.isInteger(blobCount) && blobCount >= 1 && blobCount <= 4;
        const expectPayloadError = (fn: () => unknown, label: string): void => {
          let threw = false;
          let error: unknown;
          try {
            fn();
          } catch (caught) {
            threw = true;
            error = caught;
          }
          if (!valid) {
            if (!threw) throw new Error(`${label} accepted invalid blobCount ${String(blobCount)}`);
            if (!(error instanceof PayloadError)) {
              throw new Error(`${label} threw non-PayloadError for blobCount ${String(blobCount)}: ${String(error)}`);
            }
          } else if (threw) {
            throw new Error(`${label} rejected valid blobCount ${String(blobCount)}: ${String(error)}`);
          }
        };
        expectPayloadError(() => encodeMediaPayload({ caption: 'x' }, blobCount), 'encodeMediaPayload');
        expectPayloadError(() => decodeMediaPayload('{"v":1,"caption":"x"}', blobCount), 'decodeMediaPayload');

        if (valid) {
          const matching = Array.from({ length: blobCount }, (_, index) => `alt-${index}`);
          const encoded = encodeMediaPayload({ alt: matching }, blobCount);
          if (!deepEqual(JSON.parse(encoded).alt, matching)) {
            throw new Error('encodeMediaPayload did not preserve matching alt entries');
          }
          if (!deepEqual(decodeMediaPayload(encoded, blobCount).alt, matching)) {
            throw new Error('decodeMediaPayload did not preserve matching alt entries');
          }
          const tooMany = Array.from({ length: blobCount + 1 }, () => 'a');
          for (const badAlt of [tooMany, blobCount > 1 ? tooMany.slice(0, blobCount - 1) : []]) {
            let encodeThrew = false;
            let decodeThrew = false;
            try {
              encodeMediaPayload({ alt: badAlt }, blobCount);
            } catch (error) {
              encodeThrew = error instanceof PayloadError;
              if (!encodeThrew) throw new Error(`encode alt mismatch threw ${String(error)}`);
            }
            try {
              decodeMediaPayload(JSON.stringify({ v: 1, alt: badAlt }), blobCount);
            } catch (error) {
              decodeThrew = error instanceof PayloadError;
              if (!decodeThrew) throw new Error(`decode alt mismatch threw ${String(error)}`);
            }
            if (!encodeThrew || !decodeThrew) {
              throw new Error(
                `alt length ${badAlt.length} vs blobCount ${blobCount} was not rejected by both encode and decode`,
              );
            }
          }
        }
      }),
      { numRuns: 120 },
    );
  });

  it('law 5: encodePayload/decodePayload/validatePayload dispatch agrees with per-kind helpers; unknown kind throws PayloadError', async () => {
    await fc.assert(
      fc.property(payloadCaseArb, (payloadCase) => {
        const directEncoded = encodeCase(payloadCase);
        const genericEncoded = encodePayload(payloadCase.kind, payloadCase.input as PayloadInputByKind[Kind]);
        if (genericEncoded !== directEncoded) {
          throw new Error(
            `${payloadCase.kind} generic encode differs: ${short(genericEncoded)} != ${short(directEncoded)}`,
          );
        }
        const directDecoded = decodeCase(payloadCase, directEncoded);
        const genericDecoded = decodePayload(payloadCase.kind, directEncoded);
        if (!deepEqual(genericDecoded, directDecoded)) {
          throw new Error(`${payloadCase.kind} generic decode differs from per-kind decode`);
        }
        if (!deepEqual(genericDecoded, payloadCase.expected)) {
          throw new Error(`${payloadCase.kind} generic decode mismatch with normalized input`);
        }
        const validated = validatePayload(payloadCase.kind, directEncoded);
        if (!deepEqual(validated, genericDecoded)) {
          throw new Error(`${payloadCase.kind} validatePayload differs from decodePayload`);
        }
      }),
      { numRuns: 150 },
    );

    const knownKinds: ReadonlySet<string> = new Set(KINDS);
    const unknownKindArb = fc.oneof(
      fc.constantFrom('reply', 'member', 'POST', 'media ', '', '__proto__', 'constructor', 'toString'),
      fc.string({ minLength: 1, maxLength: 12 }),
    );
    await fc.assert(
      fc.property(unknownKindArb, (kind) => {
        if (knownKinds.has(kind)) return;
        const calls: Array<[string, () => unknown]> = [
          [
            'encodePayload',
            () => encodePayload(kind as PayloadKind, { text: 'x' } as PayloadInputByKind[Kind]),
          ],
          ['decodePayload', () => decodePayload(kind as PayloadKind, '{"v":1,"text":"x"}')],
          ['validatePayload', () => validatePayload(kind as PayloadKind, '{"v":1,"text":"x"}')],
        ];
        for (const [label, call] of calls) {
          let threw = false;
          let error: unknown;
          try {
            call();
          } catch (caught) {
            threw = true;
            error = caught;
          }
          if (!threw) {
            throw new Error(`${label} accepted unknown kind ${JSON.stringify(kind)}`);
          }
          if (!(error instanceof PayloadError)) {
            throw new Error(`${label} threw non-PayloadError for unknown kind ${JSON.stringify(kind)}`);
          }
        }
      }),
      { numRuns: 120 },
    );
  });
});

// ---- deterministic edges ------------------------------------------------

describe('payload deterministic edges (D14)', () => {
  it('exported constants match the documented D14 literals', () => {
    expect(PAYLOAD_MAX_LENGTH).toEqual({
      post: 9000,
      story: 6000,
      media: 20000,
      profile: 4000,
      storyComment: 9000,
      message: 12000,
      home: 12000,
    });
    expect(PAYLOAD_LIMITS).toEqual({
      post: { text: { minGraphemes: 1, maxGraphemes: 300, maxBytes: 3000 } },
      story: { text: { minGraphemes: 0, maxGraphemes: 200, maxBytes: 2000 } },
      media: {
        caption: { minGraphemes: 0, maxGraphemes: 300, maxBytes: 3000 },
        alt: { minGraphemes: 0, maxGraphemes: 300, maxBytes: 1000 },
      },
      profile: {
        displayName: { minGraphemes: 1, maxGraphemes: 64, maxBytes: 256 },
        bio: { minGraphemes: 0, maxGraphemes: 256, maxBytes: 1000 },
      },
      storyComment: { text: { minGraphemes: 1, maxGraphemes: 300, maxBytes: 3000 } },
      message: { text: { minGraphemes: 1, maxGraphemes: 1000, maxBytes: 4000 } },
      home: {
        theme: { minGraphemes: 0, maxGraphemes: 32, maxBytes: 128 },
        headline: { minGraphemes: 0, maxGraphemes: 64, maxBytes: 256 },
        status: { minGraphemes: 0, maxGraphemes: 64, maxBytes: 256 },
        description: { minGraphemes: 0, maxGraphemes: 256, maxBytes: 2560 },
        linkTitle: { minGraphemes: 1, maxGraphemes: 40, maxBytes: 320 },
        linkUrl: { minGraphemes: 1, maxGraphemes: 512, maxBytes: 512 },
        photosAlt: { minGraphemes: 0, maxGraphemes: 300, maxBytes: 1000 },
      },
    });
    expect(ENC1_PREFIX).toBe('enc1:');
  });

  it('length, stripping and unit-table helpers match documented semantics', () => {
    expect(countGraphemes('')).toBe(0);
    expect(countGraphemes('e\u0301')).toBe(1);
    expect(countGraphemes('👨‍👩‍👧‍👦')).toBe(1);
    expect(countGraphemes('a\u0301b')).toBe(2);
    expect(utf8ByteLength('é')).toBe(2);
    expect(utf8ByteLength('😀')).toBe(4);
    expect(utf8ByteLength('👨‍👩‍👧‍👦')).toBe(25);
    expect(stripControlCharacters('a\nb\tc')).toBe('a\nb\tc');
    expect(stripControlCharacters('a\u0000b\u0007c\u001Fd\u007Fe\u0080f\rg')).toBe('abcdefg');

    for (const sample of ['', 'a\nb\tc', 'a\u0000b\u0007c\u001Fd\u007Fe\u0080f\rg', 'e\u0301👨‍👩‍👧‍👦']) {
      expect(stripControlCharacters(sample)).toBe(oracleStripControls(sample));
      expect(countGraphemes(sample)).toBe(oracleGraphemes(sample));
      expect(utf8ByteLength(sample)).toBe(oracleBytes(sample));
    }
    for (const entry of UNIT_TABLE) {
      expect(oracleGraphemes(entry.unit)).toBe(1);
      expect(oracleBytes(entry.unit)).toBe(entry.bytes);
    }
  });

  it('documented field boundaries accept the exact limit and reject one past it', () => {
    expect(decodePostPayload(encodePostPayload({ text: 'a'.repeat(300) })).text).toHaveLength(300);
    expect(() => encodePostPayload({ text: 'a'.repeat(301) })).toThrow(PayloadError);
    const heavyPost = '👨‍👩‍👧‍👦'.repeat(200);
    expect(countGraphemes(heavyPost)).toBe(200);
    expect(utf8ByteLength(heavyPost)).toBe(5000);
    expect(() => encodePostPayload({ text: heavyPost })).toThrow(PayloadError);

    const heavyStory = '👨‍👩‍👧‍👦'.repeat(120);
    expect(countGraphemes(heavyStory)).toBeLessThanOrEqual(200);
    expect(utf8ByteLength(heavyStory)).toBeGreaterThan(2000);
    expect(() => encodeStoryPayload({ text: heavyStory })).toThrow(PayloadError);

    expect(encodeStoryPayload({})).toBe('{"v":1}');
    expect(encodeStoryPayload({ text: '\u0000\u0007\r' })).toBe('{"v":1}');

    expect(decodeProfilePayload(encodeProfilePayload({ displayName: 'a'.repeat(64) })).displayName).toHaveLength(64);
    expect(() => encodeProfilePayload({ displayName: 'a'.repeat(65) })).toThrow(PayloadError);
    expect(() => encodeProfilePayload({ displayName: '👨‍👩‍👧‍👦'.repeat(11) })).toThrow(PayloadError);
    expect(encodeProfilePayload({ displayName: 'A', bio: '\u0000' })).toBe('{"v":1,"displayName":"A"}');
    expect(
      decodeProfilePayload(encodeProfilePayload({ displayName: 'A', bio: 'a'.repeat(256) })).bio,
    ).toHaveLength(256);
    expect(() => encodeProfilePayload({ displayName: 'A', bio: 'a'.repeat(257) })).toThrow(PayloadError);

    expect(encodeMediaPayload({ alt: [''] }, 1)).toBe('{"v":1,"alt":[""]}');
    expect(decodeMediaPayload('{"v":1,"alt":[""]}', 1).alt).toEqual(['']);
    expect(() => encodeMediaPayload({ alt: [] })).toThrow(PayloadError);
    expect(() => encodeMediaPayload({ alt: ['a', 'b'] }, 1)).toThrow(PayloadError);
    expect(() => decodeMediaPayload('{"v":1,"alt":["a"]}', 2)).toThrow(PayloadError);

    for (const bad of [0, -1, 5, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => encodeMediaPayload({ caption: 'x' }, bad)).toThrow(PayloadError);
      expect(() => decodeMediaPayload('{"v":1,"caption":"x"}', bad)).toThrow(PayloadError);
    }
    for (const good of [1, 2, 3, 4]) {
      expect(decodeMediaPayload(encodeMediaPayload({ caption: 'x' }, good), good)).toEqual({
        v: 1,
        caption: 'x',
      });
    }

    expect(() => encodeStoryCommentPayload({ text: '' })).toThrow(PayloadError);
    expect(() => encodeStoryCommentPayload({ text: 'a'.repeat(301) })).toThrow(PayloadError);
    expect(decodeStoryCommentPayload(encodeStoryCommentPayload({ text: 'a'.repeat(300) })).text).toHaveLength(300);

    expect(() => encodeMessagePayload({ text: '' })).toThrow(PayloadError);
    expect(() => encodeMessagePayload({ text: 'a'.repeat(1001) })).toThrow(PayloadError);
    expect(decodeMessagePayload(encodeMessagePayload({ text: 'a'.repeat(1000) })).text).toHaveLength(1000);
    expect(() => encodeMessagePayload({ text: '👨‍👩‍👧‍👦'.repeat(161) })).toThrow(PayloadError);
    expect(decodeMessagePayload(encodeMessagePayload({ text: '👨‍👩‍👧‍👦'.repeat(160) })).text).toHaveLength(
      '👨‍👩‍👧‍👦'.repeat(160).length,
    );
  });

  it('enc1:, malformed envelopes, wrong types and over-limit payloads throw only PayloadError', () => {
    const ciphertext = 'enc1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    for (const kind of KINDS) {
      expect(() => decodeByKind(kind, ciphertext)).toThrow(PayloadError);
    }
    expect(() => decodePayload('post', ciphertext)).toThrow(PayloadError);
    expect(() => validatePayload('profile', ciphertext)).toThrow(PayloadError);

    const universallyBad = [
      '',
      'not json',
      '[]',
      'null',
      '"text"',
      '42',
      'true',
      '{"v":2,"text":"x"}',
      '{"v":"1","text":"x"}',
      '{"v":1,"text":42}',
      '{"v":1,"text":"x","extra":true}',
      '{"v":1,"text":"x"} trailing',
    ];
    for (const payload of universallyBad) {
      for (const kind of KINDS) {
        expect(() => decodeByKind(kind, payload), `${kind} should reject ${short(payload)}`).toThrow(
          PayloadError,
        );
      }
    }
    for (const kind of KINDS) {
      const overLimit = `{"v":1}${' '.repeat(DOC_PAYLOAD_MAX_BYTES[kind])}`;
      expect(() => decodeByKind(kind, overLimit)).toThrow(PayloadError);
    }
    expect(() => decodeMediaPayload('{"v":1,"alt":"nope"}')).toThrow(PayloadError);
    expect(() => decodeMediaPayload('{"v":1,"alt":[7]}')).toThrow(PayloadError);
    expect(() => decodeProfilePayload('{"v":1,"displayName":"A","bio":7}')).toThrow(PayloadError);
    expect(() => decodeStoryPayload('{"v":1,"text":5}')).toThrow(PayloadError);
  });

  it('record payload envelope accepts exactly the documented max bytes and rejects one past it per kind', () => {
    const minimal: Record<Kind, { readonly input: unknown; readonly decoded: Record<string, unknown> }> = {
      post: { input: { text: 'x' }, decoded: { v: 1, text: 'x' } },
      story: { input: { text: 'x' }, decoded: { v: 1, text: 'x' } },
      media: { input: { caption: 'x' }, decoded: { v: 1, caption: 'x' } },
      profile: { input: { displayName: 'x' }, decoded: { v: 1, displayName: 'x' } },
      storyComment: { input: { text: 'x' }, decoded: { v: 1, text: 'x' } },
      message: { input: { text: 'x' }, decoded: { v: 1, text: 'x' } },
      home: { input: {}, decoded: { v: 1 } },
    };
    for (const kind of KINDS) {
      const max = DOC_PAYLOAD_MAX_BYTES[kind];
      const encoded = encodePayload(kind, minimal[kind].input as PayloadInputByKind[Kind]);
      const baseBytes = oracleBytes(encoded);
      expect(baseBytes).toBeLessThan(max);
      for (const bytes of [max - 1, max]) {
        const padded = encoded + ' '.repeat(bytes - baseBytes);
        if (oracleBytes(padded) !== bytes) throw new Error(`${kind} padding assumption failed`);
        expect(decodeByKind(kind, padded), `${kind} should accept ${bytes} bytes`).toEqual(
          minimal[kind].decoded,
        );
        expect(validatePayload(kind, padded)).toEqual(minimal[kind].decoded);
      }
      const tooLong = encoded + ' '.repeat(max + 1 - baseBytes);
      if (oracleBytes(tooLong) !== max + 1) throw new Error(`${kind} padding assumption failed`);
      expect(() => decodeByKind(kind, tooLong), `${kind} should reject ${max + 1} bytes`).toThrow(
        PayloadError,
      );
    }
  });
});
