// Property-test pilot (D15) for src/server/list.ts.
//
// Every property is one explicit law with a bounded fast-check run. On a
// failure fast-check prints the seed (and shrinking path) plus the minimal
// counterexample; to replay it, copy the reported seed into that test's
// fc.assert options, e.g. `{ numRuns: 120, seed: 123456789 }` (and `path` when
// shown). The oracles below pin the documented D15 ordering, cursor and limit
// behaviour independently instead of importing the production constants.
//
// Run focused:
//   nix develop -c pnpm exec vitest run src/server/list.properties.unit.test.ts
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  DEFAULT_LIST_LIMIT,
  MAX_LIST_LIMIT,
  buildProfileMap,
  collectPerRepo,
  compareEntries,
  decodeCursor,
  encodeCursor,
  mergeTimeline,
  paginate,
  resolveLimit,
  sortEntries,
  timeValue,
  toListResult,
  withAuthor,
  type ListCursor,
  type SortableListEntry,
} from './list';
import type { ListError, ListOptions, ProfileItem } from './space-view';

type TestEntry = SortableListEntry;

const INVALID_TIMESTAMPS = ['not-a-date', '', '2026-13-45T99:99:99Z', 'yesterday'] as const;

// ---- independent oracles -------------------------------------------------

// Documented D15 defaults/limits, written out independently of the module.
const DOC_DEFAULT_LIMIT = 50;
const DOC_MAX_LIMIT = 100;

function oracleResolveLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DOC_DEFAULT_LIMIT;
  return Math.max(1, Math.min(Math.floor(limit), DOC_MAX_LIMIT));
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

// Parses the explicit-Z / explicit-offset ISO timestamps generated below and
// returns -Infinity for missing or invalid values, matching the documented
// "parsed createdAt, invalid/missing last" behaviour.
function oracleTimeValue(value: string | undefined): number {
  if (!value) return -Infinity;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/.exec(
    value,
  );
  if (!match) return -Infinity;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const fraction = match[7] ?? '';
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59 || second > 59) return -Infinity;
  const daysInMonth = [
    31,
    isLeapYear(year) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ][month - 1] as number;
  if (day > daysInMonth) return -Infinity;
  const millis = fraction === '' ? 0 : Number(fraction.padEnd(3, '0'));
  const wallMs = Date.UTC(year, month - 1, day, hour, minute, second, millis);
  if (Number.isNaN(wallMs)) return -Infinity;
  const timezone = match[8] as string;
  let offsetMs = 0;
  if (timezone !== 'Z') {
    const sign = timezone.startsWith('-') ? -1 : 1;
    const offsetHours = Number(timezone.slice(1, 3));
    const offsetMinutes = Number(timezone.slice(4, 6));
    if (offsetHours > 23 || offsetMinutes > 59) return -Infinity;
    offsetMs = sign * (offsetHours * 60 + offsetMinutes) * 60_000;
  }
  return wallMs - offsetMs;
}

