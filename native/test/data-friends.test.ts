import { describe, expect, it } from 'vitest';
import { evaluateMutual, type MutualEvaluation, type MemberRecordView } from '../../shared/mutual-rules';
import mutualFixtures from '../../fixtures/mutual-rules.json';
import {
  FRIEND_STATE_STORAGE_KEY,
  FriendLocalStateStore,
  MemoryFriendStateStorage,
} from '../src/data/friend-state';
import {
  FriendsService,
  type FriendIdentityResolver,
  type FriendMembershipEntry,
  type FriendSpaceHandle,
  type FriendsSpaceAdapter,
  type FriendInfo,
  type FriendsState,
} from '../src/data/friends';
import {
  INVITE_NSIDS,
  InviteRpcError,
  type InviteCreateInput,
  type InviteCreateResult,
  type InviteIdInput,
  type InviteListPage,
  type InviteListParams,
  type InviteRefInput,
  type InviteRendezvousClient,
  type InviteResponse,
  type InviteView,
  type InviteCancelResult,
  type InviteAckResult,
} from '../src/data/invites';
import {
  createMember,
  putProfile,
  MEMBER_COLLECTION,
  PROFILE_COLLECTION,
} from '../src/data/records';
import {
  ownSpaceUri,
  type SpaceReadClient,
  type SpaceStore,
} from '../src/data/spaces';
import type { DidDocumentView, PublicProfileView } from '../src/data/identity';
import { FakeSpaceStore, fakeReadClient, recordNotFoundError } from './fake-space-store';

const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bob';
const CAROL = 'did:plc:carol';
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const START = Date.UTC(2026, 11, 25, 12, 0, 0);

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

class TestSpaceStore extends FakeSpaceStore {
  failListMember = false;
  failMemberRecordWrite = false;

  constructor(
    did: string,
    private readonly events: string[],
  ) {
    super(did);
  }

  override async create(record: unknown, options?: { rkey?: string }): Promise<{ uri: string; cid: string }> {
    const value = record as { $type?: string };
    if (this.failMemberRecordWrite && value.$type === MEMBER_COLLECTION) {
      throw new Error('member record write failed');
    }
    this.events.push(`space:${this.did}:create:${value.$type}`);
    return super.create(record, options);
  }

  override async put(record: unknown, options?: { rkey?: string }): Promise<{ uri: string; cid: string }> {
    const value = record as { $type?: string };
    if (this.failMemberRecordWrite && value.$type === MEMBER_COLLECTION) {
      throw new Error('member record write failed');
    }
    this.events.push(`space:${this.did}:put:${value.$type}:${options?.rkey ?? ''}`);
    return super.put(record, options);
  }

  override async delete(collection: string, options?: { rkey?: string }): Promise<void> {
    this.events.push(`space:${this.did}:delete:${collection}:${options?.rkey ?? ''}`);
    return super.delete(collection, options);
  }

  override async list(
    collection: string,
    options?: { repo?: string; limit?: number; cursor?: string; signal?: AbortSignal },
  ): Promise<{ records: import('../src/data/spaces').SpaceListedRecord[]; cursor?: string }> {
    if (this.failListMember && collection === MEMBER_COLLECTION) {
      const error = new Error('roster denied');
      Object.assign(error, { status: 403, error: 'Forbidden' });
      throw error;
    }
    return super.list(collection, options);
  }
}

interface AdapterOptions {
  events?: string[];
  now?: () => number;
}

class FakeFriendsSpace implements FriendsSpaceAdapter {
  readonly events: string[];
  readonly stores = new Map<string, TestSpaceStore>();
  readonly members = new Map<string, FriendMembershipEntry[]>();
  readonly memberListErrors = new Set<string>();
  readonly otherErrors = new Map<string, () => unknown>();
  readonly putMembersFailures = new Set<string>();
  readonly openOtherCalls: string[] = [];
  readonly listMembersCalls: string[] = [];
  readonly putMembersCalls: Array<{ viewerDid: string; members: FriendMembershipEntry[] }> = [];

  constructor(options: AdapterOptions = {}) {
    this.events = options.events ?? [];
  }

  ensureStore(did: string): TestSpaceStore {
    let store = this.stores.get(did);
    if (!store) {
      store = new TestSpaceStore(did, this.events);
      this.stores.set(did, store);
    }
    return store;
  }

  setMembers(did: string, members: FriendMembershipEntry[]): void {
    this.members.set(did, members.map((entry) => ({ ...entry })));
  }

  addMembership(did: string, friendDid: string): void {
    const list = this.members.get(did) ?? [];
    if (!list.some((entry) => entry.did === friendDid)) {
      list.push({ did: friendDid, read: true, write: true });
    }
    this.members.set(did, list);
  }

  memberDids(did: string): string[] {
    return (this.members.get(did) ?? []).map((entry) => entry.did).sort();
  }

  memberRecordKeys(did: string): string[] {
    const store = this.ensureStore(did);
    return [...store.records.values()]
      .filter((record) => record.collection === MEMBER_COLLECTION)
      .map((record) => record.rkey)
      .sort();
  }

  memberRecordSubjects(did: string): string[] {
    const store = this.ensureStore(did);
    const subjects: string[] = [];
    for (const record of store.records.values()) {
      if (record.collection !== MEMBER_COLLECTION) continue;
      const value = record.value as { subject?: unknown };
      if (typeof value.subject === 'string') subjects.push(value.subject);
    }
    return subjects.sort();
  }

  seedMemberRecord(did: string, rkey: string, value: Record<string, unknown>): void {
    const store = this.ensureStore(did);
    store.putStored({
      collection: MEMBER_COLLECTION,
      rkey,
      cid: `cid-${did}-${rkey}`,
      value: { $type: MEMBER_COLLECTION, ...value },
      valid: true,
    });
  }

  async ensureOwnSpace(viewerDid: string): Promise<FriendSpaceHandle> {
    const space = this.ensureStore(viewerDid);
    return { uri: ownSpaceUri(viewerDid), space };
  }

  async openOwnSpace(viewerDid: string): Promise<FriendSpaceHandle> {
    const uri = ownSpaceUri(viewerDid);
    if (!this.stores.has(viewerDid)) {
      throw Object.assign(new Error('Space not found'), { status: 404, error: 'SpaceNotFound' });
    }
    return { uri, space: this.ensureStore(viewerDid) };
  }

  async openOtherSpace(viewerDid: string, ownerDid: string): Promise<SpaceReadClient> {
    this.openOtherCalls.push(`${viewerDid}->${ownerDid}`);
    const customError = this.otherErrors.get(ownerDid);
    if (customError) throw customError();
    if (viewerDid !== ownerDid) {
      const ownerMembers = this.members.get(ownerDid) ?? [];
      const allowed = ownerMembers.some((entry) => entry.did === viewerDid && entry.read);
      if (!allowed) {
        throw Object.assign(new Error('Space not found'), { status: 400, error: 'SpaceNotFound' });
      }
    }
    return fakeReadClient(this.ensureStore(ownerDid));
  }

  async listMembers(viewerDid: string, _uri: string): Promise<FriendMembershipEntry[]> {
    this.listMembersCalls.push(viewerDid);
    if (this.memberListErrors.has(viewerDid)) throw new Error('members transient');
    return (this.members.get(viewerDid) ?? []).map((entry) => ({ ...entry }));
  }

