// Protocol tests against an in-process dev-env TestNetworkNoAppView
// (TestPlc + TestPds, no Postgres/Redis). They exercise the real D14 shapes
// and payload helpers in src/server/, with Bearer access JWTs from
// createAccount (which bypass OAuth scope assertions).
import { rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestNetworkNoAppView } from '@atproto/dev-env';
import {
  buildAgent,
  Client,
  l,
  type DatetimeString,
  type DidString,
  type SpaceRefString,
} from '@atproto/lex';
import {
  MemberspacePolicyManager,
  SpaceClient,
  SpaceManager,
  memberspace,
} from '@atproto/lex-space';
import { createDidResolver, type AtprotoDidResolver } from '@atproto-labs/did-resolver';
import { communitySpace, post, profile, story } from '../../src/server/lexicons';
import {
  decodePostPayload,
  decodeProfilePayload,
  decodeStoryPayload,
  encodePostPayload,
  encodeProfilePayload,
  encodeStoryPayload,
} from '../../src/server/payload';

const PASSWORD = 'hunter2hunter2';

type Datetime = ReturnType<typeof l.currentDatetimeString>;
type SpaceAgent = Parameters<typeof SpaceClient.openSpace>[2]['agent'];

function isoDatetime(date: Date = new Date()): DatetimeString {
  return date.toISOString() as Datetime;
}

interface TestAccount {
  did: DidString;
  handle: string;
  agent: SpaceAgent;
  lexClient: Client;
}

let network: TestNetworkNoAppView;
let didResolver: AtprotoDidResolver;
let pdsTempDirs: string[] = [];
let handleSeq = 0;

beforeAll(async () => {
  network = await TestNetworkNoAppView.create();
  // TestPds makes random temp dirs for its sqlite data and blobstore disk but
  // does not remove them on close. Remember them so the suite cleans up.
  const { cfg } = network.pds.ctx;
  const dirs = new Set<string>([dirname(cfg.db.accountDbLoc)]);
  if (cfg.blobstore.provider === 'disk') dirs.add(cfg.blobstore.location);
  pdsTempDirs = [...dirs];
  didResolver = createDidResolver({ plcDirectoryUrl: network.plc.url, allowHttp: true });
});

afterAll(async () => {
  try {
    await network?.close();
  } finally {
    for (const dir of pdsTempDirs) rmSync(dir, { recursive: true, force: true });
  }
});

async function createAccount(label: string): Promise<TestAccount> {
  handleSeq += 1;
  const handle = `${label}${handleSeq}.test`;
  const res = await fetch(`${network.pds.url}/xrpc/com.atproto.server.createAccount`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: `${label}${handleSeq}@yapchat.test`,
      handle,
      password: PASSWORD,
    }),
  });
  if (!res.ok) {
    throw new Error(`createAccount ${handle}: ${res.status} ${await res.text()}`);
  }
  const session = (await res.json()) as { did: string; handle: string; accessJwt: string };
  const did = session.did as DidString;
  const agent = buildAgent({
    did,
    service: network.pds.url,
    headers: { authorization: `Bearer ${session.accessJwt}` },
  });
  return { did, handle: session.handle, agent, lexClient: new Client(agent) };
}

async function createCommunitySpace(
  account: TestAccount,
): Promise<SpaceClient<typeof communitySpace>> {
  return SpaceClient.createSpace(
    account.agent,
    communitySpace,
    { policy: memberspace.policy.$build({}) },
    { didResolver },
  );
}

async function putMembers(
  authority: TestAccount,
  spaceUri: SpaceRefString,
  members: TestAccount[],
): Promise<void> {
  const manager = await SpaceManager.open(authority.agent, spaceUri, {
    policies: [MemberspacePolicyManager],
  });
  await manager.putMembers(members.map((member) => ({ did: member.did, read: true, write: true })));
}

function openSpace(
  account: TestAccount,
  spaceUri: SpaceRefString,
): SpaceClient<typeof communitySpace> {
  return SpaceClient.openSpace(communitySpace, spaceUri, {
    agent: account.agent,
    didResolver,
  });
}

function rkeyFromUri(uri: string): string {
  const rkey = uri.split('/').pop();
  if (!rkey) throw new Error(`no rkey in URI ${uri}`);
  return rkey;
}

