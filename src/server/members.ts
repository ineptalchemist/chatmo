// Member roster and allowlist rules shared by the real space service and the
// fake fixture view. The roster is the set of `com.yapchat.member` records in
// the space authority's repo; roles come from those records, write capability
// from the space writer set.
import { member } from './lexicons';
import type { SpaceMember } from './space-view';

export const NOT_ALLOWLISTED_ERROR = 'not on the community allowlist';

export interface RosterRecord {
  did: string;
  role: string;
  addedAt: string;
}

// Decode one `com.yapchat.member` record value. Returns null for anything that
// does not validate against the lexicon (e.g. a malformed record).
export function decodeMemberRecord(value: unknown): RosterRecord | null {
  const parsed = member.$safeParse(value);
  if (!parsed.success) return null;
  const { subject, role, addedAt } = parsed.value;
  return { did: subject, role, addedAt };
}

// Build the sorted member roster from decoded member records. `read` is true
// for every roster entry; `write` is true only for DIDs in the space writer
// set. A subject listed more than once appears once (first record wins).
export function buildMemberRoster(
  records: readonly RosterRecord[],
  writers: Iterable<string> = [],
): SpaceMember[] {
  const writerSet = new Set(writers);
  const byDid = new Map<string, SpaceMember>();
  for (const record of records) {
    if (byDid.has(record.did)) continue;
    byDid.set(record.did, {
      did: record.did,
      read: true,
      write: writerSet.has(record.did),
      role: record.role,
    });
  }
  return [...byDid.values()].sort((a, b) => a.did.localeCompare(b.did));
}

// Bootstrap rule: while the roster is empty, the space authority (the account
// that created the space) may still write, so it can set the space up before
// the first member record exists. Any other DID, and any DID once the roster is
// non-empty, must appear in the roster.
export function isAllowlisted(
  roster: readonly (Pick<SpaceMember, 'did'> & { write?: boolean })[],
  did: string,
  authority?: string,
): boolean {
  if (roster.length === 0) return authority !== undefined && did === authority;
  return roster.some((entry) => entry.did === did && entry.write !== false);
}

export function assertAllowlisted(
  roster: readonly (Pick<SpaceMember, 'did'> & { write?: boolean })[],
  did: string,
  authority?: string,
): void {
  if (!isAllowlisted(roster, did, authority)) {
    throw new Error(NOT_ALLOWLISTED_ERROR);
  }
}
