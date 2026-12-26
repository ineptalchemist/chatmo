// D14 payload helpers (shared contract, D38): the opaque `payload` string carried by every content
// record is either `{ "v": 1, ... }` JSON (unencrypted) or, later, ciphertext
// with an `enc1:` marker. App-edge validation lives here so Lexicons stay
// stable when payload fields evolve (D11/D14).
// Tests: payload.test.ts, payload.properties.unit.test.ts.
export const ENC1_PREFIX = 'enc1:';

export class PayloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PayloadError';
  }
}

export type PayloadKind = 'post' | 'story' | 'media' | 'profile' | 'storyComment' | 'message' | 'home';

export interface PostPayload {
  v: 1;
  text: string;
}

export interface StoryPayload {
  v: 1;
  text?: string;
}

export interface MediaPayload {
  v: 1;
  caption?: string;
  alt?: string[];
}

export interface ProfilePayload {
  v: 1;
  displayName: string;
  bio?: string;
}

export interface StoryCommentPayload {
  v: 1;
  text: string;
}

export interface MessagePayload {
  v: 1;
  text: string;
}

export interface HomeLink {
  title: string;
  url: string;
}

export interface HomePayload {
  v: 1;
  theme?: string;
  headline?: string;
  status?: string;
  description?: string;
  links?: HomeLink[];
  photosAlt?: string[];
}

export interface HomePayloadInput {
  theme?: string;
  headline?: string;
  status?: string;
  description?: string;
  links?: HomeLink[];
  photosAlt?: string[];
}

export interface PayloadByKind {
  post: PostPayload;
  story: StoryPayload;
  media: MediaPayload;
  profile: ProfilePayload;
  storyComment: StoryCommentPayload;
  message: MessagePayload;
  home: HomePayload;
}

export interface PayloadInputByKind {
  post: { text: string };
  story: { text?: string };
  media: { caption?: string; alt?: string[] };
  profile: { displayName: string; bio?: string };
  storyComment: { text: string };
  message: { text: string };
  home: HomePayloadInput;
}

export type PayloadOf<K extends PayloadKind> = PayloadByKind[K];
export type PayloadInputOf<K extends PayloadKind> = PayloadInputByKind[K];

// The envelope `payload` maxLength from each D14 lexicon, counted in UTF-8
// bytes, budgeted for the base64 ciphertext form as well as plain JSON.
export const PAYLOAD_MAX_LENGTH: Record<PayloadKind, number> = {
  post: 9000,
  story: 6000,
  media: 20000,
  profile: 4000,
  storyComment: 9000,
  message: 12000,
  home: 12000,
};

// D42: home payload JSON is capped below its 12000-byte record envelope so a
// future D14 ciphertext (5 + 4*ceil((JSON + 28)/3)) stays <= 11909 bytes.
export const HOME_PAYLOAD_MAX_JSON_BYTES = 8900;
export const HOME_MAX_LINKS = 6;
export const HOME_MAX_PHOTOS_ALT = 4;

export interface StringLimit {
  minGraphemes: number;
  maxGraphemes: number;
  maxBytes: number;
}

export const PAYLOAD_LIMITS = {
  post: {
    text: { minGraphemes: 1, maxGraphemes: 300, maxBytes: 3000 },
  },
  story: {
    text: { minGraphemes: 0, maxGraphemes: 200, maxBytes: 2000 },
  },
  media: {
    caption: { minGraphemes: 0, maxGraphemes: 300, maxBytes: 3000 },
    alt: { minGraphemes: 0, maxGraphemes: 300, maxBytes: 1000 },
  },
  profile: {
    displayName: { minGraphemes: 1, maxGraphemes: 64, maxBytes: 256 },
    bio: { minGraphemes: 0, maxGraphemes: 256, maxBytes: 1000 },
  },
  storyComment: {
    text: { minGraphemes: 1, maxGraphemes: 300, maxBytes: 3000 },
  },
  message: {
    text: { minGraphemes: 1, maxGraphemes: 1000, maxBytes: 4000 },
  },
  home: {
    theme: { minGraphemes: 0, maxGraphemes: 32, maxBytes: 128 },
    headline: { minGraphemes: 0, maxGraphemes: 64, maxBytes: 256 },
    status: { minGraphemes: 0, maxGraphemes: 64, maxBytes: 256 },
    description: { minGraphemes: 0, maxGraphemes: 256, maxBytes: 2560 },
    linkTitle: { minGraphemes: 1, maxGraphemes: 40, maxBytes: 320 },
    linkUrl: { minGraphemes: 1, maxGraphemes: 512, maxBytes: 512 },
    photosAlt: { minGraphemes: 0, maxGraphemes: 300, maxBytes: 1000 },
  },
} as const;

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