  async putMembers(
    viewerDid: string,
    _uri: string,
    members: FriendMembershipEntry[],
  ): Promise<void> {
    this.putMembersCalls.push({ viewerDid, members: members.map((m) => ({ ...m })) });
    if (this.putMembersFailures.has(viewerDid)) throw new Error('putMembers failed');
    const existing = new Map((this.members.get(viewerDid) ?? []).map((entry) => [entry.did, entry]));
    for (const member of members) existing.set(member.did, { ...member });
    this.members.set(viewerDid, [...existing.values()]);
    this.events.push(`members:put:${viewerDid}:${members.map((m) => m.did).join(',')}`);
  }

  async removeMembers(viewerDid: string, _uri: string, dids: string[]): Promise<void> {
    const remove = new Set(dids);
    const remaining = (this.members.get(viewerDid) ?? []).filter((entry) => !remove.has(entry.did));
    this.members.set(viewerDid, remaining);
    this.events.push(`members:remove:${viewerDid}:${dids.join(',')}`);
  }
}

interface FakeInviteRow extends InviteView {
  responderDid?: string;
}

type ConfirmOverride = (
  actorDid: string,
  id: string,
  server: FakeRendezvousServer,
) => InviteView | Promise<InviteView>;

class FakeRendezvousServer {
  readonly rows = new Map<string, FakeInviteRow>();
  readonly events: string[];
  readonly now: () => number;
  readonly overrides = new Map<string, (actorDid: string, input: unknown) => unknown>();
  private seq = 0;

  constructor(events: string[], now: () => number) {
    this.events = events;
    this.now = now;
  }

  private iso(offsetMs: number): string {
    return new Date(this.now() + offsetMs).toISOString();
  }

  private copy(row: FakeInviteRow): InviteView {
    const view: InviteView = {
      id: row.id,
      inviterDid: row.inviterDid,
      inviteeDid: row.inviteeDid,
      status: row.status,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      requiresSecret: row.requiresSecret,
    };
    if (row.respondedAt !== undefined) view.respondedAt = row.respondedAt;
    if (row.claimExpiresAt !== undefined) view.claimExpiresAt = row.claimExpiresAt;
    return view;
  }

  private requireRow(id: string): FakeInviteRow {
    const row = this.rows.get(id);
    if (!row) throw new InviteRpcError('NotFound', 'invite not found', { status: 404 });
    return row;
  }

  list(actorDid: string, direction: InviteListParams['direction'] = 'all'): InviteListPage {
    this.events.push(`invite:list:${direction ?? 'all'}:${actorDid}`);
    const invites = [...this.rows.values()]
      .filter((row) => {
        if (direction === 'incoming') return row.inviteeDid === actorDid;
        if (direction === 'outgoing') return row.inviterDid === actorDid;
        return row.inviterDid === actorDid || row.inviteeDid === actorDid;
      })
      .map((row) => this.copy(row));
    return { invites };
  }

  create(actorDid: string, input: InviteCreateInput): InviteCreateResult {
    this.events.push(`invite:create:${actorDid}`);
    const override = this.overrides.get('create');
    if (override) return override(actorDid, input) as InviteCreateResult;
    const inviteeDid = input.inviteeDid ?? null;
    if (inviteeDid) {
      const existing = [...this.rows.values()].find(
        (row) =>
          row.inviterDid === actorDid &&
          row.inviteeDid === inviteeDid &&
          row.status === 'pending',
      );
      if (existing) {
        return { invite: this.copy(existing), secret: null, reused: true };
      }
    }
    this.seq += 1;
    const id = `invite${String(this.seq).padStart(16, '0')}`;
    const row: FakeInviteRow = {
      id,
      inviterDid: actorDid,
      inviteeDid,
      status: 'pending',
      createdAt: this.iso(0),
      expiresAt: this.iso(7 * DAY),
      requiresSecret: false,
    };
    this.rows.set(id, row);
    return { invite: this.copy(row), secret: null, reused: false };
  }

  claim(actorDid: string, input: InviteRefInput): InviteResponse {
    this.events.push(`invite:claim:${actorDid}:${input.id}`);
    const override = this.overrides.get('claim');
    if (override) return override(actorDid, input) as InviteResponse;
    const row = this.requireRow(input.id);
    if (row.inviterDid === actorDid) {
      throw new InviteRpcError('Conflict', 'cannot claim own invite', { status: 409 });
    }
    if (row.inviteeDid !== null && row.inviteeDid !== actorDid) {
      throw new InviteRpcError('NotFound', 'invite not found', { status: 404 });
    }
    if (row.status === 'declined') {
      throw new InviteRpcError('Conflict', 'invite declined', { status: 409 });
    }
    if (row.status === 'accepted') {
      if (row.inviteeDid === actorDid) return { invite: this.copy(row) };
      throw new InviteRpcError('NotFound', 'invite not found', { status: 404 });
    }
    if (row.status === 'accepting' && row.responderDid && row.responderDid !== actorDid) {
      throw new InviteRpcError('Conflict', 'invite already claimed', { status: 409 });
    }
    row.status = 'accepting';
    row.inviteeDid = actorDid;
    row.responderDid = actorDid;
    row.claimExpiresAt = this.iso(2 * MINUTE);
    return { invite: this.copy(row) };
  }

  confirm(actorDid: string, input: InviteIdInput): InviteResponse {
    this.events.push(`invite:confirm:${actorDid}:${input.id}`);
    const override = this.overrides.get('confirm');
    if (override) return override(actorDid, input) as InviteResponse;
    const row = this.requireRow(input.id);
    if (row.status !== 'accepting' || row.responderDid !== actorDid) {
      throw new InviteRpcError('Conflict', 'invite not claimed by caller', { status: 409 });
    }
    row.status = 'accepted';
    row.respondedAt = this.iso(0);
    delete row.claimExpiresAt;
    return { invite: this.copy(row) };
  }

  abort(actorDid: string, input: InviteRefInput): InviteResponse {
    this.events.push(`invite:abort:${actorDid}:${input.id}`);
    const override = this.overrides.get('abort');
    if (override) return override(actorDid, input) as InviteResponse;
    const row = this.requireRow(input.id);
    if (row.status === 'accepted') {
      throw new InviteRpcError('Conflict', 'invite already accepted', { status: 409 });
    }
    row.status = 'pending';
    delete row.claimExpiresAt;
    delete row.responderDid;
    return { invite: this.copy(row) };
  }

  decline(actorDid: string, input: InviteRefInput): InviteResponse {
    this.events.push(`invite:decline:${actorDid}:${input.id}`);
    const override = this.overrides.get('decline');
    if (override) return override(actorDid, input) as InviteResponse;
    const row = this.requireRow(input.id);
    if (row.inviterDid === actorDid) {
      throw new InviteRpcError('Conflict', 'cannot decline own invite', { status: 409 });
    }
    if (row.status === 'accepted') {
      throw new InviteRpcError('Conflict', 'invite already accepted', { status: 409 });
    }
    row.status = 'declined';
    row.respondedAt = this.iso(0);
    return { invite: this.copy(row) };
  }

  cancel(actorDid: string, input: InviteIdInput): InviteCancelResult {
    this.events.push(`invite:cancel:${actorDid}:${input.id}`);
    const override = this.overrides.get('cancel');
    if (override) return override(actorDid, input) as InviteCancelResult;
    const row = this.requireRow(input.id);
    if (row.inviterDid !== actorDid) {
      throw new InviteRpcError('NotFound', 'invite not found', { status: 404 });
    }
    if (row.status !== 'pending') {
      throw new InviteRpcError('Conflict', 'invite is not pending', { status: 409 });
    }
    this.rows.delete(input.id);
    return { id: input.id, status: 'cancelled' };
  }

