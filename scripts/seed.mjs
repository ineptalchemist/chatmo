// Seeds the local PDS+PLC fixture with the D17 personal story spaces:
//   accounts alice, bob, carol, dave; one personal space per account with a
//   profile, accepted mutual edges in the app database (alice<->bob,
//   alice<->carol, bob<->carol), mutual memberships/roster records, active
//   stories for bob and carol, and comments on those stories.
// Deterministic: fixed content, timestamps and rkeys. Every dev start gets a
// fresh in-memory PDS, so the fixture is reseeded each start.
//
// Usage:
//   node scripts/seed.mjs '<fixture JSON>'     (the line local-pds.mjs prints)
//   CHATMO_FIXTURE='<fixture JSON>' node scripts/seed.mjs
import { buildAgent, Client } from '@atproto/lex';
import {
  SpaceClient,
  SpaceManager,
  MemberspacePolicyManager,
  memberspace,
} from '@atproto/lex-space';
import { createDidResolver } from '@atproto-labs/did-resolver';
import {
  communitySpace,
  member,
  profile,
  story,
  storyComment,
} from '../src/server/lexicons.ts';
import {
  encodeProfilePayload,
  encodeStoryCommentPayload,
  encodeStoryPayload,
} from '../src/server/payload.ts';
import { getDatabase, closeDatabase } from '../src/server/db.ts';
import { initFriendsSchema } from '../src/server/friends.ts';

const rawFixture = process.argv[2] ?? process.env.CHATMO_FIXTURE;
if (!rawFixture) {
  console.error('[seed] missing fixture JSON: pass it as an argument or CHATMO_FIXTURE');
  process.exit(1);
}
const fixture = JSON.parse(rawFixture);
if (!fixture.pds || !fixture.plc || !Array.isArray(fixture.members)) {
  console.error('[seed] fixture JSON must have pds, plc and members');
  process.exit(1);
}

const FIXTURE_PNGS = {
  coral: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mN4kR+DFTEMLQkAoT5swZgI26EAAAAASUVORK5CYII=',
  teal: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mPQa2vHihiGlgQAr0pOwdIqOmsAAAAASUVORK5CYII=',
  sky: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mPwazmCFTEMLQkAi5FlgYTUG8YAAAAASUVORK5CYII=',
  plum: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mPoipmCFTEMLQkA6mRegdbhZS0AAAAASUVORK5CYII=',
};

const PROFILE_TIME = '2026-12-14T12:00:00.000Z';
const ROSTER_TIME = '2026-12-14T12:00:00.000Z';
const STORY_CREATED = '2026-12-17T07:00:00.000Z';
const STORY_EXPIRES = '2030-01-02T06:00:00.000Z';
const STORY2_CREATED = '2026-12-17T08:15:00.000Z';
const STORY2_EXPIRES = '2030-01-02T14:00:00.000Z';
const COMMENT_TIME = '2026-12-17T07:12:00.000Z';
const COMMENT2_TIME = '2026-12-17T08:30:00.000Z';

const PROFILES = {
  alice: { displayName: 'Alice', bio: 'Community garden volunteer.' },
  bob: { displayName: 'Bob', bio: 'Soup on Saturdays.' },
  carol: { displayName: 'Carol', bio: 'Repair club organiser.' },
  dave: { displayName: 'Dave' },
};

// Space profile avatars (issue #76): upload the deterministic fixture PNGs so
// e2e exercises the /avatar proxy + image path (Dave keeps the initials
// fallback on his invite/row).
const PROFILE_AVATARS = {
  alice: 'coral',
  bob: 'teal',
  carol: 'sky',
};

// Accepted mutual pairs in the fixture (dave has no mutuals and no stories).
const MUTUAL_PAIRS = [
  ['alice', 'bob'],
  ['alice', 'carol'],
  ['bob', 'carol'],
];

function fail(message, error) {
  console.error(`[seed] ${message}`, error ?? '');
  process.exit(1);
}

