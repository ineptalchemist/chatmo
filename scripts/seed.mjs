// Seeds the local PDS+PLC fixture with a populated community space:
//   members alice (authority), bob, carol, dave; 20 posts (some replies),
//   4 stories (3 active, 1 expired), profiles for all four, roster records,
//   and dave as the member who has never posted.
// Deterministic: fixed content, fixed timestamps and fixed TID rkeys. Every
// dev start gets a fresh in-memory PDS, so the fixture is reseeded each time.
//
// Usage:
//   node scripts/seed.mjs '<fixture JSON>'     (the line local-pds.mjs prints)
//   YAPCHAT_FIXTURE='<fixture JSON>' node scripts/seed.mjs
import { createHash } from 'node:crypto';
import { buildAgent, Client } from '@atproto/lex';
import { SpaceClient, SpaceManager, MemberspacePolicyManager, memberspace } from '@atproto/lex-space';
import { createDidResolver } from '@atproto-labs/did-resolver';
import { communitySpace, member, post, profile, story } from '../src/server/lexicons.ts';
import {
  encodePostPayload,
  encodeProfilePayload,
  encodeStoryPayload,
} from '../src/server/payload.ts';

const rawFixture = process.argv[2] ?? process.env.YAPCHAT_FIXTURE;
if (!rawFixture) {
  console.error('[seed] missing fixture JSON: pass it as an argument or YAPCHAT_FIXTURE');
  process.exit(1);
}
const fixture = JSON.parse(rawFixture);
if (!fixture.pds || !fixture.plc || !Array.isArray(fixture.members)) {
  console.error('[seed] fixture JSON must have pds, plc and members');
  process.exit(1);
}

// Tiny solid-colour PNGs generated deterministically (no third-party photos).
const FIXTURE_PNGS = {
  coral: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mN4kR+DFTEMLQkAoT5swZgI26EAAAAASUVORK5CYII=',
  teal: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mPQa2vHihiGlgQAr0pOwdIqOmsAAAAASUVORK5CYII=',
  sky: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mPwazmCFTEMLQkAi5FlgYTUG8YAAAAASUVORK5CYII=',
  plum: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mPoipmCFTEMLQkA6mRegdbhZS0AAAAASUVORK5CYII=',
};

// Fixed timestamps. Active stories expire far in the future so the fixture
// stays populated no matter when a dev environment is started.
const PROFILE_TIME = '2026-12-14T12:00:00.000Z';
const ROSTER_TIME = '2026-12-14T12:00:00.000Z';
const STORY_ACTIVE_EXPIRES = '2030-01-01T00:00:00.000Z';
const STORY_EXPIRED_AT = '2026-12-16T09:00:00.000Z';
const STORY_EXPIRED_EXPIRES = '2026-12-16T21:00:00.000Z';

const MEMBER_ROLES = { alice: 'admin', bob: 'member', carol: 'member', dave: 'member' };
const PROFILES = {
  alice: { displayName: 'Alice', bio: 'Community garden volunteer.' },
  bob: { displayName: 'Bob', bio: 'Soup on Saturdays.' },
  carol: { displayName: 'Carol', bio: 'Repair club organiser.' },
  dave: { displayName: 'Dave' },
};

