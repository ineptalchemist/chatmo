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