export function countGraphemes(value: string): number {
  let count = 0;
  for (const _segment of segmenter.segment(value)) count++;
  return count;
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

// D14: strip control characters other than newline and tab.
export function stripControlCharacters(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, '');
}

function cleanString(
  label: string,
  value: unknown,
  limit: StringLimit,
  required: boolean,
): string | undefined {
  if (value === undefined) {
    if (required) throw new PayloadError(`payload.${label} is required`);
    return undefined;
  }
  if (typeof value !== 'string') throw new PayloadError(`payload.${label} must be a string`);
  const cleaned = stripControlCharacters(value);
  const graphemes = countGraphemes(cleaned);
  if (graphemes < limit.minGraphemes) {
    throw new PayloadError(
      `payload.${label} must be at least ${limit.minGraphemes} grapheme${limit.minGraphemes === 1 ? '' : 's'}`,
    );
  }
  if (graphemes > limit.maxGraphemes) {
    throw new PayloadError(
      `payload.${label} exceeds ${limit.maxGraphemes} graphemes (got ${graphemes})`,
    );
  }
  const bytes = utf8ByteLength(cleaned);
  if (bytes > limit.maxBytes) {
    throw new PayloadError(
      `payload.${label} exceeds ${limit.maxBytes} UTF-8 bytes (got ${bytes})`,
    );
  }
  if (!required && cleaned === '') return undefined;
  return cleaned;
}

function assertBlobCount(blobCount: number): void {
  if (!Number.isInteger(blobCount) || blobCount < 1 || blobCount > 4) {
    throw new PayloadError('blob count must be an integer between 1 and 4');
  }
}

function cleanAlt(value: unknown, blobCount: number | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new PayloadError('payload.alt must be an array of strings');
  if (value.length === 0) throw new PayloadError('payload.alt must have one string per blob');
  if (blobCount !== undefined && value.length !== blobCount) {
    throw new PayloadError(
      `payload.alt must have one string per blob (expected ${blobCount}, got ${value.length})`,
    );
  }
  return value.map((entry, index) => {
    // Alt entries are always present strings; an empty string is allowed.
    const cleaned = cleanString(`alt[${index}]`, entry, PAYLOAD_LIMITS.media.alt, true);
    return cleaned as string;
  });
}

function cleanHomeLinks(value: unknown): HomeLink[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new PayloadError('payload.home.links must be an array');
  if (value.length > HOME_MAX_LINKS) {
    throw new PayloadError(
      `payload.home.links exceeds ${HOME_MAX_LINKS} links (got ${value.length})`,
    );
  }
  if (value.length === 0) return undefined;
  return value.map((entry, index) => {
    const label = `home.links[${index}]`;
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new PayloadError(`payload.${label} must be an object with title and url`);
    }
    const link = entry as Record<string, unknown>;
    for (const key of Object.keys(link)) {
      if (key !== 'title' && key !== 'url') {
        throw new PayloadError(`payload.${label} has unknown field "${key}"`);
      }
    }
    const title = cleanString(
      `${label}.title`,
      link.title,
      PAYLOAD_LIMITS.home.linkTitle,
      true,
    ) as string;
    const url = cleanString(
      `${label}.url`,
      link.url,
      PAYLOAD_LIMITS.home.linkUrl,
      true,
    ) as string;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new PayloadError(`payload.${label}.url must be a valid URL`);
    }
    if (parsed.protocol !== 'https:') {
      throw new PayloadError(`payload.${label}.url must use the https scheme`);
    }
    return { title, url };
  });
}

