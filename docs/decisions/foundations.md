# Decisions: foundations

Platform, trust and naming (D1–D13, D16, D29). Status: settled for v1. Part of the [decisions index](../decisions.md); each decision names its revisit trigger. D numbers are stable and referenced across docs and code.

## D1 - Domain layout: subdomain

The app lives at `club.example.com`; `example.com` stays Mastodon. atproto OAuth
requires `client_id` and `redirect_uri` to share one origin, with no port on
`client_id`. Development uses `https://yapchat.localtest.me` on port 443 inside
a private network namespace (`docs/development.md`); a loopback `http://localhost`
origin is not accepted for a confidential client. A wildcard certificate covers
future subdomains (a PDS/space host, group handles).

Revisit when: the real domain is chosen, or a second atproto service is deployed.

Amended by D29 (2026-12-22): the domain is now chosen - `chatmo.space`, bought
2026-12-22 (D29). The app origin is not deployed there yet.

## D2 - Space model: memberspace first

Start with a baseline `memberspace` under the community authority. The product
goal is a tool that lets anyone easily host their own memberspace app for their
friends. An Atmosphere Group (roster, roles, invites, moderation queue) comes
later, when roles or self-serve invites are needed.

Revisit when: roles (moderators), join requests, or cross-app group identity
are wanted.

## D3 - Space authority: a dedicated community account

Not the admin's personal account: the community gets its own atproto account
(its own DID, handle and keys), which can be backed up, transferred, and survive
the admin leaving. Honest limit: whoever holds the keys controls the space;
spaces have no multi-signature authority today.

Revisit when: a group host can formalize collective control.

D17 amendment (2026-12-21): with personal story spaces each account is the
authority of its own space; this dedicated account stays a future option for a
reintroduced shared space or key custody, not a v1 requirement.

## D4 - Messaging: message records in the space

The community room is space records, so messages stay inside the members-only
boundary and are self-hostable. No real-time for free: poll first, then the sync
stream. Reuse `chat.bsky.convo` only for one-to-one DMs if those are added.

Revisit when: DMs, read receipts, or typing indicators are requested.

Amended by D39 (2026-12-25): one-to-one DMs are `space.chatmo.message`
records in per-author `space.chatmo.direct` outbox spaces
([decisions/messages.md](messages.md)), not `chat.bsky.convo`. The
community-room half was never implemented; chatmo is personal-space based (D17).

## D5 - Sync: poll first

Read member repos on demand. `jetstream-spaces` (durable stream, live feed,
notifications) is the documented next step. The view layer sits behind an
interface so switching is one module.

Revisit when: member count makes a feed page slow, or notifications are needed.

## D6 - Admission: allowlist + admin

The admin adds member DIDs from an admin page. A join-request queue is future
work (and a group feature).

Revisit when: people outside the admin's circle ask to join.

## D7 - Moderation: authority tools only

`!takedown` labels written into the space, plus `removeWriter` /
`memberspace.removeMembers`, from the admin page. No report queue or appeals.

Revisit when: the community outgrows the admin knowing everyone.

## D8 - Lexicons: `com.yapchat.*`

Start with three records (`post`, `story`, `member`) and one space type
(`community`), under the domain prefix once the domain is settled. Add new
NSIDs rather than changing record shapes.

Amended by D14 (2026-12-18, pre-launch): the v0 `post` / `story` shapes were
reshaped in place into the D11 payload form and the set grew to five records
(`post`, `story`, `media`, `profile`, `member`). The append-only rule applies
from v1 launch onward.

Revisit when: never after v1 launch.

Amended by D29 (2026-12-22, pre-launch): the namespace moves from
`com.yapchat.*` to `space.chatmo.*` (D29), before any real records exist.

## D9 - Client: a confidential client (BFF)

The browser never holds OAuth sessions or space credentials; a server-side
client does the credential dance (60 s delegation token, 10 min space
credential, renewal) and renders pages. The client framework is Astro (D12).

D33 (2026-12-25) keeps this for the web app as a hybrid bridge, but native
apps are public OAuth clients with device-held sessions and direct PDS/space
calls.

## D10 - Trust model: community trust, expandable

v1 assumes "your friends host the server, you trust your friends, and everything
shared is meant for the invited circle." The architecture should not block
stronger models later (self-hosting, encryption, collective key control) - the
expansion options are tracked in open-questions. D33 (2026-12-25) reduces the
server's authority for native users by moving their OAuth credentials to the
device; trust in the PDS and space host for content remains.

## D11 - Keep record payloads opaque

Even though space data is unencrypted today, records are designed so an
application can later encrypt payloads without changing the addressing or the
space structure: the record key and any routing metadata stay in plaintext
Lexicon fields, while the content a member shares lives in one clearly marked
payload field (a string of ciphertext when encryption is on, structured JSON
when it is off). The app decrypts at the edge.

Why: spaces provide access control, not confidentiality; app-level encryption
is the only path to confidentiality from the host, and it is incompatible with
server-side search, indexing and moderation of payloads. Keeping payloads in
one field means turning it on later is a per-space policy, not a rewrite.

Cost accepted: the server cannot search or moderate inside payloads when a space
opts into encryption.

Revisit when: a space wants encryption, or search inside content becomes more
important than the trust model.

## D12 - Client framework: Astro