function oracleCompare(a: TestEntry, b: TestEntry): number {
  const timeA = oracleTimeValue(a.createdAt);
  const timeB = oracleTimeValue(b.createdAt);
  if (timeA !== timeB) {
    if (timeA === -Infinity) return 1;
    if (timeB === -Infinity) return -1;
    return timeB - timeA;
  }
  if (a.repo !== b.repo) return a.repo < b.repo ? -1 : 1;
  if (a.rkey !== b.rkey) return a.rkey < b.rkey ? -1 : 1;
  const kindA = a.kind ?? '';
  const kindB = b.kind ?? '';
  return kindA < kindB ? -1 : kindA > kindB ? 1 : 0;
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

function idOf(entry: TestEntry): string {
  return `${entry.repo}\u0000${entry.rkey}\u0000${entry.kind ?? ''}`;
}

function expectedCursor(entry: TestEntry): ListCursor {
  return {
    ...(entry.createdAt !== undefined ? { createdAt: entry.createdAt } : {}),
    repo: entry.repo,
    rkey: entry.rkey,
    ...(entry.kind !== undefined ? { kind: entry.kind } : {}),
  };
}

function short(value: string): string {
  return value.length > 160 ? `${JSON.stringify(value.slice(0, 160))}...(${value.length} chars)` : JSON.stringify(value);
}

// ---- timestamp + entry generators ----------------------------------------

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

function formatTimestamp(epochMs: number, offsetMinutes: number): string {
  const wall = new Date(epochMs + offsetMinutes * 60_000);
  const datePart = `${pad(wall.getUTCFullYear(), 4)}-${pad(wall.getUTCMonth() + 1)}-${pad(wall.getUTCDate())}`;
  const timePart = `${pad(wall.getUTCHours())}:${pad(wall.getUTCMinutes())}:${pad(wall.getUTCSeconds())}.${pad(wall.getUTCMilliseconds(), 3)}`;
  let timezone = 'Z';
  if (offsetMinutes !== 0) {
    const sign = offsetMinutes > 0 ? '+' : '-';
    const abs = Math.abs(offsetMinutes);
    timezone = `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  }
  return `${datePart}T${timePart}${timezone}`;
}

const BASE_TIMESTAMP_MS = Date.UTC(2026, 11, 10, 12, 0, 0);
const TIMESTAMP_SPAN_MS = 10 * 24 * 60 * 60 * 1000;
const OFFSET_MINUTES = [0, 60, 120, -330, -300, 330, 840, -720] as const;

const validTimestampArb: fc.Arbitrary<string> = fc
  .record({
    deltaMs: fc.integer({ min: 0, max: TIMESTAMP_SPAN_MS }),
    offsetMinutes: fc.constantFrom(...OFFSET_MINUTES),
  })
  .map(({ deltaMs, offsetMinutes }) => formatTimestamp(BASE_TIMESTAMP_MS + deltaMs, offsetMinutes));

const REPO_POOL = ['did:plc:a', 'did:plc:B', 'did:plc:é', 'did:plc:a.b'] as const;
const RKEY_POOL = ['r0', 'r1', 'R1', 'r_2', 'r-3'] as const;
const KIND_POOL: readonly (string | undefined)[] = ['post', 'Post', 'media', 'é', undefined];

interface EntryKey {
  readonly repo: string;
  readonly rkey: string;
  readonly kind: string | undefined;
}

const keyArb: fc.Arbitrary<EntryKey> = fc.record({
  repo: fc.constantFrom(...REPO_POOL),
  rkey: fc.constantFrom(...RKEY_POOL),
  kind: fc.constantFrom(...KIND_POOL),
});

const keyListArb: fc.Arbitrary<EntryKey[]> = fc.uniqueArray(keyArb, {
  selector: (key) => `${key.repo}\u0000${key.rkey}\u0000${key.kind ?? ''}`,
  minLength: 0,
  maxLength: 12,
});

function makeEntry(key: EntryKey, createdAt: string | undefined): TestEntry {
  return {
    repo: key.repo,
    rkey: key.rkey,
    ...(key.kind !== undefined ? { kind: key.kind } : {}),
    ...(createdAt !== undefined ? { createdAt } : {}),
  };
}

type TimestampChoice =
  | { readonly type: 'pool'; readonly index: number }
  | { readonly type: 'invalid'; readonly value: string }
  | { readonly type: 'missing' };

const timestampChoiceArb: fc.Arbitrary<TimestampChoice> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.integer({ min: 0, max: 1 }).map((index) => ({ type: 'pool' as const, index })),
  },
  {
    weight: 2,
    arbitrary: fc
      .constantFrom(...INVALID_TIMESTAMPS)
      .map((value) => ({ type: 'invalid' as const, value })),
  },
  { weight: 1, arbitrary: fc.constant({ type: 'missing' as const }) },
);

// Lists have unique (repo, rkey, kind) identities (as real records do) but
// deliberately draw createdAt from a shared 2-element pool plus invalid/missing
// values, so duplicate timestamps and ties occur frequently.
const entryListArb: fc.Arbitrary<TestEntry[]> = keyListArb.chain((keys) =>
  fc
    .record({
      pool: fc.tuple(validTimestampArb, validTimestampArb),
      choices: fc.array(timestampChoiceArb, { minLength: keys.length, maxLength: keys.length }),
    })
    .map(({ pool, choices }) =>
      keys.map((key, index) => {
        const choice = choices[index] as TimestampChoice;
        let createdAt: string | undefined;
        if (choice.type === 'pool') createdAt = pool[choice.index];
        else if (choice.type === 'invalid') createdAt = choice.value;
        return makeEntry(key, createdAt);
      }),
    ),
);

const singleTimestampArb: fc.Arbitrary<string | undefined> = fc.oneof(
  validTimestampArb,
  fc.constantFrom(...INVALID_TIMESTAMPS),
  fc.constant(undefined as string | undefined),
);

const entryArb: fc.Arbitrary<TestEntry> = fc
  .record({ key: keyArb, createdAt: singleTimestampArb })
  .map(({ key, createdAt }) => makeEntry(key, createdAt));

const limitArb: fc.Arbitrary<number | undefined> = fc.oneof(
  fc.constant(undefined as number | undefined),
  fc.integer({ min: -3, max: 8 }),
  fc.constantFrom(0, 1, 2, 3, 50, 100, 101, 500, -10, 1.9, 0.1),
  fc.constant(Number.NaN),
  fc.constant(Number.POSITIVE_INFINITY),
  fc.constant(Number.NEGATIVE_INFINITY),
);

const errorsArb: fc.Arbitrary<ListError[]> = fc.array(
  fc.record({
    repo: fc.constantFrom(...REPO_POOL),
    message: fc.constantFrom('boom', 'nope', 'failed'),
  }),
  { maxLength: 3 },
);

// ---- malformed cursor generators -----------------------------------------

const badVersionArb = fc.oneof(
  fc.constant(0),
  fc.constant(2),
  fc.constant('1'),
  fc.constant(null),
  fc.constant(undefined),
);

const badScalarArb = fc.oneof(
  fc.constant(7),
  fc.constant(null),
  fc.constant(true),
  fc.constant({}),
  fc.constant([]),
);

const malformedCursorObjectArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constant(null),
  fc.constant([]),
  fc.constant('text'),
  fc.constant(42),
  fc.constant(true),
  fc.record({
    v: badVersionArb,
    repo: fc.constant('did:plc:a'),
    rkey: fc.constant('r1'),
    createdAt: fc.constant(null),
  }),
  fc.record({
    v: fc.constant(1),
    repo: badScalarArb,
    rkey: fc.constant('r1'),
    createdAt: fc.constant(null),
  }),
  fc.record({
    v: fc.constant(1),
    repo: fc.constant('did:plc:a'),
    rkey: badScalarArb,
    createdAt: fc.constant(null),
  }),
  fc.record({
    v: fc.constant(1),
    repo: fc.constant('did:plc:a'),
    rkey: fc.constant('r1'),
    createdAt: fc.oneof(fc.constant(5), fc.constant(true), fc.constant({}), fc.constant([])),
  }),
  fc.record({
    v: fc.constant(1),
    repo: fc.constant('did:plc:a'),
    rkey: fc.constant('r1'),
    createdAt: fc.constant(null),
    kind: badScalarArb,
  }),
);

const malformedRawCursorArb: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom('', 'not-a-cursor', '!!!', '=', 'a=b', 'with space'),
  fc
    .constantFrom('not json', '{', 'null', '[]', '"x"', '42', 'true')
    .map((text) => Buffer.from(text, 'utf8').toString('base64url')),
  fc.constant(Buffer.from([0xff, 0xfe, 0xfd]).toString('base64url')),
);

const malformedCursorEnvelopeArb: fc.Arbitrary<string> = fc
  .constantFrom(
    JSON.stringify({ v: 1, repo: 'did:plc:a', rkey: 'r1' }),
    JSON.stringify({ v: 1, rkey: 'r1', createdAt: null }),
    JSON.stringify({ v: 1, repo: 'did:plc:a', createdAt: null }),
  )
  .map((text) => Buffer.from(text, 'utf8').toString('base64url'));

const validCursorSample = encodeCursor({ repo: 'did:plc:a', rkey: 'r1', kind: 'post' });

const corruptedCursorArb: fc.Arbitrary<string> = fc
  .constantFrom('!', '=', ' ', '.', '\t', '\n')
  .chain((illegal) =>
    fc.constantFrom(
      `${validCursorSample}${illegal}`,
      `${illegal}${validCursorSample}`,
      `${validCursorSample.slice(0, 4)}${illegal}${validCursorSample.slice(4)}`,
    ),
  );

const malformedCursorArb: fc.Arbitrary<string> = fc.oneof(
  malformedRawCursorArb,
  malformedCursorObjectArb.map((value) =>
    Buffer.from(JSON.stringify(value) ?? '', 'utf8').toString('base64url'),
  ),
  malformedCursorEnvelopeArb,
  corruptedCursorArb,
);

function expectInvalidCursor(fn: () => unknown, cursor: string): void {
  let threw = false;
  let error: unknown;
  let returned: unknown;
  try {
    returned = fn();
  } catch (caught) {
    threw = true;
    error = caught;
  }
  if (!threw) {
    throw new Error(`expected Error("invalid cursor") for ${short(cursor)} but returned ${String(returned)}`);
  }
  if (!(error instanceof Error) || error.message !== 'invalid cursor') {
    throw new Error(`expected Error("invalid cursor") for ${short(cursor)} but got ${String(error)}`);
  }
}

// ---- laws ----------------------------------------------------------------

describe('list properties (D15)', () => {
  it('law 1: compareEntries is a consistent total order per docs; sortEntries is sorted and does not mutate input', async () => {
    await fc.assert(
      fc.property(entryListArb, (list) => {
        const snapshot = JSON.stringify(list);
        const frozen: readonly TestEntry[] = Object.freeze(
          list.map((entry) => Object.freeze({ ...entry })),
        );
        const sorted = sortEntries(frozen);
        if (JSON.stringify(list) !== snapshot) throw new Error('sortEntries mutated its input list');
        if (JSON.stringify(frozen) !== snapshot) throw new Error('sortEntries mutated entry objects');
        const oracleSorted = [...list].sort(oracleCompare);
        if (!deepEqual(sorted, oracleSorted)) {
          throw new Error(
            `sortEntries order differs from oracle: got ${JSON.stringify(sorted.map(idOf))}, expected ${JSON.stringify(oracleSorted.map(idOf))}`,
          );
        }
        for (let index = 1; index < sorted.length; index += 1) {
          if (oracleCompare(sorted[index - 1] as TestEntry, sorted[index] as TestEntry) > 0) {
            throw new Error('sortEntries output is not ordered according to the oracle');
          }
        }
        for (const a of frozen) {
          if (compareEntries(a, a) !== 0) throw new Error('compareEntries(x, x) must be 0');
          for (const b of frozen) {
            const got = compareEntries(a, b);
            const want = oracleCompare(a, b);
            if (Math.sign(got) !== Math.sign(want)) {
              throw new Error(
                `compareEntries sign mismatch for ${JSON.stringify(a)} vs ${JSON.stringify(b)}: got ${got}, oracle ${want}`,
              );
            }
            if (Math.sign(compareEntries(b, a)) !== -Math.sign(got)) {
              throw new Error('compareEntries must be antisymmetric');
            }
          }
        }
        if (JSON.stringify(list) !== snapshot) throw new Error('compareEntries mutated its inputs');
      }),
      { numRuns: 150 },
    );
  });

  it('law 2: cursor round-trips marker fields and malformed cursors throw Error("invalid cursor")', async () => {
    await fc.assert(
      fc.property(entryArb, (entry) => {
        const cursor = encodeCursor(entry);
        if (typeof cursor !== 'string' || cursor.length === 0) {
          throw new Error('encodeCursor did not return a non-empty string');
        }
        if (!/^[A-Za-z0-9_-]+$/.test(cursor) || cursor.includes('=')) {
          throw new Error(`encodeCursor is not base64url without padding: ${short(cursor)}`);
        }
        const decoded = decodeCursor(cursor);
        if (!deepEqual(decoded, expectedCursor(entry))) {
          throw new Error(
            `cursor round-trip mismatch for ${JSON.stringify(entry)}: got ${JSON.stringify(decoded)}, expected ${JSON.stringify(expectedCursor(entry))}`,
          );
        }
        const again = encodeCursor(decoded);
        if (again !== cursor) throw new Error('re-encoding a decoded cursor changed the token');
      }),
      { numRuns: 150 },
    );

    await fc.assert(
      fc.property(malformedCursorArb, (cursor) => {
        expectInvalidCursor(() => decodeCursor(cursor), cursor);
        expectInvalidCursor(() => paginate([], { cursor }), cursor);
      }),
      { numRuns: 120 },
    );

    await fc.assert(
      fc.property(fc.string({ maxLength: 80 }), (cursor) => {
        let decoded: ListCursor | undefined;
        let threw = false;
        let error: unknown;
        try {
          decoded = decodeCursor(cursor);
        } catch (caught) {
          threw = true;
          error = caught;
        }
        if (threw) {
          if (!(error instanceof Error) || error.message !== 'invalid cursor') {
            throw new Error(`decodeCursor threw ${String(error)} for ${short(cursor)}`);
          }
          return;
        }
        if (!decoded) throw new Error(`decodeCursor returned falsy value for ${short(cursor)}`);
        if (typeof decoded.repo !== 'string' || typeof decoded.rkey !== 'string') {
          throw new Error(`decodeCursor returned non-string repo/rkey for ${short(cursor)}`);
        }
        if (decoded.createdAt !== undefined && typeof decoded.createdAt !== 'string') {
          throw new Error(`decodeCursor returned non-string createdAt for ${short(cursor)}`);
        }
        if (decoded.kind !== undefined && typeof decoded.kind !== 'string') {
          throw new Error(`decodeCursor returned non-string kind for ${short(cursor)}`);
        }
        for (const key of Object.keys(decoded as unknown as Record<string, unknown>)) {
          if (!['createdAt', 'repo', 'rkey', 'kind'].includes(key)) {
            throw new Error(`decodeCursor returned unexpected key "${key}" for ${short(cursor)}`);
          }
        }
      }),
      { numRuns: 100 },
    );
  });

  it('law 3: cursor pagination crawls every item exactly once in order and toListResult matches paginate(sortEntries)+errors', async () => {
    await fc.assert(
      fc.property(entryListArb, limitArb, errorsArb, (list, limit, errors) => {
        const listSnapshot = JSON.stringify(list);
        const errorsSnapshot = JSON.stringify(errors);
        const opts: ListOptions = limit === undefined ? {} : { limit };
        const sorted = sortEntries(list);
        const oracleSorted = [...list].sort(oracleCompare);
        if (!deepEqual(sorted, oracleSorted)) {
          throw new Error('sortEntries order differs from oracle before pagination');
        }
        const effectiveLimit = oracleResolveLimit(limit);
        let cursor: string | undefined;
        let offset = 0;
        const seen: string[] = [];
        let pages = 0;

        for (;;) {
          const pageOpts: ListOptions = {
            ...(limit !== undefined ? { limit } : {}),
            ...(cursor !== undefined ? { cursor } : {}),
          };
          const page = paginate(sorted, pageOpts);
          const expectedItems = sorted.slice(offset, offset + effectiveLimit);
          if (!deepEqual(page.items, expectedItems)) {
            throw new Error(
              `page items mismatch at offset ${offset} (limit=${String(limit)}, effective=${effectiveLimit}): got ${JSON.stringify(page.items.map(idOf))}, expected ${JSON.stringify(expectedItems.map(idOf))}`,
            );
          }
          if (page.items.length > effectiveLimit) {
            throw new Error(`page returned ${page.items.length} items > effective limit ${effectiveLimit}`);
          }
          const hasMore = offset + page.items.length < sorted.length;
          if (hasMore) {
            if (typeof page.cursor !== 'string') {
              throw new Error('cursor missing while more items remain');
            }
            const last = expectedItems[expectedItems.length - 1] as TestEntry;
            const decoded = decodeCursor(page.cursor);
            if (!deepEqual(decoded, expectedCursor(last))) {
              throw new Error('page cursor does not encode the last returned item position');
            }
          } else if (page.cursor !== undefined) {
            throw new Error('cursor present when no items remain');
          }
          seen.push(...page.items.map(idOf));
          offset += page.items.length;
          pages += 1;
          if (pages > sorted.length + 2) throw new Error('pagination did not terminate');
          if (!hasMore) break;
          cursor = page.cursor;
        }

        if (offset !== sorted.length) throw new Error('pagination did not visit all items');
        if (!deepEqual(seen, oracleSorted.map(idOf))) {
          throw new Error('crawled order differs from sorted order');
        }
        if (new Set(seen).size !== seen.length || seen.length !== sorted.length) {
          throw new Error('pagination duplicated or skipped items');
        }

        const result = toListResult(list, opts, errors);
        const expectedFirstPage = paginate(oracleSorted, opts);
        if (!deepEqual(result.items, oracleSorted.slice(0, effectiveLimit))) {
          throw new Error('toListResult items differ from paginate(sortEntries) first page');
        }
        if (result.cursor !== expectedFirstPage.cursor) {
          throw new Error('toListResult cursor differs from paginate(sortEntries) cursor');
        }
        if (!deepEqual(result.errors, errors)) throw new Error('toListResult did not pass errors through');
        if (JSON.stringify(list) !== listSnapshot) throw new Error('toListResult/paginate mutated input list');
        if (JSON.stringify(errors) !== errorsSnapshot) throw new Error('toListResult mutated errors');
      }),
      { numRuns: 120 },
    );
  });

  it('law 4: resuming from any item starts strictly after it; markers before first and after last behave per contract', async () => {
    await fc.assert(
      fc.property(entryListArb, fc.integer({ min: 0, max: 1000 }), (list, seed) => {
        const sorted = sortEntries(list);
        const oracleSorted = [...list].sort(oracleCompare);
        if (!deepEqual(sorted, oracleSorted)) throw new Error('sortEntries order differs from oracle');
        const sortedIds = sorted.map(idOf);

        if (sorted.length > 0) {
          const index = seed % sorted.length;
          const marker = sorted[index] as TestEntry;
          const cursor = encodeCursor(marker);
          if (!deepEqual(decodeCursor(cursor), expectedCursor(marker))) {
            throw new Error('cursor marker does not round-trip the item position');
          }
          const pageLimit = 1 + (seed % 4);
          const page = paginate(sorted, { cursor, limit: pageLimit });
          const remaining = sorted.slice(index + 1, index + 1 + pageLimit);
          if (!deepEqual(page.items, remaining)) {
            throw new Error(
              `cursor resume from item ${index} mismatch: got ${JSON.stringify(page.items.map(idOf))}, expected ${JSON.stringify(remaining.map(idOf))}`,
            );
          }
          for (const item of page.items) {
            if (!(oracleCompare(marker, item) < 0)) {
              throw new Error('page contains an item not strictly after the cursor marker');
            }
          }
          const lastVisited = index + 1 + remaining.length;
          if (lastVisited < sorted.length) {
            if (typeof page.cursor !== 'string') throw new Error('cursor missing while remaining items exist');
            const lastItem = remaining[remaining.length - 1] as TestEntry;
            if (!deepEqual(decodeCursor(page.cursor), expectedCursor(lastItem))) {
              throw new Error('next page cursor does not mark the last returned item');
            }
          } else if (page.cursor !== undefined) {
            throw new Error('cursor present on the final resumed page');
          }
          if (page.items.some((item) => sortedIds.slice(0, index + 1).includes(idOf(item)))) {
            throw new Error('resumed page repeated an item at or before the cursor marker');
          }
        }

        // Marker that sorts before every entry (newest timestamp, empty keys).
        const beforeMarker: TestEntry = {
          createdAt: '9999-12-31T23:59:59.999Z',
          repo: '',
          rkey: '',
          kind: '',
        };
        for (const item of sorted) {
          if (oracleCompare(beforeMarker, item) >= 0) {
            throw new Error('oracle assumption failed: before marker did not sort first');
          }
        }
        const beforePage = paginate(sorted, { cursor: encodeCursor(beforeMarker), limit: 100 });
        if (!deepEqual(beforePage.items, sorted.slice(0, 100))) {
          throw new Error('cursor before the first item did not restart at the first page');
        }
        if (beforePage.cursor !== undefined) throw new Error('before-first cursor produced an unexpected cursor');

        // Marker that sorts after every entry (-Infinity time, largest keys).
        const afterMarker: TestEntry = {
          repo: '\uffffzz',
          rkey: '\uffffzz',
          kind: '\uffffzz',
        };
        for (const item of sorted) {
          if (oracleCompare(afterMarker, item) < 0) {
            throw new Error('oracle assumption failed: after marker did not sort last');
          }
        }
        const afterPage = paginate(sorted, { cursor: encodeCursor(afterMarker), limit: 100 });
        if (afterPage.items.length !== 0) {
          throw new Error('cursor after the last item returned items');
        }
        if (afterPage.cursor !== undefined) throw new Error('after-last cursor produced an unexpected cursor');
      }),
      { numRuns: 130 },
    );
  });

  it('law 5: mergeTimeline equals the sorted union and does not mutate inputs', async () => {
    await fc.assert(
      fc.property(fc.tuple(entryListArb, entryListArb, entryListArb), ([first, second, third]) => {
        const snapshot = JSON.stringify([first, second, third]);
        const frozenGroups: [
          readonly TestEntry[],
          readonly TestEntry[],
          readonly TestEntry[],
        ] = [
          Object.freeze(first.map((entry) => Object.freeze({ ...entry }))),
          Object.freeze(second.map((entry) => Object.freeze({ ...entry }))),
          Object.freeze(third.map((entry) => Object.freeze({ ...entry }))),
        ];
        const merged = mergeTimeline<TestEntry>(...frozenGroups);
        const union: TestEntry[] = [
          ...frozenGroups[0],
          ...frozenGroups[1],
          ...frozenGroups[2],
        ];
        const expected = union.slice().sort(oracleCompare);
        if (!deepEqual(merged, expected)) {
          throw new Error(
            `mergeTimeline differs from sorted union: got ${JSON.stringify(merged.map(idOf))}, expected ${JSON.stringify(expected.map(idOf))}`,
          );
        }
        for (let index = 1; index < merged.length; index += 1) {
          if (oracleCompare(merged[index - 1] as TestEntry, merged[index] as TestEntry) > 0) {
            throw new Error('mergeTimeline output is not sorted by the oracle comparator');
          }
        }
        if (JSON.stringify([first, second, third]) !== snapshot) {
          throw new Error('mergeTimeline mutated its input groups');
        }
        if (mergeTimeline().length !== 0) throw new Error('mergeTimeline() with no groups must be empty');
      }),
      { numRuns: 150 },
    );
  });
});

// ---- deterministic edges ------------------------------------------------

describe('list deterministic edges (D15)', () => {
  it('exported constants match documented limits and resolveLimit defaults/caps', () => {
    expect(DEFAULT_LIST_LIMIT).toBe(50);
    expect(MAX_LIST_LIMIT).toBe(100);
    expect(resolveLimit(undefined)).toBe(50);
    expect(resolveLimit(Number.NaN)).toBe(50);
    expect(resolveLimit(Number.POSITIVE_INFINITY)).toBe(50);
    expect(resolveLimit(Number.NEGATIVE_INFINITY)).toBe(50);
    expect(resolveLimit(0)).toBe(1);
    expect(resolveLimit(-10)).toBe(1);
    expect(resolveLimit(1.9)).toBe(1);
    expect(resolveLimit(100)).toBe(100);
    expect(resolveLimit(101)).toBe(100);
    expect(resolveLimit(500)).toBe(100);
  });

  it('parsed timestamps honour offsets, invalid/missing sort last, and oracle parsing agrees', () => {
    const samples: Array<[number, number]> = [
      [Date.UTC(2026, 11, 17, 11, 0, 0, 123), 120],
      [Date.UTC(2026, 11, 17, 18, 0, 0, 0), -330],
      [Date.UTC(2026, 11, 17, 12, 0, 0, 999), 0],
    ];
    for (const [epochMs, offset] of samples) {
      const text = formatTimestamp(epochMs, offset);
      expect(Date.parse(text)).toBe(epochMs);
      expect(oracleTimeValue(text)).toBe(epochMs);
    }
    for (const invalid of INVALID_TIMESTAMPS) {
      expect(oracleTimeValue(invalid)).toBe(-Infinity);
      expect(timeValue(invalid)).toBe(-Infinity);
    }
    expect(timeValue(undefined)).toBe(-Infinity);
    expect(timeValue('2026-12-17T15:00:00+02:00')).toBe(timeValue('2026-12-17T13:00:00.000Z'));

    const entries: TestEntry[] = [
      { repo: 'did:plc:a', rkey: 'z', kind: 'post', createdAt: '2026-12-17T15:00:00+02:00' },
      { repo: 'did:plc:a', rkey: 'a', kind: 'post', createdAt: '2026-12-17T13:00:00.000Z' },
      { repo: 'did:plc:a', rkey: 'bad', kind: 'post', createdAt: 'not-a-date' },
      { repo: 'did:plc:a', rkey: 'missing', kind: 'post' },
      { repo: 'did:plc:a', rkey: 'old', kind: 'post', createdAt: '2026-12-17T12:59:59.999Z' },
    ];
    expect(sortEntries(entries).map((entry) => entry.rkey)).toEqual([
      'a',
      'z',
      'old',
      'bad',
      'missing',
    ]);

    const cursor = encodeCursor({ repo: 'did:plc:a', rkey: 'missing', kind: 'post' });
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(cursor)).toEqual({ repo: 'did:plc:a', rkey: 'missing', kind: 'post' });
    expect(() => decodeCursor('not-a-cursor')).toThrow(new Error('invalid cursor'));
  });

  it('buildProfileMap/withAuthor join profiles without mutating inputs', () => {
    const profiles: ProfileItem[] = [
      {
        did: 'did:plc:a',
        rkey: 'self',
        displayName: 'Alice',
        bio: 'Gardener',
        updatedAt: '2026-12-14T12:00:00Z',
      },
      {
        did: 'did:plc:b',
        rkey: 'self',
        displayName: 'Bob',
        avatar: { cid: 'avatar-cid', mimeType: 'image/png', size: 10 },
        updatedAt: '2026-12-14T12:00:00Z',
      },
    ];
    const profilesSnapshot = JSON.stringify(profiles);
    const map = buildProfileMap(profiles);
    expect(map.get('did:plc:a')).toEqual({ displayName: 'Alice', bio: 'Gardener' });
    expect(map.get('did:plc:b')).toEqual({
      displayName: 'Bob',
      avatar: { cid: 'avatar-cid', mimeType: 'image/png', size: 10 },
    });
    expect(map.get('did:plc:b')?.avatar).not.toBe(profiles[1]?.avatar);
    expect(JSON.stringify(profiles)).toBe(profilesSnapshot);

    const item: TestEntry = {
      repo: 'did:plc:a',
      rkey: 'r1',
      kind: 'post',
      createdAt: '2026-12-17T10:00:00.000Z',
    };
    const itemSnapshot = JSON.stringify(item);
    const joined = withAuthor(item, map);
    expect(joined.author).toEqual({ displayName: 'Alice', bio: 'Gardener' });
    expect(joined).not.toBe(item);
    expect(JSON.stringify(item)).toBe(itemSnapshot);
    expect(withAuthor({ repo: 'did:plc:z', rkey: 'r1' }, map).author).toBeUndefined();
    expect(withAuthor({ repo: 'did:plc:a', rkey: 'r1' }).author).toBeUndefined();

    const bobItem = withAuthor({ repo: 'did:plc:b', rkey: 'r1' }, map);
    expect(bobItem.author?.avatar).toEqual({ cid: 'avatar-cid', mimeType: 'image/png', size: 10 });
    expect(bobItem.author?.avatar).not.toBe(map.get('did:plc:b')?.avatar);
  });

  it('collectPerRepo records per-repo failures and continues with the remaining repos', async () => {
    const errors: ListError[] = [{ repo: 'did:plc:existing', message: 'already failed' }];
    const collected: string[] = [];
    const repos = ['did:plc:a', 'did:plc:b', 'did:plc:c', 'did:plc:d'];

    async function* read(repo: string): AsyncIterable<string> {
      if (repo === 'did:plc:b') throw new Error('boom');
      if (repo === 'did:plc:c') {
        yield 'c:1';
        throw new Error('late failure');
      }
      yield `${repo}:1`;
      yield `${repo}:2`;
    }

    await collectPerRepo(
      repos,
      read,
      (item, repo) => {
        collected.push(`${repo}=${item}`);
      },
      errors,
    );

    expect(collected).toEqual([
      'did:plc:a=did:plc:a:1',
      'did:plc:a=did:plc:a:2',
      'did:plc:c=c:1',
      'did:plc:d=did:plc:d:1',
      'did:plc:d=did:plc:d:2',
    ]);
    expect(errors).toEqual([
      { repo: 'did:plc:existing', message: 'already failed' },
      { repo: 'did:plc:b', message: 'boom' },
      { repo: 'did:plc:c', message: 'late failure' },
    ]);
  });

  it('withAuthor returns a fresh object without an author key when the repo has no profile', () => {
    const item: TestEntry = { repo: 'did:plc:z', rkey: 'r1', kind: 'post' };
    const joined = withAuthor(item);
    expect(joined).not.toBe(item);
    expect(joined).toEqual(item);
    expect(Object.prototype.hasOwnProperty.call(joined, 'author')).toBe(false);
    joined.rkey = 'changed';
    joined.kind = 'media';
    expect(item).toEqual({ repo: 'did:plc:z', rkey: 'r1', kind: 'post' });

    const map = buildProfileMap([
      {
        did: 'did:plc:a',
        rkey: 'self',
        displayName: 'Alice',
        updatedAt: '2026-12-14T12:00:00Z',
      },
    ]);
    const other: TestEntry = { repo: 'did:plc:z', rkey: 'r1', kind: 'post' };
    const joinedOther = withAuthor(other, map);
    expect(joinedOther).not.toBe(other);
    expect(Object.prototype.hasOwnProperty.call(joinedOther, 'author')).toBe(false);
    joinedOther.rkey = 'changed';
    expect(other.rkey).toBe('r1');
  });

  it('decodeCursor and paginate reject corrupted base64url tokens and cursor envelopes with missing fields', () => {
    const valid = encodeCursor({ repo: 'did:plc:a', rkey: 'r1', kind: 'post' });
    expect(decodeCursor(valid)).toEqual({ repo: 'did:plc:a', rkey: 'r1', kind: 'post' });
    for (const illegal of ['!', '=', ' ', '.', '\t', '\n']) {
      const corrupted = [
        `${valid}${illegal}`,
        `${illegal}${valid}`,
        `${valid.slice(0, 4)}${illegal}${valid.slice(4)}`,
      ];
      for (const cursor of corrupted) {
        expectInvalidCursor(() => decodeCursor(cursor), cursor);
        expectInvalidCursor(() => paginate([], { cursor }), cursor);
      }
    }

    const missingFields = [
      { v: 1, repo: 'did:plc:a', rkey: 'r1' },
      { v: 1, rkey: 'r1', createdAt: null },
      { v: 1, repo: 'did:plc:a', createdAt: null },
    ];
    for (const envelope of missingFields) {
      const cursor = Buffer.from(JSON.stringify(envelope), 'utf8').toString('base64url');
      expectInvalidCursor(() => decodeCursor(cursor), cursor);
      expectInvalidCursor(() => paginate([], { cursor }), cursor);
    }
  });

  it('compareEntries orders strings by UTF-16 code units independent of locale collation', () => {
    const at = '2026-12-17T10:00:00.000Z';
    const upperRepo: TestEntry = { repo: 'did:plc:B', rkey: 'r1', kind: 'post', createdAt: at };
    const lowerRepo: TestEntry = { repo: 'did:plc:a', rkey: 'r1', kind: 'post', createdAt: at };
    expect(compareEntries(upperRepo, lowerRepo)).toBe(-1);
    expect(compareEntries(lowerRepo, upperRepo)).toBe(1);

    const accentKind: TestEntry = { repo: 'did:plc:a', rkey: 'r1', kind: 'é', createdAt: at };
    const zKind: TestEntry = { repo: 'did:plc:a', rkey: 'r1', kind: 'z', createdAt: at };
    expect(compareEntries(accentKind, zKind)).toBe(1);
    expect(compareEntries(zKind, accentKind)).toBe(-1);

    const upperRkey: TestEntry = { repo: 'did:plc:a', rkey: 'R1', kind: 'post', createdAt: at };
    expect(compareEntries(upperRkey, lowerRepo)).toBe(-1);
    expect(sortEntries([lowerRepo, accentKind, upperRepo, zKind])).toEqual([
      upperRepo,
      lowerRepo,
      zKind,
      accentKind,
    ]);
  });

  it('collectPerRepo awaits async onItem handlers in order and records async rejections before later repos', async () => {
    const errors: ListError[] = [];
    const events: string[] = [];
    async function* read(repo: string): AsyncIterable<string> {
      yield `${repo}:1`;
      yield `${repo}:2`;
    }
    await collectPerRepo(
      ['did:plc:a', 'did:plc:b'],
      read,
      async (item, repo) => {
        events.push(`start:${item}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (item === 'did:plc:a:2') throw new Error('async boom');
        events.push(`done:${repo}=${item}`);
      },
      errors,
    );
    events.push('collect-resolved');
    expect(events).toEqual([
      'start:did:plc:a:1',
      'done:did:plc:a=did:plc:a:1',
      'start:did:plc:a:2',
      'start:did:plc:b:1',
      'done:did:plc:b=did:plc:b:1',
      'start:did:plc:b:2',
      'done:did:plc:b=did:plc:b:2',
      'collect-resolved',
    ]);
    expect(errors).toEqual([{ repo: 'did:plc:a', message: 'async boom' }]);
  });

  it('collectPerRepo records non-Error throws and falls back for an empty message', async () => {
    const errors: ListError[] = [];
    // eslint-disable-next-line no-throw-literal
    async function* read(repo: string): AsyncIterable<string> {
      if (repo === 'did:plc:a') throw '';
      if (repo === 'did:plc:b') throw 42;
      if (repo === 'did:plc:c') throw new Error('');
      yield 'never';
    }
    await collectPerRepo(['did:plc:a', 'did:plc:b', 'did:plc:c'], read, () => {}, errors);
    expect(errors).toEqual([
      { repo: 'did:plc:a', message: 'failed to read records' },
      { repo: 'did:plc:b', message: '42' },
      { repo: 'did:plc:c', message: 'Error' },
    ]);
  });
});