// 20 posts across alice, bob and carol; dave never posts. `replyTo` names an
// earlier post id (reply to a reply keeps that post's root).
const POSTS = [
  { id: 'p01', author: 'alice', createdAt: '2026-12-15T09:00:00.000Z', text: 'Welcome to the neighbourhood space. Say hello in the feed!' },
  { id: 'p02', author: 'bob', createdAt: '2026-12-15T09:42:00.000Z', text: 'Hello! Bringing soup to the Saturday market table.' },
  { id: 'p03', author: 'carol', createdAt: '2026-12-15T11:05:00.000Z', text: 'Hi.' },
  { id: 'p04', author: 'alice', createdAt: '2026-12-15T13:20:00.000Z', text: 'The bike lane on Maple is clear again after the storm.' },
  { id: 'p05', author: 'bob', createdAt: '2026-12-15T14:10:00.000Z', text: 'Thanks for setting this up, Alice. Good to be here.', replyTo: 'p01' },
  { id: 'p06', author: 'carol', createdAt: '2026-12-15T16:30:00.000Z', text: 'Anyone have a ladder I could borrow for an hour on Sunday? I need to clear the gutter before the next rain and mine is in storage across town.' },
  { id: 'p07', author: 'bob', createdAt: '2026-12-15T18:00:00.000Z', text: 'Fresh loaves at the corner bakery this morning - the rye went fast.' },
  { id: 'p08', author: 'alice', createdAt: '2026-12-15T20:15:00.000Z', text: 'Reminder: the community garden workday is this Saturday at 10. Bring gloves if you have them; we have a few spares.' },
  { id: 'p09', author: 'carol', createdAt: '2026-12-16T08:10:00.000Z', text: 'The fog over the garden was beautiful at sunrise.' },
  { id: 'p10', author: 'alice', createdAt: '2026-12-16T09:05:00.000Z', text: 'Does anyone know a good place to recycle old paint cans?' },
  { id: 'p11', author: 'bob', createdAt: '2026-12-16T10:40:00.000Z', text: 'The council accepts them at the depot on Third Street, first Saturday of the month.' },
  { id: 'p12', author: 'carol', createdAt: '2026-12-16T11:25:00.000Z', text: 'Good to meet you too, Bob. Are you doing the market again this week?', replyTo: 'p05' },
  { id: 'p13', author: 'alice', createdAt: '2026-12-16T14:00:00.000Z', text: 'Lost: a blue umbrella near the library entrance. If you picked it up, let me know.' },
  { id: 'p14', author: 'bob', createdAt: '2026-12-16T15:30:00.000Z', text: 'I saw it at the front desk! I handed it to the librarian.' },
  { id: 'p15', author: 'carol', createdAt: '2026-12-16T17:45:00.000Z', text: 'We planted garlic, spinach, and winter lettuce today. The beds by the south fence are looking much better than last season, especially after we turned the compost in.' },
  { id: 'p16', author: 'alice', createdAt: '2026-12-16T19:00:00.000Z', text: 'Thanks to everyone who helped clear the path.' },
  { id: 'p17', author: 'bob', createdAt: '2026-12-17T08:30:00.000Z', text: 'Coffee cart is at the market again this weekend. They have a card reader now.' },
  { id: 'p18', author: 'carol', createdAt: '2026-12-17T10:15:00.000Z', text: 'Does the library have a meeting room free on Thursday evening? I would like to start a small repair club for neighbours who want to learn basic sewing, soldering, and bike maintenance, and we need a warm indoor space with enough outlets.' },
  { id: 'p19', author: 'alice', createdAt: '2026-12-17T12:10:00.000Z', text: "Yes, room B is free after 6. I'll add it to the community calendar." },
  { id: 'p20', author: 'bob', createdAt: '2026-12-17T18:40:00.000Z', text: 'Count me in for the repair club. I can bring a soldering iron and some spare cables.' },
];

// 3 active stories (one without a caption, payload `{"v":1}`) and 1 expired.
const STORIES = [
  { author: 'bob', createdAt: '2026-12-17T07:00:00.000Z', expiresAt: STORY_ACTIVE_EXPIRES, caption: 'Morning fog over the community garden', image: 'coral' },
  { author: 'carol', createdAt: '2026-12-17T08:15:00.000Z', expiresAt: STORY_ACTIVE_EXPIRES, caption: 'Fresh loaves at the corner bakery', image: 'teal' },
  { author: 'alice', createdAt: '2026-12-17T09:30:00.000Z', expiresAt: STORY_ACTIVE_EXPIRES, image: 'sky' },
  { author: 'bob', createdAt: STORY_EXPIRED_AT, expiresAt: STORY_EXPIRED_EXPIRES, caption: "Yesterday's market stall", image: 'plum' },
];