function cleanHomePhotosAlt(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    throw new PayloadError('payload.home.photosAlt must be an array of strings');
  }
  if (value.length > HOME_MAX_PHOTOS_ALT) {
    throw new PayloadError(
      `payload.home.photosAlt exceeds ${HOME_MAX_PHOTOS_ALT} entries (got ${value.length})`,
    );
  }
  if (value.length === 0) return undefined;
  return value.map((entry, index) => {
    // Photo alt entries are always present strings; an empty string is allowed.
    const cleaned = cleanString(
      `home.photosAlt[${index}]`,
      entry,
      PAYLOAD_LIMITS.home.photosAlt,
      true,
    );
    return cleaned as string;
  });
}

function encodeRecord(kind: PayloadKind, fields: Record<string, unknown>): string {
  const json = JSON.stringify({ v: 1, ...fields });
  const bytes = utf8ByteLength(json);
  const max = PAYLOAD_MAX_LENGTH[kind];
  if (bytes > max) {
    throw new PayloadError(`${kind} payload exceeds ${max} UTF-8 bytes (got ${bytes})`);
  }
  return json;
}

function parsePayloadObject(kind: PayloadKind, payload: string): Record<string, unknown> {
  if (typeof payload !== 'string') throw new PayloadError('payload must be a string');
  if (payload.startsWith(ENC1_PREFIX)) {
    throw new PayloadError('encrypted payloads (enc1:) are not supported yet');
  }
  const max = PAYLOAD_MAX_LENGTH[kind];
  const bytes = utf8ByteLength(payload);
  if (bytes > max) {
    throw new PayloadError(`${kind} payload exceeds ${max} UTF-8 bytes (got ${bytes})`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    throw new PayloadError(`${kind} payload is not valid JSON`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new PayloadError(`${kind} payload must be a JSON object`);
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.v !== 'number') {
    throw new PayloadError(`${kind} payload requires a numeric "v" version`);
  }
  if (record.v !== 1) {
    throw new PayloadError(`unsupported ${kind} payload version: ${String(record.v)}`);
  }
  return record;
}

function rejectUnknownFields(
  kind: PayloadKind,
  record: Record<string, unknown>,
  allowed: readonly string[],
): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) {
      throw new PayloadError(`${kind} payload has unknown field "${key}"`);
    }
  }
}

export function encodePostPayload(input: PayloadInputByKind['post']): string {
  if (input === null || typeof input !== 'object') {
    throw new PayloadError('post payload input must be an object');
  }
  const text = cleanString('post.text', input.text, PAYLOAD_LIMITS.post.text, true) as string;
  return encodeRecord('post', { text });
}

export function decodePostPayload(payload: string): PostPayload {
  const record = parsePayloadObject('post', payload);
  rejectUnknownFields('post', record, ['v', 'text']);
  const text = cleanString('post.text', record.text, PAYLOAD_LIMITS.post.text, true) as string;
  return { v: 1, text };
}

export function encodeStoryPayload(input: PayloadInputByKind['story'] = {}): string {
  if (input === null || typeof input !== 'object') {
    throw new PayloadError('story payload input must be an object');
  }
  const text = cleanString('story.text', input.text, PAYLOAD_LIMITS.story.text, false);
  return encodeRecord('story', text === undefined ? {} : { text });
}

export function decodeStoryPayload(payload: string): StoryPayload {
  const record = parsePayloadObject('story', payload);
  rejectUnknownFields('story', record, ['v', 'text']);
  const text = cleanString('story.text', record.text, PAYLOAD_LIMITS.story.text, false);
  return text === undefined ? { v: 1 } : { v: 1, text };
}

export function encodeMediaPayload(
  input: PayloadInputByKind['media'] = {},
  blobCount?: number,
): string {
  if (input === null || typeof input !== 'object') {
    throw new PayloadError('media payload input must be an object');
  }
  if (blobCount !== undefined) assertBlobCount(blobCount);
  const caption = cleanString('media.caption', input.caption, PAYLOAD_LIMITS.media.caption, false);
  const alt = cleanAlt(input.alt, blobCount);
  const fields: Record<string, unknown> = {};
  if (caption !== undefined) fields.caption = caption;
  if (alt !== undefined) fields.alt = alt;
  return encodeRecord('media', fields);
}