  ack(actorDid: string, input: InviteIdInput): InviteAckResult {
    this.events.push(`invite:ack:${actorDid}:${input.id}`);
    const override = this.overrides.get('ack');
    if (override) return override(actorDid, input) as InviteAckResult;
    const row = this.requireRow(input.id);
    if (row.inviterDid !== actorDid) {
      throw new InviteRpcError('NotFound', 'invite not found', { status: 404 });
    }
    if (row.status !== 'accepted' && row.status !== 'declined') {
      throw new InviteRpcError('Conflict', 'invite is not terminal', { status: 409 });
    }
    this.rows.delete(input.id);
    return { id: input.id, acknowledged: true };
  }
}

class FakeInviteClient implements InviteRendezvousClient {
  constructor(
    private readonly server: FakeRendezvousServer,
    private readonly actorDid: string,
  ) {}

  async createInvite(input?: InviteCreateInput): Promise<InviteCreateResult> {
    return this.server.create(this.actorDid, input ?? {});
  }

  async listInvites(params?: InviteListParams): Promise<InviteListPage> {
    return this.server.list(this.actorDid, params?.direction);
  }

  async claimInvite(input: InviteRefInput): Promise<InviteResponse> {
    return this.server.claim(this.actorDid, input);
  }

  async confirmInvite(input: InviteIdInput): Promise<InviteResponse> {
    return this.server.confirm(this.actorDid, input);
  }

  async abortInvite(input: InviteRefInput): Promise<InviteResponse> {
    return this.server.abort(this.actorDid, input);
  }

  async declineInvite(input: InviteRefInput): Promise<InviteResponse> {
    return this.server.decline(this.actorDid, input);
  }

  async cancelInvite(input: InviteIdInput): Promise<InviteCancelResult> {
    return this.server.cancel(this.actorDid, input);
  }

  async ackInvite(input: InviteIdInput): Promise<InviteAckResult> {
    return this.server.ack(this.actorDid, input);
  }
}

class FakeIdentity implements FriendIdentityResolver {
  readonly handles = new Map<string, string>();
  readonly handleToDid = new Map<string, string>();
  readonly docs = new Map<string, DidDocumentView>();
  readonly profiles = new Map<string, PublicProfileView>();

  setProfile(
    did: string,
    handle: string,
    displayName: string | null,
    avatar?: { cid: string; mimeType: string; size: number },
  ): void {
    this.handles.set(did, handle);
    this.handleToDid.set(handle, did);
    this.docs.set(did, {
      did,
      handle,
      pdsUrl: 'https://pds.example',
      alsoKnownAs: [`at://${handle}`],
    });
    this.profiles.set(did, {
      did,
      displayName,
      description: null,
      avatarCid: avatar?.cid ?? null,
      avatarMimeType: avatar?.mimeType ?? null,
      avatarSize: avatar?.size ?? null,
    });
  }

  async resolveHandle(handle: string): Promise<string | null> {
    return this.handleToDid.get(handle) ?? null;
  }

  async resolveDidDocument(did: string): Promise<DidDocumentView | null> {
    return this.docs.get(did) ?? null;
  }

  async getPublicProfile(did: string): Promise<PublicProfileView | null> {
    return this.profiles.get(did) ?? null;
  }
}

function makeWorld(options: { names?: string[]; seedIdentity?: boolean } = {}) {
  const clock = { now: START };
  const events: string[] = [];
  const adapter = new FakeFriendsSpace({ events });
  const friendState = new FriendLocalStateStore({ storage: new MemoryFriendStateStorage() });
  const rendezvous = new FakeRendezvousServer(events, () => clock.now);
  const identity = new FakeIdentity();
  const names = options.names ?? ['alice', 'bob', 'carol'];
  const dids: Record<string, string> = {};
  const services = new Map<string, FriendsService>();
  for (const name of names) {
    const did = `did:plc:${name}`;
    dids[name] = did;
    adapter.ensureStore(did);
    if (options.seedIdentity !== false) {
      identity.setProfile(did, `${name}.test`, name[0]!.toUpperCase() + name.slice(1));
    }
    services.set(
      did,
      new FriendsService({
        space: adapter,
        invites: new FakeInviteClient(rendezvous, did),
        friendState,
        identity,
        now: () => clock.now,
      }),
    );
  }
  const serviceFor = (nameOrDid: string): FriendsService => {
    const did = dids[nameOrDid] ?? nameOrDid;
    const service = services.get(did);
    if (!service) throw new Error(`no service for ${nameOrDid}`);
    return service;
  };
  const didFor = (name: string): string => {
    const did = dids[name];
    if (!did) throw new Error(`no did for ${name}`);
    return did;
  };
  return {
    clock,
    events,
    adapter,
    friendState,
    rendezvous,
    identity,
    dids,
    didFor,
    svc: serviceFor,
    serviceFor,
  };
}

type World = ReturnType<typeof makeWorld>;

function seedOwnHalf(world: World, viewerName: string, otherName: string): void {
  const viewer = world.didFor(viewerName);
  const other = world.didFor(otherName);
  world.adapter.addMembership(viewer, other);
  world.adapter.seedMemberRecord(viewer, other, {
    subject: other,
    role: 'friend',
    addedAt: new Date(world.clock.now).toISOString(),
  });
}

function makeMutualRaw(world: World, aName: string, bName: string): void {
  seedOwnHalf(world, aName, bName);
  seedOwnHalf(world, bName, aName);
}

async function makeMutual(world: World, aName: string, bName: string): Promise<void> {
  const a = world.didFor(aName);
  const b = world.didFor(bName);
  const invited = await world.svc(aName).inviteFriend(a, b);
  expect(invited).toEqual({ status: 'pending', did: b });
  await world.svc(bName).acceptInvite(b, a);
  const aliceState = await world.svc(aName).getFriendsState(a);
  expect(aliceState.friends.map((f) => f.did)).toContain(b);
  // Let the 5 s non-mutual verification cache from accept expire on the
  // invitee side before their next signed-in sync.
  world.clock.now += 6_000;
  const bobState = await world.svc(bName).getFriendsState(b);
  expect(bobState.friends.map((f) => f.did)).toContain(a);
}

function filterEvents(events: string[], prefixes: string[]): string[] {
  return events.filter((event) => prefixes.some((prefix) => event.startsWith(prefix)));
}

// ---------------------------------------------------------------------------
// Own half
// ---------------------------------------------------------------------------

