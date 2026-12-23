# 2026-12-23 - first live-network run

Status: working note. First real-PDS run of chatmo (`https://chatmo.space` on
`main` `2df98c6a`); the runbook is `docs/smoke-test.md`. Sign-in, personal-space
creation, image stories and media delivery worked against bsky.social;
mutuals/comments are pending a second account.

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

## Verified (2026-12-23 04:18-04:31Z)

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

## Not verified yet

- Mutuals and memberspace: invite/accept, mutual stories in the feed,
  comments read/create/delete (second bsky account pending).
- Consent screen wording (seen during sign-in but not recorded).
- 24h expiry cleanup and expired-comment deletion.
- Quick-tunnel runbook steps (this run used the named tunnel + production
  build instead of `astro dev`); `/dev/*` helpers not exercised; sign-out on
  the live origin; a full devtools leak check.

## Left as-is / follow-ups

- #71: log OAuth callback/login failures server-side without secrets.
- `_lexicon.chatmo.space` TXT and S5 lexicon publish still pending (#32).
- Tunnel and app jobs are ephemeral (8h timeouts); nothing is deployed
  permanently yet.