// Deterministic TID rkeys: timestamp in microseconds (11 base32-sortable chars)
// plus a 2-char clock id. Matches @atproto/syntax's TID format.
const S32 = '234567abcdefghijklmnopqrstuvwxyz';
function s32encode(value) {
  if (!value) return '2';
  let out = '';
  let n = value;
  while (n > 0) {
    out = S32[n % 32] + out;
    n = Math.floor(n / 32);
  }
  return out;
}
function tidFor(iso, seq = 0) {
  const micros = Date.parse(iso) * 1000 + seq;
  return `${s32encode(micros).padStart(11, '2')}${s32encode(0).padStart(2, '2')}`;
}

function fail(message, error) {
  console.error(`[seed] ${message}`, error ?? '');
  process.exit(1);
}

const didResolver = createDidResolver({ plcDirectoryUrl: fixture.plc, allowHttp: true });

async function createSession(memberInfo, name) {
  const res = await fetch(`${fixture.pds}/xrpc/com.atproto.server.createSession`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      identifier: memberInfo.handle,
      password: memberInfo.password,
    }),
  });
  if (!res.ok) throw new Error(`createSession ${memberInfo.handle}: ${res.status} ${await res.text()}`);
  const session = await res.json();
  const agent = buildAgent({
    did: session.did,
    service: fixture.pds,
    headers: { authorization: `Bearer ${session.accessJwt}` },
  });
  return { ...memberInfo, name, did: session.did, agent, session };
}

const members = {};
for (const info of fixture.members) {
  const name = info.handle.replace(/\.test$/, '');
  members[name] = await createSession(info, name);
}
for (const name of Object.keys(MEMBER_ROLES)) {
  if (!members[name]) fail(`fixture is missing member ${name}`);
}

