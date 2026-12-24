# Trust model: what chatmo can access

Status: current for v1 (2026-12-23). This is the plain-language version of the
trust boundaries in [architecture.md](architecture.md) and the settled v1
choices D9, D10 and D16 in [decisions.md](decisions.md).

## In plain language

- **chatmo never sees your AT Protocol password.** Sign-in happens on your PDS
  (for example bsky.social); chatmo only receives a delegated OAuth grant after
  you approve it on your server.
- **While you are signed in, chatmo's server holds delegated OAuth tokens for
  your account.** They let the server act for you inside the permissions you
  approved. That is a real credential: a chatmo operator or anyone who
  compromises the server can use it within those permissions until you revoke
  the grant.
- **Your stories, comments and images live on your PDS, not in chatmo's
  database.** chatmo keeps sessions, the friend graph and queued membership
  changes. It reads content from PDSes through the server to render pages and
  proxy media.
- **Members-only is access control, not confidentiality.** v1 has no
  encryption (D16). Your PDS host, the space host and the chatmo operator can
  read the content chatmo serves. Do not use chatmo for secrets.
- **Public profile data is read for display.** To show `@handle` and your
  Bluesky display name/avatar without a profile editor, chatmo's server reads
  your public DID document (handle + PDS endpoint), your public
  `app.bsky.actor.profile/self` record from your PDS, and that record's
  public avatar blob; avatar bytes are proxied through `/avatar/{did}`.
  This uses only public endpoints and needs no extra OAuth scope. Results are
  cached briefly in server memory, not written to the app database or your
  repo (`docs/architecture.md`).
- **You can revoke chatmo's access at your PDS** in the account's connected
  apps / OAuth authorization settings. Signing out of chatmo removes that
  browser's session and revokes the grant only when no other chatmo session
  remains for the account (`src/pages/logout.ts`, `docs/architecture.md`).

There is no separate chatmo password. Your identity is your AT Protocol DID.

## Who can do or see what

| Party | What they can do / see | What they cannot do |
|---|---|---|
| **You (your PDS)** | Hold your repo, blobs and personal space; approve or revoke OAuth grants; delete your records/space data | — |
| **chatmo app server / operator** | Hold your OAuth session while granted; read and write chatmo space content in the approved scopes; upload image blobs; drive the UI and friend handshake; read the app database; read public profile data (DID document handle/PDS, public `app.bsky.actor.profile/self` record and avatar blob) through public endpoints | See your AT Protocol password; post to your Bluesky feed or read feed/DMs; change your handle or password; read non-chatmo data through chatmo |
| **Other members** | Read content shared in spaces they are members of (mutuals); see your rows in their friend lists | Read spaces they are not a member of through the app |
| **PDS / space host** | Store and read your plaintext records and blobs; issue space credentials | — |
| **Hosting providers** | Linode runs the VPS (disk encryption at rest) and Cloudflare terminates TLS and proxies chatmo.space; either can observe what the app server handles | — |
| **Someone who steals the database or server** | Use the stored OAuth sessions within their scopes until grants are revoked; read friend graph/session state | See passwords (none stored); use tokens outside the granted scopes unless the PDS enforces a gap |

## What chatmo stores

`data/chatmo.sqlite` (SQLite WAL, mode 0600) on the production VPS contains:

| Table | Contents | Protection |
|---|---|---|
| `oauth_session` | The delegated OAuth session as JSON, including access/refresh tokens | No application-level encryption; readable by the server user/root |
| `app_session` | SHA-256 hashes of browser `sid` cookies (30-day sessions) | Opaque hashes only |
| `oauth_state` | Short-lived OAuth request state (expires after 60 minutes, usually minutes) | No application-level encryption |
| `friend_invite` | Invitations by DID, status, timestamps | Plain rows |
| `pending_membership` | Queued cross-space roster changes waiting for the owner's next signed-in request | Plain rows |

No story, comment, profile copy or media blob is stored in the app database;
those are on members' PDSes, though every page view fetches them through the
chatmo server (`docs/architecture.md`, `src/server/db.ts`, `src/server/stores.ts`).
Resolved public handles/profiles and avatar bytes are held only in the
server's bounded in-memory TTL cache, never persisted in `data/chatmo.sqlite`.
The browser receives an opaque `sid` cookie; OAuth tokens, delegation tokens
and space credentials never go to the browser (`docs/architecture.md`).