export function decodeMediaPayload(payload: string, blobCount?: number): MediaPayload {
  if (blobCount !== undefined) assertBlobCount(blobCount);
  const record = parsePayloadObject('media', payload);
  rejectUnknownFields('media', record, ['v', 'caption', 'alt']);
  const caption = cleanString('media.caption', record.caption, PAYLOAD_LIMITS.media.caption, false);
  const alt = cleanAlt(record.alt, blobCount);
  const out: MediaPayload = { v: 1 };
  if (caption !== undefined) out.caption = caption;
  if (alt !== undefined) out.alt = alt;
  return out;
}

export function encodeProfilePayload(input: PayloadInputByKind['profile']): string {
  if (input === null || typeof input !== 'object') {
    throw new PayloadError('profile payload input must be an object');
  }
  const displayName = cleanString(
    'profile.displayName',
    input.displayName,
    PAYLOAD_LIMITS.profile.displayName,
    true,
  ) as string;
  const bio = cleanString('profile.bio', input.bio, PAYLOAD_LIMITS.profile.bio, false);
  return encodeRecord('profile', bio === undefined ? { displayName } : { displayName, bio });
}

export function decodeProfilePayload(payload: string): ProfilePayload {
  const record = parsePayloadObject('profile', payload);
  rejectUnknownFields('profile', record, ['v', 'displayName', 'bio']);
  const displayName = cleanString(
    'profile.displayName',
    record.displayName,
    PAYLOAD_LIMITS.profile.displayName,
    true,
  ) as string;
  const bio = cleanString('profile.bio', record.bio, PAYLOAD_LIMITS.profile.bio, false);
  return bio === undefined ? { v: 1, displayName } : { v: 1, displayName, bio };
}

export function encodeStoryCommentPayload(
  input: PayloadInputByKind['storyComment'],
): string {
  if (input === null || typeof input !== 'object') {
    throw new PayloadError('storyComment payload input must be an object');
  }
  const text = cleanString(
    'storyComment.text',
    input.text,
    PAYLOAD_LIMITS.storyComment.text,
    true,
  ) as string;
  return encodeRecord('storyComment', { text });
}

export function decodeStoryCommentPayload(payload: string): StoryCommentPayload {
  const record = parsePayloadObject('storyComment', payload);
  rejectUnknownFields('storyComment', record, ['v', 'text']);
  const text = cleanString(
    'storyComment.text',
    record.text,
    PAYLOAD_LIMITS.storyComment.text,
    true,
  ) as string;
  return { v: 1, text };
}

export function encodeMessagePayload(input: PayloadInputByKind['message']): string {
  if (input === null || typeof input !== 'object') {
    throw new PayloadError('message payload input must be an object');
  }
  const text = cleanString('message.text', input.text, PAYLOAD_LIMITS.message.text, true) as string;
  return encodeRecord('message', { text });
}

export function decodeMessagePayload(payload: string): MessagePayload {
  const record = parsePayloadObject('message', payload);
  rejectUnknownFields('message', record, ['v', 'text']);
  const text = cleanString(
    'message.text',
    record.text,
    PAYLOAD_LIMITS.message.text,
    true,
  ) as string;
  return { v: 1, text };
}

function assertHomeJsonSize(payload: string): void {
  const bytes = utf8ByteLength(payload);
  if (bytes > HOME_PAYLOAD_MAX_JSON_BYTES) {
    throw new PayloadError(
      `home payload JSON exceeds ${HOME_PAYLOAD_MAX_JSON_BYTES} UTF-8 bytes (got ${bytes})`,
    );
  }
}

