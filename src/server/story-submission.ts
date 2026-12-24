// D32: idempotency keys for story posting. Each composer render carries a fresh
// 13-character TID-shaped id; a valid posted id becomes the story record's
// explicit rkey, so retries and duplicate submissions resolve to one record.
import { randomBytes } from 'node:crypto';

const TID_ALPHABET = '234567abcdefghijklmnopqrstuvwxyz';
const STORY_SUBMISSION_ID_PATTERN =
  /^[234567abcdefghij][234567abcdefghijklmnopqrstuvwxyz]{12}$/;
const TID_TIME_MASK = (1n << 53n) - 1n;
const CLOCK_ID = randomBytes(2).readUInt16BE(0) & 0x3ff;
let lastMicros = 0n;

export function isStorySubmissionId(value: unknown): value is string {
  return typeof value === 'string' && STORY_SUBMISSION_ID_PATTERN.test(value);
}

// TID layout: 1 zero bit, 53-bit microsecond timestamp, 10-bit clock id,
// base32-sortable 13 chars. Microseconds are forced monotonic per process so
// two composer renders never share a submission key.
export function newStorySubmissionId(
  nowMs: number = Date.now(),
  clockId: number = CLOCK_ID,
): string {
  let micros = BigInt(Math.max(0, Math.floor(nowMs))) * 1000n;
  if (micros <= lastMicros) micros = lastMicros + 1n;
  lastMicros = micros;
  let value = ((micros & TID_TIME_MASK) << 10n) | BigInt(Math.floor(clockId) & 0x3ff);
  let id = '';
  for (let i = 0; i < 13; i += 1) {
    id = TID_ALPHABET[Number(value & 31n)] + id;
    value >>= 5n;
  }
  return id;
}
