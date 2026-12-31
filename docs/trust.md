# Trust model: what chatmo can access

Status: current for the hybrid model (2026-12-26): the web app runs the
confidential-client BFF (D9) and its D34 PDS-backed friend flow (invite
rendezvous + own-half writes, #99); the native Android app (D38, `native/`) is
a direct public OAuth client with device-held credentials (D33/D36), built and
live-verified on the emulator and the S23 (`docs/native.md`); iOS is later
(#102). This is
the plain-language version of the trust boundaries in
[architecture.md](architecture.md) and the settled choices D9, D10, D16, D33
and D34 in [decisions.md](decisions.md) / [decisions/foundations.md](decisions/foundations.md) and
[decisions/native-and-friends.md](decisions/native-and-friends.md) (friend mechanics in
[friends.md](friends.md)).

## In plain language

- **chatmo never sees your AT Protocol password.** Sign-in happens on your PDS
  (for example bsky.social); chatmo only receives a delegated OAuth grant after
  you approve it on your server.
- **On the web app (today), chatmo's server holds delegated OAuth tokens for
  your account while you are signed in.** They let the server act for you
  inside the permissions you approved. That is a real credential: a chatmo
  operator or anyone who compromises the server can use it within those
  permissions until you revoke the grant.
- **In the native app (D33/D36/D38, Android v1), your OAuth tokens and DPoP
  key stay on your device** (Android Keystore-wrapped secret storage; iOS Keychain later),
  and the app calls
  your PDS and space hosts directly. chatmo's server never sees them; it keeps
  only thin helpers (public client metadata/App Links, an invite
  rendezvous/mailbox, a later content-blind push relay) plus the web app.
- **Your stories, comments, direct messages, home page and images live on your PDS, not
  in chatmo's database.** Direct messages live in the author's own
  `space.chatmo.direct` outbox space on the author's PDS (the peer holds a
  read-only membership). Today the web BFF keeps sessions, the friend graph and
  queued membership changes and reads content through the server to render
  pages and proxy media; native clients read and write PDSes/spaces directly
  (D33). Authoritative friend state moves to signed PDS/space records under #89.
- **Members-only is access control, not confidentiality.** v1 has no
  encryption (D16). Your PDS host, the space host and (on the web BFF) the
  chatmo operator can read the content they serve, including direct-message
  plaintext: the author's PDS, the peer's PDS through a valid credential, the
  space host and the web BFF operator can read message text (D39). Do not use
  chatmo for secrets.
- **Public profile data is read for display.** To show `@handle` and the
  Bluesky display name/avatar (a fallback once a `space.chatmo.profile` sets
  chatmo display name/avatar, edited in the D42 builder's `Your profile`
  section), the app reads your
  public DID document (handle + PDS endpoint), your public
  `app.bsky.actor.profile/self` record from your PDS, and that record's public
  avatar blob; on the web BFF avatar bytes are proxied through `/avatar/{did}`.
  This uses only public endpoints and needs no extra OAuth scope. Results are
  cached briefly in server memory, not written to the app database or your
  repo (`docs/architecture.md`). Native handle resolution is on-device
  (HTTPS well-known then DNS TXT, or a chosen DoH resolver), never the
  `public.api.bsky.app` default (D33/D36, `docs/native.md`).
- **You can revoke web access from chatmo.** `/settings/sessions` lists only the
  active web BFF rows owned by your DID, marks the current browser and shows
  only created, last-used and absolute-expiry times in UTC. It stores no user
  agent, IP or device name. Revoking another row is DID-scoped and keeps the
  shared web OAuth grant while the current session remains; **Sign out
  everywhere** deletes every web app-session row, clears this browser and revokes
  the web grant. The rows have a 30-day absolute lifetime and a 7-day idle
  timeout; idle rows are ignored for active counts and are deleted on resolve,
  list or startup (not immediately at timeout). If local
  deletion fails, the browser keeps its session and
  the page shows fixed error copy; if the remote revoke call fails after local
  deletion, the rows stay removed and this browser stays signed out. You can still revoke access in your PDS's connected-app settings. The
  existing `/profile` Sign out control remains one-browser sign-out; native
  credentials remain device-held and are outside this view.

There is no separate chatmo password. Your identity is your AT Protocol DID.

## Who can do or see what

| Party | What they can do / see | What they cannot do |
|---|---|---|
| **You (your PDS)** | Hold your repo, blobs and personal space; approve or revoke OAuth grants; delete your records/space data | — |
| **Web app server / operator (D9 BFF)** | Hold web OAuth sessions while granted; read and write chatmo space content for web users in the approved scopes, including both sides of 1:1 direct-message threads in plaintext; upload web image blobs; drive the web UI and, per signed-in member, that member's own friend half; read the web app database (`oauth_session`, `app_session`, `friend_local_state` cleanup observations; legacy `friend_invite`/`pending_membership` rows until drained and dropped); read public profile data (DID document handle/PDS, public `app.bsky.actor.profile/self` record and avatar blob) through public endpoints | See your AT Protocol password; post to your Bluesky feed or read feed/DMs; change your handle or password; act as a native app user (D33); apply another member's friend half or read non-chatmo data through chatmo |
| **chatmo thin helpers (D33/D34)** | Serve `did:web:chatmo.space` and the invite rendezvous for web and native users (minimal invite metadata: DIDs, status, timestamps, responder DID, capability-secret hash, hashed IP rate bucket; no content); later public native metadata/App Links and content-blind push; host the lexicon authority; serve the web BFF | Hold native OAuth tokens or space credentials; read native stories/comments/images; own the authoritative friend graph; keep native sessions alive without the PDS |
| **Native app on your device (D33/D36/D38, Android v1)** | Hold your OAuth session and DPoP key (Keystore/Keychain); call your PDS and space hosts directly; render your stories, comments and media | Act outside the granted scopes; read spaces where you are not a member through the app |
| **Other members** | Read content shared in spaces they are members of (mutuals), including direct messages in either author's outbox while they are the read-only peer and still a verified mutual; see your rows in their friend lists; as space members, read the owner's roster records (allowed by the space model) | Read spaces they are not a member of through the app |
| **PDS / space host** | Store and read your plaintext records and blobs (including direct-message outboxes); issue delegation tokens and space credentials; for direct messages the author's PDS is the outbox's space host and the peer's PDS can read the author's outbox through the peer's credential | — |
| **Hosting providers** | Linode runs the VPS (disk encryption at rest) and Cloudflare terminates TLS and proxies chatmo.space; either can observe what the app server handles | — |
| **Someone who steals a device or its backups** | Use the device-held OAuth session within its scopes until the grant is revoked; read locally cached content | See your AT Protocol password; use tokens outside the granted scopes unless the PDS enforces a gap |
| **Someone who steals the web database or server** | Use the stored web OAuth sessions within their scopes until grants are revoked; read web session state, ephemeral friend-local cleanup observations, legacy friend rows until dropped, and rendezvous invite metadata (D34) | See passwords (none stored); use tokens outside the granted scopes unless the PDS enforces a gap; act as native users (D33); change authoritative friendships without a member's PDS/space credentials |

## What chatmo stores

`data/chatmo.sqlite` (SQLite WAL, mode 0600) on the production VPS contains:

| Table | Contents | Protection |
|---|---|---|
| `oauth_session` | Web BFF only (no native sessions under D33): delegated OAuth state containing access/refresh tokens | AES-256-GCM envelope using a random per-write IV and row-sub AAD; the external versioned key is not in SQLite. Readable by a compromised live process/root with access to the key |
| `app_session` | Web BFF only: SHA-256 hashes of browser `sid` cookies plus DID and created, last-used and 30-day absolute-expiry times (7-day idle timeout); session management also derives a separate non-credential action id in memory/HTML | Opaque hashes only at rest; no raw `sid`, IP, user agent, device name or labels; action ids cannot authenticate |
| `oauth_state` | Short-lived OAuth request state (expires after 60 minutes, usually minutes) | No application-level encryption |
| `friend_local_state` | Ephemeral per-viewer web-local evidence for D34 cleanup: whether an edge was previously verified, first-denial time + sync count, accepted-pending-half expiry, and a legacy-migration marker; not authoritative friendship state; cleared on own-half removal and pruned with rows | Plain rows | 
| `friend_invite` (legacy) | Old web BFF invite rows by DID, status, timestamps; read-only migration input after #99, no new writes, deleted on drain; table dropped after production drain check | Plain rows |
| `pending_membership` (legacy) | Old queued cross-space roster changes; drained through the owner's own signed-in session, no new writes; table dropped after production drain check | Plain rows |
| `data/chatmo-rendezvous.sqlite` (D34, separate DB, mode 0600, WAL) | `rendezvous_invite` (invite id, inviter/invitee DID or open link, status, timestamps, responder DID, capability-secret hash), `rendezvous_rate` (per-DID and hashed per-IP create buckets, 24 h), `rendezvous_cooldown` (pair, 24 h); no content/tokens; 7-day pending TTL, 2-minute claim lease, terminal retention 7 days or inviter ack, cancelled deleted immediately, lazy + 10-minute scheduled prune; scoped backups and account deletion #97 still pending | Plain rows while retained; readable by operator/root and backups |

The rendezvous database is kept separate from `data/chatmo.sqlite` so its
short-lived state can have its own retention, pruning and (later) backup
policy: invite rows hold only the minimal delivery metadata listed above,
per-IP create counters are keyed by a SHA-256 hash of the address rather than
the address itself, cancelled invites are deleted immediately, and expired or
acked rows are pruned by the 10-minute timer in
`src/server/rendezvous-runtime.ts` (plus lazily on operations). No invitation
body, handle, content, secret plaintext or token is stored or logged. Rate and
cooldown rows survive at most their 24-hour windows.

No story, comment, direct message, profile copy, home record or media blob is stored in the app database;
those are on members' PDSes (direct messages in each author's
`space.chatmo.direct` outbox on their PDS). Authoritative friendship halves are on members'
PDSes/space rosters; the app database keeps only web sessions and ephemeral
sync observations (plus legacy rows until dropped). Web page views fetch
content through the chatmo server; native clients fetch it directly from
PDSes/space hosts (D33)
(`docs/architecture.md`, `src/server/db.ts`, `src/server/stores.ts`). Resolved
public handles/profiles and avatar bytes are held only in the server's bounded
in-memory TTL cache, never persisted in `data/chatmo.sqlite`. The web browser
receives an opaque `sid` cookie; OAuth tokens, delegation tokens and space
credentials never go to the browser (`docs/architecture.md`).