export function encodeHomePayload(input: PayloadInputByKind['home'] = {}): string {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new PayloadError('home payload input must be an object');
  }
  const fields: Record<string, unknown> = {};
  const theme = cleanString('home.theme', input.theme, PAYLOAD_LIMITS.home.theme, false);
  const headline = cleanString(
    'home.headline',
    input.headline,
    PAYLOAD_LIMITS.home.headline,
    false,
  );
  const status = cleanString('home.status', input.status, PAYLOAD_LIMITS.home.status, false);
  const description = cleanString(
    'home.description',
    input.description,
    PAYLOAD_LIMITS.home.description,
    false,
  );
  const links = cleanHomeLinks(input.links);
  const photosAlt = cleanHomePhotosAlt(input.photosAlt);
  if (theme !== undefined) fields.theme = theme;
  if (headline !== undefined) fields.headline = headline;
  if (status !== undefined) fields.status = status;
  if (description !== undefined) fields.description = description;
  if (links !== undefined) fields.links = links;
  if (photosAlt !== undefined) fields.photosAlt = photosAlt;
  const json = encodeRecord('home', fields);
  assertHomeJsonSize(json);
  return json;
}

export function decodeHomePayload(payload: string): HomePayload {
  const record = parsePayloadObject('home', payload);
  assertHomeJsonSize(payload);
  rejectUnknownFields('home', record, [
    'v',
    'theme',
    'headline',
    'status',
    'description',
    'links',
    'photosAlt',
  ]);
  const theme = cleanString('home.theme', record.theme, PAYLOAD_LIMITS.home.theme, false);
  const headline = cleanString(
    'home.headline',
    record.headline,
    PAYLOAD_LIMITS.home.headline,
    false,
  );
  const status = cleanString('home.status', record.status, PAYLOAD_LIMITS.home.status, false);
  const description = cleanString(
    'home.description',
    record.description,
    PAYLOAD_LIMITS.home.description,
    false,
  );
  const links = cleanHomeLinks(record.links);
  const photosAlt = cleanHomePhotosAlt(record.photosAlt);
  const out: HomePayload = { v: 1 };
  if (theme !== undefined) out.theme = theme;
  if (headline !== undefined) out.headline = headline;
  if (status !== undefined) out.status = status;
  if (description !== undefined) out.description = description;
  if (links !== undefined) out.links = links;
  if (photosAlt !== undefined) out.photosAlt = photosAlt;
  return out;
}

export function encodePayload<K extends PayloadKind>(kind: K, input: PayloadInputOf<K>): string {
  switch (kind) {
    case 'post':
      return encodePostPayload(input as PayloadInputByKind['post']);
    case 'story':
      return encodeStoryPayload(input as PayloadInputByKind['story']);
    case 'media':
      return encodeMediaPayload(input as PayloadInputByKind['media']);
    case 'profile':
      return encodeProfilePayload(input as PayloadInputByKind['profile']);
    case 'storyComment':
      return encodeStoryCommentPayload(input as PayloadInputByKind['storyComment']);
    case 'message':
      return encodeMessagePayload(input as PayloadInputByKind['message']);
    case 'home':
      return encodeHomePayload(input as PayloadInputByKind['home']);
    default:
      throw new PayloadError(`unknown payload kind: ${String(kind)}`);
  }
}

export function decodePayload<K extends PayloadKind>(kind: K, payload: string): PayloadOf<K> {
  switch (kind) {
    case 'post':
      return decodePostPayload(payload) as PayloadOf<K>;
    case 'story':
      return decodeStoryPayload(payload) as PayloadOf<K>;
    case 'media':
      return decodeMediaPayload(payload) as PayloadOf<K>;
    case 'profile':
      return decodeProfilePayload(payload) as PayloadOf<K>;
    case 'storyComment':
      return decodeStoryCommentPayload(payload) as PayloadOf<K>;
    case 'message':
      return decodeMessagePayload(payload) as PayloadOf<K>;
    case 'home':
      return decodeHomePayload(payload) as PayloadOf<K>;
    default:
      throw new PayloadError(`unknown payload kind: ${String(kind)}`);
  }
}

// Decoding is the validation entry point: same checks, throws PayloadError.
export function validatePayload<K extends PayloadKind>(kind: K, payload: string): PayloadOf<K> {
  return decodePayload(kind, payload);
}