describe('community space protocol', () => {
  it('creates a community space, writes a post, and reads it back', async () => {
    const alice = await createAccount('alice');
    const space = await createCommunitySpace(alice);
    expect(space.uri).toContain(communitySpace.spaceType);

    const text = 'hello from the protocol suite';
    const createdAt = isoDatetime();
    const created = await space.create(
      post.build({ payload: encodePostPayload({ text }), createdAt }),
    );
    // Dev-env TestPds does not run hosted Lexicon validation for space records
    // and reports validationStatus 'unknown'. Keep the assertion pinned so a
    // change in the PDS surface is noticed; update the expected value rather
    // than dropping it if dev-env starts validating.
    expect(created.validationStatus).toBe('unknown');

    const rkey = rkeyFromUri(created.uri);
    const fetched = await space.get(post.$type, { rkey });
    const record = post.$parse(fetched.value);
    expect(record.createdAt).toBe(createdAt);
    expect(decodePostPayload(record.payload)).toEqual({ v: 1, text });

    const listed = await space.list(post.$type);
    expect(listed.records).toHaveLength(1);
    const first = listed.records[0];
    expect(first?.valid).toBe(true);
    expect(first?.rkey).toBe(rkey);
    if (!first?.valid) throw new Error('expected a valid post record');
    expect(decodePostPayload(post.$parse(first.value).payload)).toEqual({ v: 1, text });
  });

  it('writes a story with a blob and reads the blob back through the space', async () => {
    const alice = await createAccount('anna');
    const space = await createCommunitySpace(alice);

    const image = new Uint8Array(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mN4kR+DFTEMLQkAoT5swZgI26EAAAAASUVORK5CYII=',
        'base64',
      ),
    );
    const upload = await alice.lexClient.uploadBlob(image, { encoding: 'image/png' });
    const now = new Date();
    const createdAt = isoDatetime(now);
    const expiresAt = isoDatetime(new Date(now.getTime() + 24 * 60 * 60 * 1000));
    const caption = 'a protocol story';

    const created = await space.create(
      story.build({
        image: upload.body.blob,
        createdAt,
        expiresAt,
        payload: encodeStoryPayload({ text: caption }),
      }),
    );

    const rkey = rkeyFromUri(created.uri);
    const fetched = await space.get(story.$type, { rkey });
    const record = story.$parse(fetched.value);
    expect(record.expiresAt).toBe(expiresAt);
    expect(record.image.mimeType).toBe('image/png');
    expect(decodeStoryPayload(record.payload)).toEqual({ v: 1, text: caption });
    if (!('ref' in record.image)) {
      throw new Error('expected a typed blob ref on the story');
    }

    const blobResponse = await space.getBlob({ cid: record.image.ref });
    expect(Array.from(blobResponse.body)).toEqual(Array.from(image));
  });

  it('admits a second member with putMembers before their writes, then reads their post back', async () => {
    const alice = await createAccount('ada');
    const bob = await createAccount('ben');
    const space = await createCommunitySpace(alice);

    const writersBefore: string[] = [];
    for await (const writer of space.writers()) {
      if (writer.$type === 'com.atproto.space.defs#repoWrite') writersBefore.push(writer.repo);
    }
    expect(writersBefore).not.toContain(bob.did);

    await putMembers(alice, space.uri, [alice, bob]);

    const bobSpace = openSpace(bob, space.uri);
    const text = 'hello from the second member';
    const created = await bobSpace.create(
      post.build({
        payload: encodePostPayload({ text }),
        createdAt: isoDatetime(),
      }),
    );
    const rkey = rkeyFromUri(created.uri);

    // After putMembers and Bob's first write, his repo is part of the writer
    // set Alice reads.
    const writersAfter: string[] = [];
    for await (const writer of space.writers()) {
      if (writer.$type === 'com.atproto.space.defs#repoWrite') writersAfter.push(writer.repo);
    }
    expect(writersAfter).toContain(bob.did);

    const listed = await space.list(post.$type, { repo: bob.did });
    expect(listed.records).toHaveLength(1);
    expect(listed.records[0]?.valid).toBe(true);
    expect(listed.records[0]?.rkey).toBe(rkey);
    const listedFirst = listed.records[0];
    if (!listedFirst?.valid) throw new Error('expected a valid post record');
    expect(decodePostPayload(post.$parse(listedFirst.value).payload)).toEqual({ v: 1, text });

    const fetched = await space.get(post.$type, { rkey, repo: bob.did });
    expect(decodePostPayload(post.$parse(fetched.value).payload)).toEqual({ v: 1, text });
  });

  it('keeps one member’s profile/self separate across two community spaces', async () => {
    const alice = await createAccount('ava');
    const carol = await createAccount('cara');
    const bob = await createAccount('bo');
    const spaceA = await createCommunitySpace(alice);
    const spaceB = await createCommunitySpace(carol);
    expect(spaceA.uri).not.toBe(spaceB.uri);

    await putMembers(alice, spaceA.uri, [alice, bob]);
    await putMembers(carol, spaceB.uri, [carol, bob]);

    const bobInA = openSpace(bob, spaceA.uri);
    const bobInB = openSpace(bob, spaceB.uri);

    const profileA = { displayName: 'Bob in A', bio: 'first community space' };
    const profileB = { displayName: 'Bob in B', bio: 'second community space' };
    const updatedAt = isoDatetime();

    await bobInA.put(
      profile.build({ updatedAt, payload: encodeProfilePayload(profileA) }),
      { rkey: 'self' },
    );
    await bobInB.put(
      profile.build({ updatedAt, payload: encodeProfilePayload(profileB) }),
      { rkey: 'self' },
    );

    const readA = await bobInA.get(profile.$type, { rkey: 'self' });
    const readB = await bobInB.get(profile.$type, { rkey: 'self' });
    expect(decodeProfilePayload(profile.$parse(readA.value).payload)).toEqual({
      v: 1,
      ...profileA,
    });
    expect(decodeProfilePayload(profile.$parse(readB.value).payload)).toEqual({
      v: 1,
      ...profileB,
    });

    // A reader looking at Bob's repo in each space also sees that space's record.
    const seenInA = await spaceA.get(profile.$type, { rkey: 'self', repo: bob.did });
    const seenInB = await spaceB.get(profile.$type, { rkey: 'self', repo: bob.did });
    expect(decodeProfilePayload(profile.$parse(seenInA.value).payload)).toEqual({
      v: 1,
      ...profileA,
    });
    expect(decodeProfilePayload(profile.$parse(seenInB.value).payload)).toEqual({
      v: 1,
      ...profileB,
    });

    expect((await bobInA.list(profile.$type)).records).toHaveLength(1);
    expect((await bobInB.list(profile.$type)).records).toHaveLength(1);
  });
});