describe('own half add/remove and repair (D34)', () => {
  it('writes membership before the DID-keyed member record and is idempotent', async () => {
    const world = makeWorld();
    const alice = ALICE;
    world.events.length = 0;

    await world.svc('alice').addMemberInOwnSpace(alice, BOB);
    expect(world.events).toEqual([
      `members:put:${alice}:${BOB}`,
      `space:${alice}:put:${MEMBER_COLLECTION}:${BOB}`,
    ]);
    expect(world.adapter.memberDids(alice)).toEqual([BOB]);
    expect(world.adapter.putMembersCalls[0]?.members).toEqual([
      { did: BOB, read: true, write: true },
    ]);
    expect(world.adapter.memberRecordKeys(alice)).toEqual([BOB]);
    const record = world.adapter.ensureStore(alice).records.get(`${MEMBER_COLLECTION}/${BOB}`);
    expect(record?.value).toMatchObject({
      $type: MEMBER_COLLECTION,
      subject: BOB,
      role: 'friend',
      addedAt: new Date(START).toISOString(),
    });

    // Idempotent: putMembers is safe to repeat; no duplicate record is written.
    world.events.length = 0;
    await world.svc('alice').addMemberInOwnSpace(alice, BOB);
    expect(world.events).toEqual([`members:put:${alice}:${BOB}`]);
    expect(world.adapter.memberRecordKeys(alice)).toEqual([BOB]);
  });

  it('removes membership before deleting all matching records (legacy duplicates included)', async () => {
    const world = makeWorld();
    const alice = ALICE;
    await world.svc('alice').addMemberInOwnSpace(alice, BOB);
    await world.svc('alice').addMemberInOwnSpace(alice, CAROL);
    // Legacy TID-keyed duplicate for Bob.
    await createMember(
      world.adapter.ensureStore(alice),
      { subject: BOB as never, role: 'friend', addedAt: new Date(START).toISOString() as never },
      { rkey: 'legacyBobKey' },
    );
    world.events.length = 0;

    await world.svc('alice').removeMemberFromOwnSpace(alice, BOB);
    expect(world.events).toEqual([
      `members:remove:${alice}:${BOB}`,
      `space:${alice}:delete:${MEMBER_COLLECTION}:${BOB}`,
      `space:${alice}:delete:${MEMBER_COLLECTION}:legacyBobKey`,
    ]);
    expect(world.adapter.memberDids(alice)).toEqual([CAROL]);
    expect(world.adapter.memberRecordSubjects(alice)).toEqual([CAROL]);
  });

  it('treats a missing own space as an idempotent removal', async () => {
    const world = makeWorld({ names: ['alice'] });
    await expect(world.svc('alice').removeMemberFromOwnSpace(ALICE, BOB)).resolves.toBeUndefined();
  });

  it('repairs membership without a record by adding the DID-keyed record', async () => {
    const world = makeWorld();
    world.adapter.addMembership(ALICE, BOB);
    world.events.length = 0;
    await world.svc('alice').repairOwnHalf(ALICE);
    expect(world.events).toEqual([`space:${ALICE}:put:${MEMBER_COLLECTION}:${BOB}`]);
    expect(world.adapter.memberRecordKeys(ALICE)).toEqual([BOB]);
    expect(world.adapter.memberRecordSubjects(ALICE)).toEqual([BOB]);
  });

  it('repairs a record without membership by deleting it', async () => {
    const world = makeWorld();
    world.adapter.seedMemberRecord(ALICE, BOB, {
      subject: BOB,
      role: 'friend',
      addedAt: new Date(START).toISOString(),
    });
    world.events.length = 0;
    await world.svc('alice').repairOwnHalf(ALICE);
    expect(world.events).toEqual([`space:${ALICE}:delete:${MEMBER_COLLECTION}:${BOB}`]);
    expect(world.adapter.memberRecordKeys(ALICE)).toEqual([]);
  });

  it('repairs duplicate records by keeping the DID-keyed record', async () => {
    const world = makeWorld();
    world.adapter.addMembership(ALICE, BOB);
    world.adapter.seedMemberRecord(ALICE, BOB, {
      subject: BOB,
      role: 'friend',
      addedAt: new Date(START).toISOString(),
    });
    world.adapter.seedMemberRecord(ALICE, 'legacy1', {
      subject: BOB,
      role: 'friend',
      addedAt: new Date(START).toISOString(),
    });
    world.adapter.seedMemberRecord(ALICE, 'legacy2', {
      subject: BOB,
      role: 'friend',
      addedAt: new Date(START).toISOString(),
    });
    world.events.length = 0;
    await world.svc('alice').repairOwnHalf(ALICE);
    expect(world.adapter.memberRecordKeys(ALICE)).toEqual([BOB]);
    expect(filterEvents(world.events, [`space:${ALICE}:delete`])).toHaveLength(2);
  });

  it('keeps one record when all duplicates are legacy TID-keyed', async () => {
    const world = makeWorld();
    world.adapter.addMembership(ALICE, BOB);
    world.adapter.seedMemberRecord(ALICE, 'legacyA', {
      subject: BOB,
      role: 'friend',
      addedAt: new Date(START).toISOString(),
    });
    world.adapter.seedMemberRecord(ALICE, 'legacyB', {
      subject: BOB,
      role: 'friend',
      addedAt: new Date(START).toISOString(),
    });
    await world.svc('alice').repairOwnHalf(ALICE);
    expect(world.adapter.memberRecordKeys(ALICE)).toEqual(['legacyA']);
  });

  it('hides immediately when the member-record half fails and records no verified state', async () => {
    const world = makeWorld();
    seedOwnHalf(world, 'bob', 'alice');
    world.adapter.ensureStore(ALICE).failMemberRecordWrite = true;
    await expect(world.svc('alice').addMemberInOwnSpace(ALICE, BOB)).rejects.toThrow(
      /member record write failed/,
    );
    // Membership was written first, but without the roster record the edge is hidden.
    expect(world.adapter.memberDids(ALICE)).toEqual([BOB]);
    expect(world.adapter.memberRecordKeys(ALICE)).toEqual([]);
    const evaluation = await world.svc('alice').verifyMutual(ALICE, BOB);
    expect(evaluation).toMatchObject({ mutual: false, hidden: true, reason: 'own-roster-missing' });
    expect(await world.friendState.get(ALICE, BOB)).toBeNull();

    // The repair pass completes the interrupted add, then the edge verifies.
    world.adapter.ensureStore(ALICE).failMemberRecordWrite = false;
    await world.svc('alice').repairOwnHalf(ALICE);
    expect(world.adapter.memberRecordKeys(ALICE)).toEqual([BOB]);
    const repaired = await world.svc('alice').verifyMutual(ALICE, BOB);
    expect(repaired).toMatchObject({ mutual: true, reason: 'verified' });
  });
});

// ---------------------------------------------------------------------------
// Verification contract
// ---------------------------------------------------------------------------