The spike ran the whole confidential-client checklist in Astro 5 (SSR, Node
adapter) against a local PDS: sign-in, space credential, read, write, and no
credential in the browser. The atproto work lives in framework-agnostic
libraries, and Astro's server endpoints host it cleanly; the local Astro dev
environment also already exists.

Revisit when: the app needs a component model Astro fights, or an atproto
example ecosystem matters more than the local setup.

## D13 - Real-network smoke check: cloudflared quick tunnel

The local e2e runs against a fixture and a loopback-only dev origin, so it
cannot prove what a real PDS (e.g. bsky.social) sees: a public
`client-metadata.json` fetch over HTTPS. The smoke check runs the app behind a
cloudflared quick tunnel - a free, ephemeral `https://<random>.trycloudflare.com`
origin, no account, `YAPCHAT_ORIGIN` set per run. The random URL sidesteps PDS
client-metadata caching per origin. Gated on the forgeable `did` cookie being
fixed: no public origin is exposed until it is signed or opaque.

Revisit when: trycloudflare is unreachable from the host again (it was on
2026-12-16), a stable origin is wanted (tailscale funnel or a named tunnel, both
needing accounts), or hosting is chosen for a hosted preview.

## D16 - No encryption in v1: trust the space host and PDS

Decision (2026-12-18): the first product version/demo relies on atproto Spaces
access control plus the member allowlist and ships without encryption.
"Members-only" / "exclusive" are the only privacy claims: content is readable
by the member's PDS, the space host and the community server/operator. Product
copy and docs must not call a space private or encrypted until encryption
ships.

Why: confidentiality from both the PDS and the community host requires
browser-held keys - member key distribution, recovery and multi-device flow,
removal/rotation and re-encryption rules, client-side decryption in a
server-rendered app, and giving up server-side search, previews, pre-upload
validation and content moderation. That is a separate product workstream;
doing it halfway (server-side encryption) would hide content from the PDS but
not from the community host while adding complexity and a misleading
confidentiality signal. Shipping on Spaces access control first lets us learn
the member and UX model before committing to a key system.

What stays unchanged: the D11/D14 envelope seams. Content remains in the
opaque `payload` string; envelope fields stay routing/time metadata only;
`enc1:` stays reserved and rejected, and payload size budgets keep covering
base64 ciphertext; lexicons keep `application/octet-stream` blob accepts; blobs
stay behind the BFF proxy. D33 (2026-12-25) has native clients fetch blobs
directly from the space host with their own space credential; the
no-confidentiality claim is unchanged. Do not add content to the plaintext
envelope or build server-side content features (full-text search, server
thumbnails, body moderation) for v1. Adding an opt-in encrypted space later is a service/UI
branch, not a schema rewrite, and existing plaintext spaces stay readable.

Rejected for v1: server/BFF-side encryption (hides content from the PDS but not
from the community host) and partial E2EE. Revisit when: any one is true - the
app is hosted for communities whose operator is untrusted by members; real
members will share sensitive content; confidentiality becomes a product
promise; a community or partner requires E2EE. D3 (dedicated community
authority account) stays on the alpha path because future key custody belongs
to the authority.

## D29 - Product rename: chatmo and `space.chatmo.*` (2026-12-22)

Decision (2026-12-22, owner confirmed every point): the product's final name is
**chatmo**, a lowercase wordmark, and the domain `chatmo.space` was purchased
2026-12-22.

- **Lexicon namespace `space.chatmo.*`, not `com.chatmo.*`.** NSID authority is
  the reversed domain: `space.chatmo.post` resolves at `_lexicon.chatmo.space`
  (https://atproto.com/specs/lexicon, checked 2026-12-22); `com.chatmo.*` would
  need chatmo.com, which was not bought. The space type name stays `community`
  (`space.chatmo.community`).
- **No records to keep.** The `com.yapchat.*` records are still unshipped
  sketches (D14 amendment), so the namespace switch is a wipe-and-reseed: no
  migration, no dual read; local data is wiped and reseeded.
- **Tooling renames too:** `CHATMO_*` env vars, `chatmo.localtest.me`, package
  name, sqlite file, e2e spec file and similar identifiers, with no yapchat
  fallbacks.
- **Names later, all of them:** both repositories (public yapchat and
  yapchat-design) and local directory names are renamed at a later, quiet
  moment. Nothing but this decision is renamed in this change.
- **Wordmark for now:** plain lowercase `chatmo` in the current Space Mono Bold
  stand-in; a brand redesign comes later. The LICENSE holder line becomes
  `Chatmo contributors`.
- **Publication:** lexicons are published by a dedicated publisher account; the
  owner sets the Cloudflare `_lexicon.chatmo.space` TXT record for it. The full
  staged order (S1 display name, S2 namespace before any real records, S3
  tooling, S4 repo names, S5 publication) is `plan/2026-12-22-chatmo-rename.md`;
  S1 also carries the sparkle-group sweep from D28.

Because: the name is settled, and the namespace must resolve under the domain
the owner actually holds - a `com.chatmo.*` namespace would be unverifiable
authority at chatmo.space. Recording it now keeps S2 (the pre-launch deadline
before real records) mechanical.

Revisit when: the brand redesign changes the wordmark, chatmo.com is acquired
and a `com.chatmo.*` alias becomes relevant, or lexicon evolution forces a
different namespace approach.
