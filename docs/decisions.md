# Decisions

Status: settled for v1. Each decision names its revisit trigger.

## D1 - Domain layout: subdomain

The app lives at `club.example.com`; `example.com` stays Mastodon. atproto OAuth
requires `client_id` and `redirect_uri` to share one origin, with no port on
`client_id`. Development uses the sanctioned `http://localhost` exception. A
wildcard certificate covers future subdomains (a PDS/space host, group handles).

Revisit when: the real domain is chosen, or a second atproto service is deployed.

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

## D4 - Messaging: message records in the space

The community room is space records, so messages stay inside the members-only
boundary and are self-hostable. No real-time for free: poll first, then the sync
stream. Reuse `chat.bsky.convo` only for one-to-one DMs if those are added.

Revisit when: DMs, read receipts, or typing indicators are requested.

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

Revisit: never - lexicons are append-only in spirit.

## D9 - Client: a confidential client (BFF)

The browser never holds OAuth sessions or space credentials; a server-side
client does the credential dance (60 s delegation token, 10 min space
credential, renewal) and renders pages. Framework is still open (Astro vs
SvelteKit) - see open-questions.

## D10 - Trust model: community trust, expandable

v1 assumes "your friends host the server, you trust your friends, and everything
shared is meant for the invited circle." The architecture should not block
stronger models later (self-hosting, encryption, collective key control) - the
expansion options are tracked in open-questions.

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