describe('mutual verification (D34 shared contract)', () => {
  interface FixtureCase {
    name: string;
    input: {
      viewerDid: string;
      otherDid: string;
      own: { roster: MemberRecordView[] | null; members: string[] | null };
      other: { readable: boolean; roster: MemberRecordView[] | null };
    };
    expected: MutualEvaluation;
  }

  it('matches every shared conformance fixture through FriendsService.verifyMutual', async () => {
    const cases = (mutualFixtures as { mutual: FixtureCase[] }).mutual;
    expect(cases.length).toBeGreaterThan(0);
    for (const testCase of cases) {
      const input = testCase.input;
      const world = makeWorld({
        names: ['viewer', 'other'],
        seedIdentity: false,
      });
      // Override DIDs to match the fixture.
      const viewerDid = input.viewerDid;
      const otherDid = input.otherDid;
      const viewerStore = new TestSpaceStore(viewerDid, world.events);
      const otherStore = new TestSpaceStore(otherDid, world.events);
      const adapter = new FakeFriendsSpace({ events: world.events });
      adapter.stores.set(viewerDid, viewerStore);
      adapter.stores.set(otherDid, otherStore);

      if (input.own.members === null) {
        adapter.memberListErrors.add(viewerDid);
      } else {
        adapter.setMembers(
          viewerDid,
          input.own.members.map((did) => ({ did, read: true, write: true })),
        );
      }
      if (input.own.roster === null) {
        viewerStore.failListMember = true;
      } else {
        input.own.roster.forEach((record, index) => {
          adapter.seedMemberRecord(viewerDid, `own-${index}`, { ...record });
        });
      }
      if (input.other.readable) {
        adapter.addMembership(otherDid, viewerDid);
      }
      if (input.other.roster === null) {
        otherStore.failListMember = true;
      } else {
        input.other.roster.forEach((record, index) => {
          adapter.seedMemberRecord(otherDid, `other-${index}`, { ...record });
        });
      }

      const service = new FriendsService({
        space: adapter,
        invites: new FakeInviteClient(world.rendezvous, viewerDid),
        friendState: new FriendLocalStateStore(),
        identity: world.identity,
        now: () => START,
      });
      const actual = await service.verifyMutual(viewerDid, otherDid);
      expect(actual, testCase.name).toEqual(testCase.expected);
      // Pure evaluator agrees with the shared fixture as well.
      expect(evaluateMutual(input)).toEqual(testCase.expected);
    }
  });

  it('denies a one-sided membership edge even when both rosters list the other', async () => {
    const world = makeWorld();
    // Alice's own half is complete; Bob's space is readable but his roster lacks Alice.
    seedOwnHalf(world, 'alice', 'bob');
    world.adapter.addMembership(BOB, ALICE);
    const denied = await world.svc('alice').verifyMutual(ALICE, BOB);
    expect(denied).toMatchObject({
      mutual: false,
      hidden: true,
      ownHalf: true,
      otherHalf: false,
      reason: 'other-roster-lacks-viewer',
    });
    // Bob lists Alice on his roster, but his own membership list lacks her.
    world.adapter.seedMemberRecord(BOB, ALICE, {
      subject: ALICE,
      role: 'friend',
      addedAt: new Date(START).toISOString(),
    });
    world.adapter.setMembers(BOB, []);
    const bobView = await world.svc('bob').verifyMutual(BOB, ALICE);
    expect(bobView).toMatchObject({
      mutual: false,
      hidden: true,
      ownHalf: false,
      reason: 'own-membership-missing',
    });
  });

  it('caches mutual results for 30 s and non-mutual results for 5 s per viewer/other', async () => {
    const world = makeWorld();
    makeMutualRaw(world, 'alice', 'bob');
    const adapter = world.adapter;
    const before = adapter.openOtherCalls.length;

    expect((await world.svc('alice').verifyMutual(ALICE, BOB)).mutual).toBe(true);
    expect(adapter.openOtherCalls.length).toBe(before + 1);
    expect((await world.svc('alice').verifyMutual(ALICE, BOB)).mutual).toBe(true);
    expect(adapter.openOtherCalls.length).toBe(before + 1);

    world.clock.now += 29_999;
    expect((await world.svc('alice').verifyMutual(ALICE, BOB)).mutual).toBe(true);
    expect(adapter.openOtherCalls.length).toBe(before + 1);
    world.clock.now += 2;
    expect((await world.svc('alice').verifyMutual(ALICE, BOB)).mutual).toBe(true);
    expect(adapter.openOtherCalls.length).toBe(before + 2);

    // Non-mutual: only Alice's half exists, Bob's space is not readable by Alice.
    const nonMutualWorld = makeWorld();
    seedOwnHalf(nonMutualWorld, 'alice', 'bob');
    const nonMutualBefore = nonMutualWorld.adapter.openOtherCalls.length;
    expect((await nonMutualWorld.svc('alice').verifyMutual(ALICE, BOB)).mutual).toBe(false);
    expect(nonMutualWorld.adapter.openOtherCalls.length).toBe(nonMutualBefore + 1);
    nonMutualWorld.clock.now += 4_999;
    await nonMutualWorld.svc('alice').verifyMutual(ALICE, BOB);
    expect(nonMutualWorld.adapter.openOtherCalls.length).toBe(nonMutualBefore + 1);
    nonMutualWorld.clock.now += 2;
    await nonMutualWorld.svc('alice').verifyMutual(ALICE, BOB);
    expect(nonMutualWorld.adapter.openOtherCalls.length).toBe(nonMutualBefore + 2);
  });

  it('invalidates cached results on local own-half add/remove', async () => {
    const world = makeWorld();
    makeMutualRaw(world, 'alice', 'bob');
    expect((await world.svc('alice').verifyMutual(ALICE, BOB)).mutual).toBe(true);
    await world.svc('alice').removeMemberFromOwnSpace(ALICE, BOB);
    expect((await world.svc('alice').verifyMutual(ALICE, BOB)).mutual).toBe(false);
    await world.svc('alice').addMemberInOwnSpace(ALICE, BOB);
    expect((await world.svc('alice').verifyMutual(ALICE, BOB)).mutual).toBe(true);
  });

  it('records verified and definitive-denial observations from verifyMutual', async () => {
    const world = makeWorld();
    makeMutualRaw(world, 'alice', 'bob');
    await world.svc('bob').verifyMutual(BOB, ALICE);
    expect(await world.friendState.get(BOB, ALICE)).toMatchObject({
      previouslyVerifiedAt: START,
      denialSyncs: 0,
    });
    // Alice removes her own half; Bob's next sync sees a definitive denial.
    await world.svc('alice').removeMemberFromOwnSpace(ALICE, BOB);
    world.clock.now += MUTUAL_CACHE_MS + 1;
    const denied = await world.svc('bob').verifyMutual(BOB, ALICE);
    expect(denied.mutual).toBe(false);
    expect(await world.friendState.get(BOB, ALICE)).toMatchObject({
      previouslyVerifiedAt: START,
      firstDeniedAt: world.clock.now,
      denialSyncs: 1,
    });
    // A transient failure does not count as a denial.
    world.adapter.otherErrors.set(ALICE, () =>
      Object.assign(new Error('unavailable'), { status: 503, error: 'ServiceUnavailable' }),
    );
    world.clock.now += NON_MUTUAL_CACHE_MS + 1;
    await world.svc('bob').verifyMutual(BOB, ALICE);
    expect((await world.friendState.get(BOB, ALICE))?.denialSyncs).toBe(1);
  });
});

const MUTUAL_CACHE_MS = 30_000;
const NON_MUTUAL_CACHE_MS = 5_000;

// ---------------------------------------------------------------------------
// Invite/friend flows
// ---------------------------------------------------------------------------

