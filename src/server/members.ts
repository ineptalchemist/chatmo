// Member roster and allowlist rules shared by the real space service and the
// fake fixture view. The roster is the set of `space.chatmo.member` records in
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

// Decode one `space.chatmo.member` record value. Returns null for anything that
// does not validate against the lexicon (e.g. a malformed record).
export function decodeMemberRecord(value: unknown): RosterRecord | null {
  const parsed = member.$safeParse(value);
  if (!parsed.success) return null;
  const { subject, role, addedAt } = parsed.value;
  return { did: subject, role, addedAt };
}

// Build the sorted member roster from decoded member records. `read` and
// `write` are true for every roster entry: the roster itself is the accepted
// friend/membership intent, not the space writer set (a freshly added friend
// has no writer-set row until their first write). A subject listed more than
// once appears once (first record wins).
export function buildMemberRoster(records: readonly RosterRecord[]): SpaceMember[] {
  const byDid = new Map<string, SpaceMember>();
  for (const record of records) {
    if (byDid.has(record.did)) continue;
    byDid.set(record.did, {
      did: record.did,
      read: true,
      write: true,
      role: record.role,
    });
  }
  return [...byDid.values()].sort((a, b) => a.did.localeCompare(b.did));
}

// Allowlist rule: the space authority (the owner) is always allowed in its own
// space, whether or not a roster exists. Other DIDs must appear in the roster
// (with write not explicitly disabled) - including while the roster is empty,
// when nobody else is allowed. A failed roster read is handled by the caller
// (deny all) before this check.
export function isAllowlisted(
  roster: readonly (Pick<SpaceMember, 'did'> & { write?: boolean })[],
  did: string,
  authority?: string,
): boolean {
  if (authority !== undefined && did === authority) return true;
  if (roster.length === 0) return false;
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