**Operational reality at alpha (2026-12-23):** one chatmo VPS controlled by the
operator, with root SSH access; backups currently stay on the same VPS and are
not encrypted at the application layer (see #75). A server compromise exposes
every stored OAuth session until the affected users revoke their grants.

## What the OAuth grant covers

chatmo asks for (`src/server/config.ts`):

- `atproto` — the required AT Protocol profile scope (analogous to `openid`),
  used for the OAuth flow and identity. It is not a grant to the whole Bluesky
  account (https://atproto.com/specs/oauth, checked 2026-12-23).
- `blob:image/jpeg`, `blob:image/png`, `blob:image/webp` — image uploads.
- 14 `space:space.chatmo.community` grants: create your personal space; read
  space records; write and delete your stories; create/delete comments; copy
  the profile in chatmo spaces; add/remove friends on your own space; and
  cross-space grants (`authority=*`) for reading friends' spaces, profile
  copies, and comment create/delete.

There is no grant for general Bluesky posting, feeds, direct messages, or
account/password administration. The PDS enforces the scope list. Whatever is
in the list can be attempted by anything holding the tokens — not just the
code paths the UI exposes. Public profile handle/display-name/avatar reads use
public endpoints and no grant (issue #76).

## What v1 does not protect

- **No end-to-end encryption (D16).** Records are plaintext JSON with an opaque
  payload field reserved for future encryption (D11/D14). Members-only is an
  access-control policy enforced by the space host and app, not a
  confidentiality guarantee. The PDS host, space host and chatmo operator can
  read it.
- **No protection from a compromised server operator.** The app server is the
  trusted client (D9). It holds your OAuth session and serves the JavaScript
  you use, so it can act in your scopes and choose what to display. The
  current deployment is a single operator-controlled VPS.
- **No promise that chatmo is always available.** The app database holds
  authoritative friend invitations and pending membership changes; check #75
  for the ongoing backups/monitoring work.

## How to reduce what you trust chatmo with

These are options, not settled v1 promises. They are ordered from small
changes to architectural ones.

### Near-term, low-risk improvements

- **Minimize and narrow scopes.** Use incremental/just-in-time consent where a
  feature is rarely needed; split write scopes from read; narrow the broad
  `authority=*`/`collection=*` read grants where possible (related to #32).
- **Make revocation easy and visible.** Add a sessions view with revoke /
  sign-out-everywhere, automatic expiry of idle app sessions, and clear
  revocation instructions in the app. Today sign-out only revokes the grant
  when it is the last session.
- **Protect session data at rest and in backups.** Encrypt `oauth_session`
  with a key held outside the database/backup (KMS/secret manager or
  sealed file), keep backups offsite and access-controlled, and alert on
  unusual access. This protects a stolen backup, not a fully compromised
  running server.
- **Reduce stored authority.** Move friend invitations/membership state as
  far as practical into signed space records rather than app-owned tables;
  the app can then be a stateless view with less to lose.
- **Operate least-privilege.** Separate deploy/admin accounts, restrict SSH
  sources, keep no long-lived credentials in the repo, and review logs for
  accidental token content (the #62–#67 work was the first pass).

### Architectural options to evaluate

1. **Browser-held OAuth / thin stateless client.** A public OAuth client
   (PKCE + DPoP) with a non-extractable WebCrypto key in the browser could
   keep tokens on the device instead of in a server database; atproto ships an
   `oauth-client-browser` package (https://github.com/bluesky-social/atproto/tree/main/packages/oauth/oauth-client-browser,
   checked 2026-12-23). The server would serve the app but wouldn't hold
   sessions. Trade-offs: this contradicts the current server-rendered BFF
   design (D9); XSS in the app origin can still use an in-browser session;
   CORS/space credential exchange in browser needs testing; and offline
   refreshes would move to the device. Worth a spike before promising it.
2. **Self-hostable / protocol-only app.** Make chatmo a stateless UI that any
   member or friend circle can run against the same PDSes and `space.chatmo`
   spaces (building on D10's community-host model). Users could pick an
   operator they trust or use a local instance; the operator is then
   replaceable rather than a single global trust anchor.
3. **Per-user or per-community hosting.** A PDS/space can be self-hosted; the
   app can be deployed separately from the space data. Keep the app from
   becoming the place content lives.
4. **End-to-end encryption (D14 seams, deferred by D16).** Content is already
   shaped for an opaque payload and binary blobs. A real design needs
   browser-held keys, group membership/removal and key rotation, recovery and
   multi-device flows, and client-side decryption — likely an MLS-style group
   key model (https://www.rfc-editor.org/rfc/rfc9420) rather than server-side
   encryption. It would protect content from the PDS, space host and chatmo
   operator, at the cost of server-side search/preview/moderation and much
   more UX complexity. Revisit when members need confidentiality from the
   operator, not just exclusivity (D16).
5. **Short-lived delegated sessions.** Re-authenticate or step-up for rare
   destructive actions (unfriend, delete), use short access-token lifetimes,
   and prefer per-action scopes over broad standing grants if the OAuth server
   supports the needed token exchange/downscoping.

### Models worth borrowing

- **Atproto's own model:** identity and content live on the user's PDS;
  clients are replaceable; OAuth scopes are granted per client and revocable
  at the PDS. chatmo's job is to stay a good client, not become the account.
- **Password-manager / local-first model:** the app is a client over
  user-owned storage; the server is a relay or view and holds no long-lived
  secrets.
- **MLS/Signal-style groups:** for later confidential spaces, member-held
  group keys and membership epochs; expect no server search and real key
  recovery work.
- **Trusted community host (D10):** in v1 a member trusts whoever runs their
  PDS/space and the server they choose; make that operator visible and
  replaceable instead of hiding it behind a single central service.

## Sources

- AT Protocol OAuth specification, scopes and DPoP:
  https://atproto.com/specs/oauth (checked 2026-12-23).
- `oauth-client-browser` package:
  https://github.com/bluesky-social/atproto/tree/main/packages/oauth/oauth-client-browser
  (checked 2026-12-23).
- MLS (RFC 9420): https://www.rfc-editor.org/rfc/rfc9420 (checked 2026-12-23).
- App evidence: `src/server/config.ts`, `src/server/stores.ts`,
  `src/server/db.ts`, `src/pages/logout.ts`, `docs/architecture.md`,
  `docs/decisions.md` (D9, D10, D11, D16).
