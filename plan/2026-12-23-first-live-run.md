# 2026-12-23 - first live-network run

Status: working note. First real-PDS run of chatmo (`https://chatmo.space` on
`main` `2df98c6a`); the runbook is `docs/smoke-test.md`. Sign-in, personal-space
creation, image stories, media delivery, mutuals, comments and unfriend all
worked against bsky.social with two accounts.

## Setup

- Domain: chatmo.space on Cloudflare DNS. `cloudflared tunnel login` -> cert
  at `~/.cloudflared/cert.pem` (0600), then `cloudflared tunnel create chatmo`,
  `cloudflared tunnel route dns chatmo chatmo.space` (proxied CNAME) and
  `~/.cloudflared/config.yml` mapping chatmo.space -> http://127.0.0.1:8080
  (404 fallback). No `_lexicon` TXT yet (S5).
- App: `pnpm build` on `main` `2df98c6a`; `node scripts/start.mjs`
  (production preflight + Astro standalone, PORT=8080, HOST=127.0.0.1) with
  CHATMO_ORIGIN=https://chatmo.space, CHATMO_CLIENT_KEY from a fresh ES256 JWK
  at `~/.config/chatmo/client-key.json` (kid `chatmo-client-key-1`, 0600, not
  in the repo) and CHATMO_DATA_DIR=`~/.config/chatmo/data`.
  CHATMO_DEV_PLC_URL, CHATMO_DATA=fake and the dev cert vars unset. Started
  04:17Z; the app and tunnel jobs time out after 8h.

## Verified (2026-12-23 04:18-04:51Z)

- Public endpoints through the tunnel: `/client-metadata.json` (client_id,
  redirect_uris [https://chatmo.space/oauth/callback], jwks_uri, 18 scope
  tokens) and `/jwks.json`.
- Sign-in: first attempt failed at the callback silently (unconsumed
  oauth_state row left in SQLite; cause unknown -> #71); retry succeeded:
  bsky.social consent + redirect with state/code/iss=bsky.social, matching
  browser-binding cookie, opaque `sid` cookie, `oauth_session` + `app_session`
  rows (viewer `did:plc:agbhtqldf46lsq7b7dtfceqj`).
- Personal space: the first `/stories` load lazily created
  `at:space/<did>/space.chatmo.community/self`; three `space.chatmo.story`
  records written (`3n5cpxsdno22y` "lets see if this works.", `3n5cpzpnjdp22`,
  `3n5cq2fjnru2h`) and read back with `getStoryFeed`/`listStories` (3 own, 0
  errors); `/media/<did>/<cid>` returned the PDS blob (HTTP 200 image/jpeg,
  1,332,224 bytes).
- Pages as the signed-in viewer (temporary app_session for checks, removed
  after): `/stories` 200 with one grouped own card and a 3-slide expanded
  carousel; `/friends` 200 empty state; both `Cache-Control: private,
  no-store`. Anonymous `/stories` and `/friends` -> 302 `/`, `/media` -> 401,
  unknown path -> styled 404 (status 404), `/` and the error/signed-out
  markers 200. Security headers seen on responses (CSP frame-ancestors none,
  X-Frame-Options DENY, nosniff, Referrer-Policy same-origin).
- Mutuals (two bsky.social accounts): the second account
  (`did:plc:i2t2bmwwtcvvlu56hxq4uhtk`) signed in and posted story
  `3n5cqlehuki2c`. The original invited it by DID and accepted; acceptance
  queued the inviter's half (`pending_membership` owner=original, action=add)
  because only a space owner can write its roster. After the original signed
  in again and loaded `/stories`, the pending row cleared, its space roster
  included the second account, and both feeds showed the other's stories
  (original: own 3, mutuals 1; second saw the original's 3) with 0 errors.
- Comments: the original created two `space.chatmo.storyComment` records in
  the second account's space on `3n5cqlehuki2c` ("hello" `3n5cqwzb3vl23`,
  "hi" `3n5cqxplhex2a`); `listStoryComments` returned both with 0 errors and
  the expanded page rendered them. The reverse direction (second commenting
  on the original's stories) was not exercised.
- Unfriend (04:48-04:51Z): the original unfriended the second account -
  `friend_invite` cleared, the original's space roster was `[]` immediately,
  its feed dropped to own 3 / mutuals 0, and `pending_membership` queued
  owner=second action=remove. The second account signed in again: the queue
  cleared, its roster was `[]`, its feed was own 1 / mutuals 0, and the two
  comments on its story were no longer listed (records remain in its space;
  only accepted mutuals' comments are listed).

## Not verified yet

- Declined or cancelled invites.
- Consent screen wording (seen during sign-in but not recorded).
- 24h expiry cleanup and expired-comment deletion.
- Quick-tunnel runbook steps (this run used the named tunnel + production
  build instead of `astro dev`); `/dev/*` helpers not exercised; sign-out on
  the live origin; a full devtools leak check.

## Left as-is / follow-ups

- #71: log OAuth callback/login failures server-side without secrets.
- Unfriended authors' comment records stay in the owner's space but are no
  longer listed; decide whether unfriend should delete them.
- `_lexicon.chatmo.space` TXT and S5 lexicon publish still pending (#32).
- Tunnel and app jobs are ephemeral (8h timeouts); nothing is deployed
  permanently yet.