const didResolver = createDidResolver({ plcDirectoryUrl: fixture.plc, allowHttp: true });

async function createSession(memberInfo, name) {
  const res = await fetch(`${fixture.pds}/xrpc/com.atproto.server.createSession`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identifier: memberInfo.handle, password: memberInfo.password }),
  });
  if (!res.ok) throw new Error(`createSession ${memberInfo.handle}: ${res.status} ${await res.text()}`);
  const session = await res.json();
  const agent = buildAgent({
    did: session.did,
    service: fixture.pds,
    headers: { authorization: `Bearer ${session.accessJwt}` },
  });
  return { ...memberInfo, name, did: session.did, agent, lexClient: new Client(agent) };
}

const members = {};
for (const info of fixture.members) {
  const name = info.handle.replace(/\.test$/, '');
  members[name] = await createSession(info, name);
}
for (const name of ['alice', 'bob', 'carol', 'dave']) {
  if (!members[name]) fail(`fixture is missing member ${name}`);
}

try {
  // 1. Each account creates its own personal space (literal:self key).
  const spaces = {};
  for (const name of ['alice', 'bob', 'carol', 'dave']) {
    const created = await SpaceClient.createSpace(
      members[name].agent,
      communitySpace,
      { policy: memberspace.policy.$build({}) },
      { didResolver },
    );
    spaces[name] = created;
  }

  // 2. Each account writes its profile/self in its own personal space
  //    (with an uploaded avatar where the fixture defines one).
  const profileAvatars = {};
  for (const [name, pngName] of Object.entries(PROFILE_AVATARS)) {
    const image = Buffer.from(FIXTURE_PNGS[pngName], 'base64');
    const upload = await members[name].lexClient.uploadBlob(new Uint8Array(image), {
      encoding: 'image/png',
    });
    profileAvatars[name] = upload.body.blob;
  }
  for (const name of ['alice', 'bob', 'carol', 'dave']) {
    await spaces[name].create(
      profile.build({
        updatedAt: PROFILE_TIME,
        payload: encodeProfilePayload(PROFILES[name]),
        ...(profileAvatars[name] ? { avatar: profileAvatars[name] } : {}),
      }),
      { rkey: 'self' },
    );
  }

  // 3. Accepted mutual pairs: each side adds the other as read+write member,
  //    writes a friend roster record, and copies its profile into the other's
  //    space (so comments show display names).
  const friendsByOwner = { alice: ['bob', 'carol'], bob: ['alice', 'carol'], carol: ['alice', 'bob'], dave: [] };
  for (const owner of ['alice', 'bob', 'carol']) {
    const friendNames = friendsByOwner[owner];
    const manager = await SpaceManager.open(members[owner].agent, spaces[owner].uri, {
      policies: [MemberspacePolicyManager],
    });
    await manager.putMembers(
      friendNames.map((name) => ({ did: members[name].did, read: true, write: true })),
    );
    for (const friendName of friendNames) {
      await spaces[owner].create(
        member.build({
          subject: members[friendName].did,
          role: 'friend',
          addedAt: ROSTER_TIME,
        }),
        { rkey: `friend-${friendName}` },
      );
    }
  }
  // Profile copies inside each mutual's space (per-space profile/self).
  for (const [a, b] of MUTUAL_PAIRS) {
    for (const [writerName, ownerName] of [[a, b], [b, a]]) {
      const spaceAsWriter = SpaceClient.openSpace(communitySpace, spaces[ownerName].uri, {
        agent: members[writerName].agent,
        didResolver,
      });
      await spaceAsWriter.put(
        profile.build({
          updatedAt: PROFILE_TIME,
          payload: encodeProfilePayload(PROFILES[writerName]),
          ...(profileAvatars[writerName] ? { avatar: profileAvatars[writerName] } : {}),
        }),
        { rkey: 'self' },
      );
    }
  }

  // 4. Stories: Bob and Carol each post one active story in their own space.
  const stories = {};
  for (const item of [
    {
      author: 'bob',
      rkey: '3n4tvsdxz2222',
      image: 'coral',
      caption: 'Morning fog over the community garden',
      createdAt: STORY_CREATED,
      expiresAt: STORY_EXPIRES,
    },
    {
      author: 'carol',
      rkey: '3n4tzyhj4c222',
      image: 'teal',
      caption: 'Fresh loaves at the corner bakery',
      createdAt: STORY2_CREATED,
      expiresAt: STORY2_EXPIRES,
    },
  ]) {
    const image = Buffer.from(FIXTURE_PNGS[item.image], 'base64');
    const upload = await members[item.author].lexClient.uploadBlob(new Uint8Array(image), {
      encoding: 'image/png',
    });
    const created = await spaces[item.author].create(
      story.build({
        image: upload.body.blob,
        createdAt: item.createdAt,
        expiresAt: item.expiresAt,
        payload: encodeStoryPayload({ text: item.caption }),
      }),
      { rkey: item.rkey },
    );
    stories[item.author] = { uri: created.uri, cid: created.cid, expiresAt: item.expiresAt };
  }

  // 5. Comments: Carol and Alice comment on Bob's story; Bob comments on Carol's.
  const comments = [
    {
      commenter: 'carol',
      owner: 'bob',
      rkey: '3n4twhsmo2222',
      text: 'That fog looks magical!',
      createdAt: COMMENT_TIME,
    },
    {
      commenter: 'alice',
      owner: 'bob',
      rkey: '3n4tx72ies222',
      text: 'Wish I had seen it before work.',
      createdAt: '2026-12-17T07:25:00.000Z',
    },
    {
      commenter: 'bob',
      owner: 'carol',
      rkey: '3n4u2tbswk222',
      text: 'Those look incredible.',
      createdAt: COMMENT2_TIME,
    },
  ];
  for (const item of comments) {
    const spaceAsCommenter = SpaceClient.openSpace(communitySpace, spaces[item.owner].uri, {
      agent: members[item.commenter].agent,
      didResolver,
    });
    const target = stories[item.owner];
    await spaceAsCommenter.create(
      storyComment.build({
        story: { uri: target.uri, cid: target.cid },
        createdAt: item.createdAt,
        expiresAt: target.expiresAt,
        payload: encodeStoryCommentPayload({ text: item.text }),
      }),
      { rkey: item.rkey },
    );
  }

  // 6. App database accepted mutual edges (authoritative for listSpaces-shy
  //    personal spaces). Use upsert so a persistent dev database is idempotent.
  const db = getDatabase();
  initFriendsSchema(db);
  const now = Date.now();
  const upsertAccepted = db.prepare(
    `INSERT INTO friend_invite
       (pair_low, pair_high, inviter_did, invitee_did, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'accepted', ?, ?)
     ON CONFLICT(pair_low, pair_high) DO UPDATE SET
       inviter_did = excluded.inviter_did,
       invitee_did = excluded.invitee_did,
       status = 'accepted',
       updated_at = excluded.updated_at`,
  );
  for (const [a, b] of MUTUAL_PAIRS) {
    const da = members[a].did;
    const db_ = members[b].did;
    const low = da < db_ ? da : db_;
    const high = da < db_ ? db_ : da;
    upsertAccepted.run(low, high, da, db_, now, now);
  }
  closeDatabase();

  console.log('[seed] personal spaces:', Object.fromEntries(Object.entries(spaces).map(([k, v]) => [k, v.uri])));
  console.log('[seed] counts:', JSON.stringify({ spaces: 4, profiles: 4, mutuals: MUTUAL_PAIRS.length, stories: 2, comments: comments.length }));
  console.log('[seed] summary:', JSON.stringify({
    mutualPairs: MUTUAL_PAIRS.map(([a, b]) => `${a}-${b}`),
    storyAuthors: ['bob', 'carol'],
  }));
} catch (error) {
  fail('seeding failed', error);
}