describe('friend flows (D34/D38)', () => {
  it('invites by handle or DID, refuses self/invalid targets, and writes no space records', async () => {
    const world = makeWorld();
    const alice = ALICE;
    const bob = BOB;
    world.events.length = 0;

    const result = await world.svc('alice').inviteFriend(alice, 'bob.test');
    expect(result).toEqual({ status: 'pending', did: bob });
    expect(filterEvents(world.events, ['members:', 'space:'])).toEqual([]);
    expect([...world.rendezvous.rows.values()]).toMatchObject([
      { inviterDid: alice, inviteeDid: bob, status: 'pending' },
    ]);

    // Second invite reuses the pending row.
    const again = await world.svc('alice').inviteFriend(alice, bob);
    expect(again).toEqual({ status: 'pending', did: bob });
    expect(world.rendezvous.rows.size).toBe(1);

    const aliceState = await world.svc('alice').getFriendsState(alice);
    expect(aliceState.friends).toEqual([]);
    expect(aliceState.outgoing).toMatchObject([
      { did: bob, status: 'pending', handle: 'bob.test', displayName: 'Bob' },
    ]);
    const bobState = await world.svc('bob').getFriendsState(bob);
    expect(bobState.incoming).toMatchObject([
      { did: alice, status: 'pending', handle: 'alice.test', displayName: 'Alice' },
    ]);

    await expect(world.svc('alice').inviteFriend(alice, 'not a handle')).rejects.toThrow(
      'enter a valid handle or DID',
    );
    await expect(world.svc('alice').inviteFriend(alice, 'nobody.test')).rejects.toThrow(
      'could not resolve that handle',
    );
    await expect(world.svc('alice').inviteFriend(alice, alice)).rejects.toThrow(
      'cannot invite yourself',
    );
  });

  it('returns already_mutual without creating a new invite', async () => {
    const world = makeWorld();
    makeMutualRaw(world, 'alice', 'bob');
    await world.svc('alice').verifyMutual(ALICE, BOB);
    const rowsBefore = world.rendezvous.rows.size;
    const result = await world.svc('alice').inviteFriend(ALICE, BOB);
    expect(result).toEqual({ status: 'already_mutual', did: BOB });
    expect(world.rendezvous.rows.size).toBe(rowsBefore);
  });

  it('declines, cancels and acknowledges invites without space writes', async () => {
    const world = makeWorld();
    await world.svc('alice').inviteFriend(ALICE, BOB);
    const inviteId = [...world.rendezvous.rows.keys()][0]!;
    world.events.length = 0;
    await world.svc('bob').declineInvite(BOB, ALICE);
    expect(filterEvents(world.events, ['members:', 'space:'])).toEqual([]);
    expect(world.rendezvous.rows.get(inviteId)?.status).toBe('declined');
    expect((await world.svc('bob').getFriendsState(BOB)).incoming).toEqual([]);
    const aliceAfterDecline = await world.svc('alice').getFriendsState(ALICE);
    expect(aliceAfterDecline.outgoing).toMatchObject([{ did: BOB, status: 'declined' }]);
    expect(aliceAfterDecline.friends).toEqual([]);
    await expect(world.svc('bob').acceptInvite(BOB, ALICE)).rejects.toThrow(
      'invitation not found or already answered',
    );
    await expect(world.svc('bob').declineInvite(BOB, ALICE)).rejects.toThrow(
      'invitation not found or already answered',
    );

    // Dismissing a declined outgoing invite acknowledges/deletes the row.
    await world.svc('alice').cancelInvite(ALICE, BOB);
    expect(world.rendezvous.rows.size).toBe(0);
    expect((await world.svc('alice').getFriendsState(ALICE)).outgoing).toEqual([]);

    // Cancel a fresh pending invite deletes it immediately.
    world.clock.now += DAY + 1;
    await world.svc('alice').inviteFriend(ALICE, BOB);
    await world.svc('alice').cancelInvite(ALICE, BOB);
    expect(world.rendezvous.rows.size).toBe(0);
    await expect(world.svc('alice').cancelInvite(ALICE, BOB)).rejects.toThrow(
      'invitation not found or already answered',
    );
  });

  it('maps rendezvous errors to friend action errors', async () => {
    const world = makeWorld();
    world.rendezvous.overrides.set('create', () => {
      throw new InviteRpcError('RateLimited', 'limited', { status: 429 });
    });
    await expect(world.svc('alice').inviteFriend(ALICE, BOB)).rejects.toThrow(
      'rate limit exceeded',
    );
    world.rendezvous.overrides.set('create', () => {
      throw new InviteRpcError('InvalidRequest', 'bad', { status: 400 });
    });
    await expect(world.svc('alice').inviteFriend(ALICE, BOB)).rejects.toThrow(
      'invalid friend request',
    );
    world.rendezvous.overrides.set('create', () => {
      throw new InviteRpcError('ServiceAuthError', 'no auth', { status: 403 });
    });
    await expect(world.svc('alice').inviteFriend(ALICE, BOB)).rejects.toThrow(
      'could not update friend state',
    );
    world.rendezvous.overrides.delete('create');
    await world.svc('alice').inviteFriend(ALICE, BOB);
    world.rendezvous.overrides.set('claim', () => {
      throw new InviteRpcError('NotFound', 'gone', { status: 404 });
    });
    await expect(world.svc('bob').acceptInvite(BOB, ALICE)).rejects.toThrow(
      'invitation not found or already answered',
    );
  });

  it('accepts with claim -> own half (members then record) -> confirm, then inviter apply -> ack', async () => {
    const world = makeWorld();
    await world.svc('alice').inviteFriend(ALICE, BOB);
    const inviteId = [...world.rendezvous.rows.keys()][0]!;
    world.events.length = 0;

    await world.svc('bob').acceptInvite(BOB, ALICE, { inviteId });
    const bobEvents = world.events.slice();
    const claimIndex = bobEvents.findIndex((e) => e.startsWith(`invite:claim:${BOB}`));
    const putMembersIndex = bobEvents.findIndex(
      (e) => e === `members:put:${BOB}:${ALICE}`,
    );
    const memberRecordIndex = bobEvents.findIndex(
      (e) => e === `space:${BOB}:put:${MEMBER_COLLECTION}:${ALICE}`,
    );
    const confirmIndex = bobEvents.findIndex((e) => e.startsWith(`invite:confirm:${BOB}`));
    expect(claimIndex).toBeGreaterThanOrEqual(0);
    expect(putMembersIndex).toBeGreaterThan(claimIndex);
    expect(memberRecordIndex).toBeGreaterThan(putMembersIndex);
    expect(confirmIndex).toBeGreaterThan(memberRecordIndex);
    expect(world.rendezvous.rows.get(inviteId)?.status).toBe('accepted');
    expect(world.adapter.memberDids(BOB)).toEqual([ALICE]);
    expect(world.adapter.memberRecordKeys(BOB)).toEqual([ALICE]);
    expect(world.adapter.memberDids(ALICE)).toEqual([]);
    const pendingObs = await world.friendState.get(BOB, ALICE);
    expect(pendingObs?.pendingHalfExpiresAt).toBe(Date.parse(world.rendezvous.rows.get(inviteId)!.expiresAt));
    // One-sided until the inviter applies their own half.
    expect((await world.svc('bob').getFriendsState(BOB)).friends).toEqual([]);

    // Inviter's next signed-in sync: own half, then ack the accepted row.
    world.events.length = 0;
    const aliceState = await world.svc('alice').getFriendsState(ALICE);
    const aliceEvents = world.events.slice();
    const alicePutMembers = aliceEvents.findIndex((e) => e === `members:put:${ALICE}:${BOB}`);
    const aliceRecord = aliceEvents.findIndex(
      (e) => e === `space:${ALICE}:put:${MEMBER_COLLECTION}:${BOB}`,
    );
    const ackIndex = aliceEvents.findIndex((e) => e.startsWith(`invite:ack:${ALICE}`));
    expect(alicePutMembers).toBeGreaterThanOrEqual(0);
    expect(aliceRecord).toBeGreaterThan(alicePutMembers);
    expect(ackIndex).toBeGreaterThan(aliceRecord);
    expect(world.rendezvous.rows.size).toBe(0);
    expect(aliceState.friends).toMatchObject([
      { did: BOB, handle: 'bob.test', displayName: 'Bob' },
    ]);

    world.clock.now += 6_000;
    const bobState = await world.svc('bob').getFriendsState(BOB);
    expect(bobState.friends).toMatchObject([
      { did: ALICE, handle: 'alice.test', displayName: 'Alice' },
    ]);
    expect((await world.friendState.get(BOB, ALICE))?.previouslyVerifiedAt).toBe(world.clock.now);
    expect(world.adapter.memberRecordKeys(ALICE)).toEqual([BOB]);
    expect(world.adapter.memberRecordKeys(BOB)).toEqual([ALICE]);
  });

  it('rolls back the own half and aborts when the own-half write fails', async () => {
    const world = makeWorld();
    await world.svc('alice').inviteFriend(ALICE, BOB);
    const inviteId = [...world.rendezvous.rows.keys()][0]!;
    world.adapter.ensureStore(BOB).failMemberRecordWrite = true;
    world.events.length = 0;
    await expect(world.svc('bob').acceptInvite(BOB, ALICE, { inviteId })).rejects.toThrow(
      /member record write failed/,
    );
    expect(world.adapter.memberDids(BOB)).toEqual([]);
    expect(world.adapter.memberRecordKeys(BOB)).toEqual([]);
    expect(world.rendezvous.rows.get(inviteId)?.status).toBe('pending');
    expect(await world.friendState.get(BOB, ALICE)).toBeNull();
    const removeIndex = world.events.findIndex((e) => e === `members:remove:${BOB}:${ALICE}`);
    const abortIndex = world.events.findIndex((e) => e.startsWith(`invite:abort:${BOB}`));
    expect(removeIndex).toBeGreaterThanOrEqual(0);
    expect(abortIndex).toBeGreaterThan(removeIndex);
  });

  it('rolls back and aborts when confirm is rejected', async () => {
    const world = makeWorld();
    await world.svc('alice').inviteFriend(ALICE, BOB);
    const inviteId = [...world.rendezvous.rows.keys()][0]!;
    world.rendezvous.overrides.set('confirm', () => {
      throw new InviteRpcError('Conflict', 'confirm rejected', { status: 409 });
    });
    world.events.length = 0;
    await expect(world.svc('bob').acceptInvite(BOB, ALICE, { inviteId })).rejects.toThrow(
      'invitation not found or already answered',
    );
    expect(world.adapter.memberDids(BOB)).toEqual([]);
    expect(world.adapter.memberRecordKeys(BOB)).toEqual([]);
    expect(world.rendezvous.rows.get(inviteId)?.status).toBe('pending');
    expect(world.events.some((e) => e.startsWith(`invite:abort:${BOB}`))).toBe(true);
  });

  it('keeps the own half when the invite was accepted concurrently', async () => {
    const world = makeWorld();
    await world.svc('alice').inviteFriend(ALICE, BOB);
    const inviteId = [...world.rendezvous.rows.keys()][0]!;
    world.rendezvous.overrides.set('confirm', (_actor, input) => {
      const row = world.rendezvous.rows.get((input as InviteIdInput).id);
      if (row) {
        row.status = 'accepted';
        row.respondedAt = new Date(world.clock.now).toISOString();
        delete row.claimExpiresAt;
        delete row.responderDid;
      }
      throw new InviteRpcError('Conflict', 'already accepted elsewhere', { status: 409 });
    });
    world.events.length = 0;
    await expect(world.svc('bob').acceptInvite(BOB, ALICE, { inviteId })).rejects.toThrow(
      'invitation not found or already answered',
    );
    expect(world.rendezvous.rows.get(inviteId)?.status).toBe('accepted');
    expect(world.adapter.memberDids(BOB)).toEqual([ALICE]);
    expect(world.adapter.memberRecordKeys(BOB)).toEqual([ALICE]);
    expect(world.events.some((e) => e === `members:remove:${BOB}:${ALICE}`)).toBe(false);
    expect(world.events.some((e) => e.startsWith(`invite:abort:${BOB}`))).toBe(false);
  });

  it('applies accepted outgoing invites on reconcile and only acks after the own half succeeds', async () => {
    const world = makeWorld();
    await world.svc('alice').inviteFriend(ALICE, BOB);
    await world.svc('bob').acceptInvite(BOB, ALICE);
    const inviteId = [...world.rendezvous.rows.keys()][0]!;

    world.adapter.ensureStore(ALICE).failMemberRecordWrite = true;
    await world.svc('alice').reconcileOwnFriendChanges(ALICE);
    expect(world.rendezvous.rows.has(inviteId)).toBe(true);
    expect(world.events.some((e) => e.startsWith(`invite:ack:${ALICE}`))).toBe(false);

    world.adapter.ensureStore(ALICE).failMemberRecordWrite = false;
    world.events.length = 0;
    await world.svc('alice').reconcileOwnFriendChanges(ALICE);
    const putMembers = world.events.findIndex((e) => e === `members:put:${ALICE}:${BOB}`);
    const record = world.events.findIndex(
      (e) => e === `space:${ALICE}:put:${MEMBER_COLLECTION}:${BOB}`,
    );
    const ack = world.events.findIndex((e) => e.startsWith(`invite:ack:${ALICE}`));
    expect(putMembers).toBeGreaterThanOrEqual(0);
    expect(record).toBeGreaterThanOrEqual(0);
    expect(ack).toBeGreaterThan(Math.max(putMembers, record));
    expect(world.rendezvous.rows.has(inviteId)).toBe(false);
    world.clock.now += 6_000;
    expect((await world.svc('alice').verifyMutual(ALICE, BOB)).mutual).toBe(true);
  });

  it('rolls back an unconfirmed pending half after its lease/TTL and not during an accepted invite', async () => {
    const world = makeWorld();
    await world.svc('bob').addMemberInOwnSpace(BOB, ALICE);
    // Crash evidence: pending marker expired with the claim lease, invite still pending.
    await world.friendState.markAcceptedPending(BOB, ALICE, world.clock.now + 2 * MINUTE);
    await world.svc('alice').inviteFriend(ALICE, BOB);
    world.clock.now += 3 * MINUTE;
    await world.svc('bob').reconcileOwnFriendChanges(BOB);
    expect(world.adapter.memberDids(BOB)).toEqual([]);
    expect(world.adapter.memberRecordKeys(BOB)).toEqual([]);
    expect(await world.friendState.get(BOB, ALICE)).toBeNull();
    expect([...world.rendezvous.rows.values()][0]?.status).toBe('pending');

    // Accepted invite with an expired marker: keep the half until the row is gone.
    const world2 = makeWorld();
    await world2.svc('bob').addMemberInOwnSpace(BOB, ALICE);
    await world2.svc('alice').inviteFriend(ALICE, BOB);
    await world2.svc('bob').acceptInvite(BOB, ALICE);
    // Force the marker into the past from the accept lease.
    world2.clock.now += DAY;
    const raw = JSON.parse(
      (world2.friendState as unknown as { storage: { read(k: string): string | null } }).storage.read(
        FRIEND_STATE_STORAGE_KEY,
      ) ?? '{}',
    ) as { entries: Array<Record<string, unknown>> };
    for (const entry of raw.entries) {
      if (entry.viewerDid === BOB && entry.otherDid === ALICE) {
        entry.pendingHalfExpiresAt = world2.clock.now - 1;
      }
    }
    (world2.friendState as unknown as { storage: { write(k: string, v: string): void } }).storage.write(
      FRIEND_STATE_STORAGE_KEY,
      JSON.stringify(raw),
    );
    await world2.svc('bob').reconcileOwnFriendChanges(BOB);
    expect(world2.adapter.memberDids(BOB)).toEqual([ALICE]);
    expect(world2.rendezvous.rows.size).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Grace cleanup and display identities
// ---------------------------------------------------------------------------

describe('grace cleanup and friends state (D34)', () => {
  it('unfriend removes the own half immediately; counterpart hides at once and cleans only after grace', async () => {
    const world = makeWorld();
    await makeMutual(world, 'alice', 'bob');
    expect((await world.svc('alice').getFriendsState(ALICE)).friends.map((f) => f.did)).toEqual([BOB]);
    expect((await world.svc('bob').getFriendsState(BOB)).friends.map((f) => f.did)).toEqual([ALICE]);

    await expect(world.svc('alice').unfriend(ALICE, ALICE)).rejects.toThrow('not a mutual');
    await expect(world.svc('alice').unfriend(ALICE, CAROL)).rejects.toThrow('not a mutual');
    const bobVerifiedAt = world.clock.now;
    await world.svc('alice').unfriend(ALICE, BOB);
    expect(world.adapter.memberDids(ALICE)).toEqual([]);
    expect(world.adapter.memberRecordKeys(ALICE)).toEqual([]);
    expect(await world.friendState.get(ALICE, BOB)).toBeNull();
    expect((await world.svc('alice').getFriendsState(ALICE)).friends).toEqual([]);

    // Let Bob's 30 s mutual cache expire on his next signed-in sync.
    world.clock.now += MUTUAL_CACHE_MS + 1;
    // Bob sees the definitive denial immediately (hidden) but keeps his half.
    const firstDenialAt = world.clock.now;
    const bobFirst = await world.svc('bob').getFriendsState(BOB);
    expect(bobFirst.friends).toEqual([]);
    expect(world.adapter.memberDids(BOB)).toEqual([ALICE]);
    expect(world.adapter.memberRecordKeys(BOB)).toEqual([ALICE]);
    const afterFirst = await world.friendState.get(BOB, ALICE);
    expect(afterFirst).toMatchObject({
      previouslyVerifiedAt: bobVerifiedAt,
      firstDeniedAt: firstDenialAt,
      denialSyncs: 1,
    });

    // Second sync 12 h later: two syncs, still inside the 24 h grace.
    world.clock.now = firstDenialAt + 12 * HOUR;
    expect((await world.svc('bob').getFriendsState(BOB)).friends).toEqual([]);
    expect(world.adapter.memberDids(BOB)).toEqual([ALICE]);
    expect((await world.friendState.get(BOB, ALICE))?.denialSyncs).toBe(2);

    // Third sync after 24 h: own half is cleaned up.
    world.clock.now = firstDenialAt + 24 * HOUR + 1;
    expect((await world.svc('bob').getFriendsState(BOB)).friends).toEqual([]);
    expect(world.adapter.memberDids(BOB)).toEqual([]);
    expect(world.adapter.memberRecordKeys(BOB)).toEqual([]);
    expect(await world.friendState.get(BOB, ALICE)).toBeNull();
  });

  it('never runs grace cleanup for an edge that was not previously verified or on transient failures', async () => {
    const world = makeWorld();
    // One-sided (never verified): Bob's own half exists, Alice denies forever.
    seedOwnHalf(world, 'bob', 'alice');
    const obs = await world.svc('bob').verifyMutual(BOB, ALICE);
    expect(obs.mutual).toBe(false);
    expect(await world.friendState.get(BOB, ALICE)).toMatchObject({
      previouslyVerifiedAt: null,
      denialSyncs: 1,
    });
    await world.svc('bob').getFriendsState(BOB);
    expect(world.adapter.memberDids(BOB)).toEqual([ALICE]);

    // Previously verified, but a transient error must not delete the own half.
    const transient = makeWorld();
    await makeMutual(transient, 'alice', 'bob');
    transient.adapter.otherErrors.set(ALICE, () =>
      Object.assign(new Error('unavailable'), { status: 503, error: 'ServiceUnavailable' }),
    );
    transient.clock.now += DAY + 1;
    expect((await transient.svc('bob').getFriendsState(BOB)).friends).toEqual([]);
    expect(transient.adapter.memberDids(BOB)).toEqual([ALICE]);
    const transientObs = await transient.friendState.get(BOB, ALICE);
    expect(transientObs?.firstDeniedAt).toBeNull();
    expect(transientObs?.denialSyncs).toBe(0);
    // Once the counterpart is readable again, the edge verifies and resets.
    transient.adapter.otherErrors.delete(ALICE);
    transient.clock.now += NON_MUTUAL_CACHE_MS + 1;
    expect((await transient.svc('bob').getFriendsState(BOB)).friends.map((f) => f.did)).toEqual([
      ALICE,
    ]);
  });

  it('does not clean the own half while an app-pending accept marker is live', async () => {
    const storage = new MemoryFriendStateStorage();
    const friendState = new FriendLocalStateStore({ storage });
    const clock = { now: START };
    const events: string[] = [];
    const adapter = new FakeFriendsSpace({ events });
    adapter.addMembership(BOB, ALICE);
    adapter.seedMemberRecord(BOB, ALICE, {
      subject: ALICE,
      role: 'friend',
      addedAt: new Date(START - HOUR).toISOString(),
    });
    const identity = new FakeIdentity();
    const service = new FriendsService({
      space: adapter,
      invites: new FakeInviteClient(new FakeRendezvousServer(events, () => clock.now), BOB),
      friendState,
      identity,
      now: () => clock.now,
    });
    // Previously verified + denial state, but with a live pending marker.
    storage.write(
      FRIEND_STATE_STORAGE_KEY,
      JSON.stringify({
        v: 1,
        entries: [
          {
            viewerDid: BOB,
            otherDid: ALICE,
            previouslyVerifiedAt: START - HOUR,
            firstDeniedAt: START - 48 * HOUR,
            denialSyncs: 5,
            pendingHalfExpiresAt: START + HOUR,
          },
        ],
      }),
    );
    await service.reconcileOwnFriendChanges(BOB);
    expect(adapter.memberDids(BOB)).toEqual([ALICE]);
    expect((await friendState.get(BOB, ALICE))?.denialSyncs).toBeGreaterThanOrEqual(5);
  });

  it('merges public identity with the space profile copy for friends and shows invites', async () => {
    const world = makeWorld();
    // Alice has a public profile with an avatar; Bob only has a space profile copy text.
    world.identity.setProfile(ALICE, 'alice.test', 'Alice Public', {
      cid: 'bafyavatar',
      mimeType: 'image/jpeg',
      size: 321,
    });
    await makeMutual(world, 'alice', 'bob');
    // Bob's public profile is absent: fall back to the space profile copy in Bob's space.
    world.identity.profiles.delete(BOB);
    await putProfile(
      world.adapter.ensureStore(BOB),
      {
        updatedAt: new Date(START).toISOString() as never,
        payload: JSON.stringify({ v: 1, displayName: 'Bob Space' }),
      },
    );
    const aliceState = await world.svc('alice').getFriendsState(ALICE) as FriendsState;
    expect(aliceState.friends).toEqual([
      {
        did: BOB,
        displayName: 'Bob Space',
        handle: 'bob.test',
      },
    ]);
    const bobState = await world.svc('bob').getFriendsState(BOB);
    const aliceFriend = bobState.friends.find((friend: FriendInfo) => friend.did === ALICE);
    expect(aliceFriend).toMatchObject({
      did: ALICE,
      displayName: 'Alice Public',
      handle: 'alice.test',
      avatar: { cid: 'bafyavatar', mimeType: 'image/jpeg', size: 321 },
    });
  });
});
