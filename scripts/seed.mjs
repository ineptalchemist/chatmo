// Seeds the local PDS+PLC fixture with the D17 personal story spaces:
//   accounts alice, bob, carol, dave; one personal space per account with a
//   profile, mutual PDS roster halves (alice<->bob, alice<->carol,
//   bob<->carol), a demo D39 direct-message thread (alice<->bob), active
//   stories for bob and carol, comments on those stories, and a D42 sample
//   home for alice. Friendships live only in the PDS space halves (D34).
// Deterministic: fixed content, timestamps and rkeys. Every dev start gets a
// fresh in-memory PDS, so the fixture is reseeded each start.
//
// Usage:
//   node scripts/seed.mjs '<fixture JSON>'     (the line local-pds.mjs prints)
//   CHATMO_FIXTURE='<fixture JSON>' node scripts/seed.mjs
import { buildAgent, Client } from '@atproto/lex';
import { createHash } from 'node:crypto';
import {
  SpaceClient,
  SpaceManager,
  MemberspacePolicyManager,
  memberspace,
} from '@atproto/lex-space';
import { createDidResolver } from '@atproto-labs/did-resolver';
import {
  communitySpace,
  directSpace,
  home,
  member,
  message,
  profile,
  story,
  storyComment,
} from '../src/server/lexicons.ts';
import {
  encodeHomePayload,
  encodeMessagePayload,
  encodeProfilePayload,
  encodeStoryCommentPayload,
  encodeStoryPayload,
} from '../src/server/payload.ts';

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
const HOME_TIME = '2026-12-14T12:00:00.000Z';
const ROSTER_TIME = '2026-12-14T12:00:00.000Z';
const STORY_CREATED = '2026-12-17T07:00:00.000Z';
const STORY_EXPIRES = '2030-01-02T06:00:00.000Z';
const STORY2_CREATED = '2026-12-17T08:15:00.000Z';
const STORY2_EXPIRES = '2030-01-02T14:00:00.000Z';
const COMMENT_TIME = '2026-12-17T07:12:00.000Z';
const COMMENT2_TIME = '2026-12-17T08:30:00.000Z';

const DIRECT_MESSAGES = [
  {
    author: 'alice',
    rkey: '3n5dm2a3b4c5d',
    text: 'Are you going to the Saturday market?',
    createdAt: '2026-12-18T09:00:00.000Z',
  },
  {
    author: 'bob',
    rkey: '3n5dm3b4c5d6e',
    text: 'Yes - bringing a pot of soup as usual.',
    createdAt: '2026-12-18T09:04:00.000Z',
  },
  {
    author: 'alice',
    rkey: '3n5dm4c5d6e7f',
    text: 'Save me a loaf from the corner stall?',
    createdAt: '2026-12-18T09:09:00.000Z',
  },
  {
    author: 'bob',
    rkey: '3n5dm5d6e7f2g',
    text: 'Already on the list. I will drop it by around ten.',
    createdAt: '2026-12-18T09:15:00.000Z',
  },
  {
    author: 'alice',
    rkey: '3n5dm6e7f2g3h',
    text: 'Perfect, thank you!',
    createdAt: '2026-12-18T09:18:00.000Z',
  },
];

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

// D42: one sample home for Alice (matches fixtures/homes.json); no home for
// the other accounts.
const HOME_PAYLOAD = {
  theme: 'chatmo',
  headline: "Alice's balcony garden",
  status: 'Watering at dusk',
  description:
    'Tomatoes, herbs and a stubborn courgette on the third-floor balcony. Say hi if you pass by.',
  links: [{ title: 'Community garden', url: 'https://example.org/garden' }],
  photosAlt: ['Coral tomato seedlings', 'Teal watering can'],
};
const HOME_BANNER = 'coral';
const HOME_PHOTOS = ['teal', 'sky'];

// D39: direct messages. The pair key is the same under either author's
// authority; this mirrors src/server/space.ts without importing the server
// module into the lean seed script.
function directPairKey(a, b) {
  const first = a <= b ? a : b;
  const second = a <= b ? b : a;
  const hex = createHash('sha256')
    .update(first)
    .update('\0')
    .update(second)
    .update('\0space.chatmo.direct')
    .digest('hex');
  return `dm-${hex.slice(0, 32)}`;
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

  // 4. Direct messages (D39): a demo thread between Alice and Bob as two
  //    per-author outboxes under the deterministic pair key, each with the
  //    peer added read-only.
  const dmPairKey = directPairKey(members.alice.did, members.bob.did);
  const directOutboxes = {};
  for (const [authorName, peerName] of [['alice', 'bob'], ['bob', 'alice']]) {
    const created = await SpaceClient.createSpace(
      members[authorName].agent,
      directSpace,
      { policy: memberspace.policy.$build({}), skey: dmPairKey },
      { didResolver },
    );
    const manager = await SpaceManager.open(members[authorName].agent, created.uri, {
      policies: [MemberspacePolicyManager],
    });
    await manager.putMembers([{ did: members[peerName].did, read: true, write: false }]);
    directOutboxes[authorName] = created;
  }
  for (const item of DIRECT_MESSAGES) {
    await directOutboxes[item.author].create(
      message.build({
        createdAt: item.createdAt,
        payload: encodeMessagePayload({ text: item.text }),
      }),
      { rkey: item.rkey },
    );
  }

  // 5. Stories: Bob and Carol each post one active story in their own space.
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

  // 5b. D42 sample home for Alice in her own space (banner + two photos).
  const uploadHomeImage = async (pngName) => {
    const image = Buffer.from(FIXTURE_PNGS[pngName], 'base64');
    const upload = await members.alice.lexClient.uploadBlob(new Uint8Array(image), {
      encoding: 'image/png',
    });
    return upload.body.blob;
  };
  await spaces.alice.create(
    home.build({
      updatedAt: HOME_TIME,
      payload: encodeHomePayload(HOME_PAYLOAD),
      banner: await uploadHomeImage(HOME_BANNER),
      photos: await Promise.all(HOME_PHOTOS.map(uploadHomeImage)),
    }),
    { rkey: 'self' },
  );

  // 6. Comments: Carol and Alice comment on Bob's story; Bob comments on Carol's.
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


  console.log('[seed] personal spaces:', Object.fromEntries(Object.entries(spaces).map(([k, v]) => [k, v.uri])));
  console.log('[seed] direct outboxes:', Object.fromEntries(Object.entries(directOutboxes).map(([k, v]) => [k, v.uri])));
  console.log('[seed] counts:', JSON.stringify({ spaces: 4, profiles: 4, mutuals: MUTUAL_PAIRS.length, directOutboxes: 2, directMessages: DIRECT_MESSAGES.length, stories: 2, comments: comments.length, homes: 1 }));
  console.log('[seed] summary:', JSON.stringify({
    mutualPairs: MUTUAL_PAIRS.map(([a, b]) => `${a}-${b}`),
    directThread: 'alice-bob',
    storyAuthors: ['bob', 'carol'],
  }));
} catch (error) {
  fail('seeding failed', error);
}