**Native device (D33/D36/D38, Android v1):** pending OAuth state, access/refresh
tokens and the DPoP key are kept in Android Keystore-wrapped encrypted storage
(AES-256-GCM under a non-exportable Keystore key; iOS Keychain later), not
WebView IndexedDB; they are excluded from backups, decrypted only in app
memory while in use, and release builds log no callback URLs, auth codes or
tokens (#93, `docs/native.md`).

**Operational reality at alpha (2026-12-23):** one chatmo VPS controlled by the
operator, with root SSH access; backups currently stay on the same VPS (see #75); OAuth session rows inside them are application-layer encrypted under #87, while the other local tables remain plain. A live web server/root compromise can read the configured session key and decrypt active web OAuth sessions; a database-only or backup thief without that key cannot read the envelopes until a key compromise or user re-sign-in. This is still a server credential exposure if the running host is compromised, and affected users should revoke their grants; native credentials are not on the server (D33).

## What the OAuth grant covers

chatmo asks for (`src/server/config.ts`):

- `atproto` — the required AT Protocol profile scope (analogous to `openid`),
  used for the OAuth flow and identity. It is not a grant to the whole Bluesky
  account (https://atproto.com/specs/oauth, checked 2026-12-23).
- `blob:image/jpeg`, `blob:image/png`, `blob:image/webp` — image uploads.
- 15 `space:space.chatmo.community` grants: create your personal space; read
  space records; create/delete your stories; create/delete comments; copy the
  profile in chatmo spaces; create/update/delete your own `space.chatmo.home`
  home record (D42); add/remove friends on your own space; and
  cross-space grants (`authority=*`) for reading friends' spaces, profile
  copies, and comment create/delete. Read and manage grants omit `collection`;
  the PDS expands them from the published `space.chatmo.community` declaration
  (`_lexicon.chatmo.space` TXT -> `did:plc:yykl2qldpspy4hcqzaif4jdb`,
  published 2026-12-25). Tokens carrying the old `collection=*` wildcard are
  treated as stale and require re-consent. The legacy post/media write grants
  are not requested. The three D42 home grants became usable after the `home`
  lexicon and updated `community` declaration were published on 2026-12-26;
  the declaration now includes `space.chatmo.home`, so existing sessions
  re-consent to receive grants expanded from it.
- 5 `space:space.chatmo.direct` grants (D39 direct messages): create and
  update your own direct-message outbox space and its membership, create and
  delete your own `space.chatmo.message` records, and read direct-message
  outboxes (`authority=*`) where you are a member. Read and manage grants omit
  `collection`; the PDS expands them from the published `space.chatmo.direct`
  declaration, so the two new lexicons must be published before these grants
  are deployed. They cover only chatmo's own direct spaces between mutuals.

There is no grant for general Bluesky posting, feeds, or account/password
administration. The direct-message grants cover only chatmo's own
`space.chatmo.direct` spaces the member belongs to - never Bluesky DMs or
other spaces. The PDS enforces the scope list. Whatever is
in the list can be attempted by anything holding the tokens — not just the
code paths the UI exposes. Public profile handle/display-name/avatar reads use
public endpoints and no grant (issue #76).

Native apps request the same space/blob scopes as a public client
(`token_endpoint_auth_method=none`, PKCE + DPoP, no client secret); the
architecture-gate spike was granted all 18 scopes requested at the time on
bsky.social (2026-12-24/25), before #32 narrowed the space list and D39 added
the five direct-message grants. The current base list is 24 scopes (`atproto`
+ 3 blob + 20 space grants), and native metadata adds the 8 invite rendezvous
`rpc` permissions (32 total). Native apps also request a granular `rpc`
service-auth permission for the chatmo rendezvous audience (D34); the live
bsky.social probe on 2026-12-25 confirmed a public
OAuth client can receive it, call `com.atproto.server.getServiceAuth`, and
have chatmo verify the short-lived `aud=did:web:chatmo.space#chatmo` JWT
against the caller DID's `#atproto` key. The rendezvous verifies and consumes
that JWT per request (exact `lxm`, `jti` replay, short `iat`/`exp`) and stores
no native session or token; web browsers keep using the opaque `sid` app
session (and `/api/invites/<action>` for the web BFF/landing). On native the
device holds the OAuth grant; on the web BFF the server does.

## What v1 does not protect

- **No end-to-end encryption (D16).** Records are plaintext JSON with an opaque
  payload field reserved for future encryption (D11/D14). Members-only is an
  access-control policy enforced by the space host and app, not a
  confidentiality guarantee. The PDS host, space host and chatmo operator can
  read it, including direct-message plaintext.
- **Direct-message plaintext visibility (D39).** Each `space.chatmo.message`
  record is plaintext in the author's own repo in the author's
  `space.chatmo.direct` outbox space. The author's PDS stores it and is the
  outbox's space host; the peer is a read-only member, so the peer's PDS can
  read the record through a valid space credential (it issues the peer's
  delegation token, and the author's PDS issues the credential); the web BFF
  reads both outboxes with space credentials and renders the thread
  server-side. The author PDS, the peer PDS via a valid credential, the space
  host and the web BFF operator can therefore read message text while access
  is granted. Messages are members-only, not confidential (D16).
- **No protection from a compromised server operator on the web BFF.** The web
  app server is the trusted client (D9): it holds your web OAuth session and
  serves the JavaScript you use, so it can act in your scopes and choose what
  to display. A compromised server can also tamper with native client
  metadata, app update channels, invite relays or push payloads; PKCE, DPoP
  and state/issuer checks limit OAuth redirect attacks and app-store updates
  limit code tampering. The current deployment is a single operator-controlled
  VPS.
- **Device and OS compromise (native, D33).** Anyone who controls the device
  or its OS can use the device-held grants until they are revoked. Backups and
  release logs must exclude tokens and callback URLs (#93); the custom URL
  scheme can be claimed by another app until App Links / Universal Links are
  deployed (#96).
- **Rendezvous metadata (D34, implemented).** The invite rendezvous temporarily
  stores inviter/invitee DIDs, status/timestamps and a capability-secret hash
  (7-day TTL; responses until ack or <=7 days; cancelled deleted immediately;
  scheduled prune; separate storage with scoped backups). Operators, VPS
  backups and Cloudflare can see those DID pairs/timing while retained, and
  authenticated requests always reveal the caller DID. Link-only open invites
  avoid storing an invite pair. Account deletion (#97) removes a member's
  rendezvous rows.
- **Unfriend is not immediate in both directions; rosters are visible to
  mutuals.** The actor removes their own half immediately; the counterpart
  hides at once on failed verification but removes its own half only after a
  previously verified mutual edge sees repeated denial across a grace period
  (>=24 h) - until then the former friend can still technically read that
  space via their lingering membership. Roster records are readable by all
  space members, and deleted records may persist in PDS/space sync history.
- **Direct-message revocation is not instant (D39).** Membership is checked at
  credential mint, not on every read, so after unfriending a removed peer's
  already-issued credential (<= 600 s, 60 s renewal margin; plus the BFF
  credential cache) can keep reading for up to ~10 minutes while new mints are
  refused immediately. The web UI hides the thread on both sides immediately,
  and the actor's view of the counterpart's outbox ends at the counterpart's
  D34 grace cleanup (>= 2 syncs + 24 h). Direct messages are members-only, not
  end-to-end encrypted (D16).
- **No promise that chatmo is always available.** Accepted friendships live
  in member PDSes; pending invites live in the rendezvous. The web app
  database still holds web sessions, ephemeral friend-local cleanup
  observations, and legacy friend rows until dropped. Check #75 for the
  ongoing backups/monitoring work.

## How to reduce what you trust chatmo with

These are options, not settled v1 promises. They are ordered from small
changes to architectural ones.

### Near-term, low-risk improvements

- **Minimize and narrow scopes.** Use incremental/just-in-time consent where a
  feature is rarely needed; split write scopes from read; narrower named-space
  grants are now in place after the 2026-12-25 lexicon publication (#32), with
  `authority=*` read grants still needed for friends' spaces.
- **Use the session controls for account recovery.** The implemented
  `/settings/sessions` view lets a member revoke another web session or confirm
  sign-out-everywhere. Idle expiry is 7 days and absolute app-session expiry
  remains 30 days. Clear PDS connected-app entries remain the final
  recovery path if chatmo cannot reach the provider during revocation.
- **Protect session data at rest and in backups.** Encrypt `oauth_session`
  with a key held outside the database/backup (KMS/secret manager or
  sealed file), keep backups offsite and access-controlled, and alert on
  unusual access. This protects a stolen backup, not a fully compromised
  running server.
- **Reduce stored authority.** Move friend invitations/membership state as
  far as practical into signed space records rather than app-owned tables
  (native D33, #89); the app can then be a stateless view with less to lose.
- **Operate least-privilege.** Separate deploy/admin accounts, restrict SSH
  sources, keep no long-lived credentials in the repo, and review logs for
  accidental token content (the #62–#67 work was the first pass).

### Architectural options to evaluate

1. **Device-held public OAuth client (D33: proven for native; web deferred).**
   A public OAuth client (PKCE + DPoP) with a device-held key keeps tokens off
   the server instead of in a server database; atproto ships
   `oauth-client-browser` (https://github.com/bluesky-social/atproto/tree/main/packages/oauth/oauth-client-browser,
   checked 2026-12-23). The architecture-gate spike proved on bsky.social
   (2026-12-24/25) that a public client gets all 18 scopes and can call
   PDSes/space hosts directly; a Capacitor Android shell passed the flow on an
   emulator and a Galaxy S23 Ultra. D33 makes this the native architecture;
   production needs the D36 Keystore-wrapped storage and hardening gates (#93). The
   web app keeps the BFF for now: XSS on the app origin can still use an
   in-browser session, SSR would need client-side data loading, and CORS on
   arbitrary PDSes is untested; a web public-client migration needs its own
   decision.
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
  https://atproto.com/specs/oauth (checked 2026-12-23, 2026-12-25).
- AT Protocol Spaces: https://atproto.com/specs/space and
  https://atproto.com/guides/spaces (checked 2026-12-25).
- AT Protocol Permissions and service auth:
  https://atproto.com/specs/permission and https://atproto.com/specs/xrpc
  (checked 2026-12-25); friend model in [friends.md](friends.md) (D34).
- `oauth-client-browser` package:
  https://github.com/bluesky-social/atproto/tree/main/packages/oauth/oauth-client-browser
  (checked 2026-12-23).
- MLS (RFC 9420): https://www.rfc-editor.org/rfc/rfc9420 (checked 2026-12-23).
- Architecture-gate spike evidence and limits:
  [plan/2026-12-25-architecture-gate.md](../plan/2026-12-25-architecture-gate.md)
  (2026-12-24/25).
- App evidence: `src/server/config.ts`, `src/server/stores.ts`,
  `src/server/db.ts`, `src/pages/logout.ts`, `docs/architecture.md`,
  `docs/decisions/foundations.md` (D9, D10, D11, D16),
  `docs/decisions/native-and-friends.md` (D33).