try {
  // 1. Alice creates the community space and admits all four members.
  const alice = members.alice;
  const aliceSpace = await SpaceClient.createSpace(
    alice.agent,
    communitySpace,
    { policy: memberspace.policy.$build({}) },
    { didResolver },
  );
  const spaceUri = aliceSpace.uri;
  const manager = await SpaceManager.open(alice.agent, spaceUri, {
    policies: [MemberspacePolicyManager],
  });
  await manager.putMembers(
    Object.values(members).map((m) => ({ did: m.did, read: true, write: true })),
  );

  // One SpaceClient per member, all opened on the community space.
  const spaces = { alice: aliceSpace };
  for (const name of ['bob', 'carol', 'dave']) {
    spaces[name] = SpaceClient.openSpace(communitySpace, spaceUri, {
      agent: members[name].agent,
      didResolver,
    });
  }

  // 2. Profiles (D14 profile/self) for every member, so all four have a space
  //    repo even though dave never posts.
  for (const name of Object.keys(MEMBER_ROLES)) {
    const payload = encodeProfilePayload(PROFILES[name]);
    await spaces[name].create(
      profile.build({ updatedAt: PROFILE_TIME, payload }),
      { rkey: 'self' },
    );
  }

  // 3. The roster: alice writes com.yapchat.member records for each member.
  for (const name of Object.keys(MEMBER_ROLES)) {
    await spaces.alice.create(
      member.build({
        subject: members[name].did,
        role: MEMBER_ROLES[name],
        addedAt: ROSTER_TIME,
      }),
      { rkey: name },
    );
  }

  // 4. Posts, including replies (p05 -> p01, p12 -> p05 whose root is p01).
  const written = {};
  for (const item of POSTS) {
    const payload = encodePostPayload({ text: item.text });
    const record = { createdAt: item.createdAt, payload };
    if (item.replyTo) {
      const parent = written[item.replyTo];
      if (!parent) throw new Error(`post ${item.id} replies to unknown ${item.replyTo}`);
      const rootItem = POSTS.find((p) => p.id === item.replyTo);
      const root = rootItem.replyTo ? written[rootItem.replyTo] : parent;
      record.reply = {
        root: { uri: root.uri, cid: root.cid },
        parent: { uri: parent.uri, cid: parent.cid },
      };
    }
    const result = await spaces[item.author].create(post.build(record), {
      rkey: tidFor(item.createdAt),
    });
    written[item.id] = { uri: result.uri, cid: result.cid };
  }

  // 5. Stories: upload each generated PNG to the author's PDS, then write the
  //    story record with the D14 envelope and payload.
  for (const item of STORIES) {
    const memberInfo = members[item.author];
    const client = new Client(memberInfo.agent);
    const image = Buffer.from(FIXTURE_PNGS[item.image], 'base64');
    const upload = await client.uploadBlob(new Uint8Array(image), { encoding: 'image/png' });
    const record = {
      image: upload.body.blob,
      createdAt: item.createdAt,
      expiresAt: item.expiresAt,
      payload: encodeStoryPayload(item.caption ? { text: item.caption } : {}),
    };
    await spaces[item.author].create(story.build(record), {
      rkey: tidFor(item.createdAt),
    });
  }

  // 6. Read the seeded records back through the space API, verify counts, and
  //    hash the normalized records (DIDs/CIDs replaced) to report determinism.
  const reader = SpaceClient.openSpace(communitySpace, spaceUri, {
    agent: alice.agent,
    didResolver,
  });
  await reader.authorize();
  const writerDids = [];
  for await (const w of reader.writers()) {
    if (w.$type === 'com.atproto.space.defs#repoWrite') writerDids.push(w.repo);
  }
  const didToName = Object.fromEntries(Object.values(members).map((m) => [m.did, m.name]));
  function normalize(value) {
    if (typeof value === 'string') {
      let out = value;
      for (const [did, name] of Object.entries(didToName)) out = out.replaceAll(did, `member:${name}`);
      return out;
    }
    if (Array.isArray(value)) return value.map((entry) => normalize(entry));
    if (value && typeof value === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        if (k === 'cid') out[k] = '<cid>';
        else out[k] = normalize(v);
      }
      return out;
    }
    return value;
  }
  const counts = { posts: 0, stories: 0, storiesActive: 0, members: 0, profiles: 0 };
  const readBack = [];
  const now = new Date().toISOString();
  for (const repo of writerDids) {
    const repoName = didToName[repo] ?? repo;
    for (const [key, collection] of [
      ['posts', post.$type],
      ['stories', story.$type],
      ['members', member.$type],
      ['profiles', profile.$type],
    ]) {
      for await (const r of reader.listAll(collection, { repo })) {
        if (!r.valid) continue;
        counts[key]++;
        if (key === 'stories' && r.value.expiresAt > now) counts.storiesActive++;
        readBack.push({ repo: repoName, collection, rkey: r.rkey, value: normalize(r.value) });
      }
    }
  }
  const expected = { posts: POSTS.length, stories: STORIES.length, storiesActive: 3, members: 4, profiles: 4 };
  for (const key of Object.keys(expected)) {
    if (counts[key] !== expected[key]) {
      throw new Error(`read-back ${key}: expected ${expected[key]}, got ${counts[key]}`);
    }
  }
  if (writerDids.length !== 4) {
    throw new Error(`read-back writers: expected 4, got ${writerDids.length}`);
  }
  const davePosts = readBack.filter((r) => r.repo === 'dave' && r.collection === post.$type);
  if (davePosts.length !== 0) {
    throw new Error(`read-back dave should never have posted, got ${davePosts.length} posts`);
  }
  readBack.sort((a, b) =>
    `${a.repo}\0${a.collection}\0${a.rkey}`.localeCompare(`${b.repo}\0${b.collection}\0${b.rkey}`));
  const contentDigest = createHash('sha256').update(JSON.stringify(readBack)).digest('hex');

  console.log('[seed] community space:', spaceUri);
  console.log('[seed] counts:', JSON.stringify(counts), 'writers:', writerDids.length);
  console.log('[seed] summary:', JSON.stringify({
    space: spaceUri,
    counts,
    writers: writerDids.length,
    contentDigest,
  }));
} catch (error) {
  fail('seeding failed', error);
}
