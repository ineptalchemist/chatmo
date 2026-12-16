# UX

Status: sketch

## Sign in

Like "Sign in with Google":

1. Visit the site (public landing page, or the browsable part of a public space).
2. "Sign in with your Atmosphere account" - enter a handle.
3. Redirect to the member's own PDS; the consent screen lists the space scopes.
4. Approve, return to the app with an atproto OAuth session.

The account's host does not matter - bsky.social, Blacksky, Northsky behave the
same, because the handle resolves to that member's server.

## Inside

- A local feed of everything in the space (members' posts merged).
- Posting, replies, media.
- Stories: a ring of current stories at the top, tap to advance.
- Members list and (for admins) join requests.
- Messaging, if enabled - reusing the existing chat service.

## What members do NOT get

- Their yapchat posts do not appear in the Bluesky app or anywhere on the public
  network. Relays do not carry space data.
- No Bluesky notifications for community activity; yapchat builds its own.
- No network-wide discovery of the community's content.

If the app ever republishes something publicly (say a "share to Bluesky"
button), that is an explicit, visible choice - not a side effect.

## Admin experience

- Create the space once (personal or community authority account).
- Approve join requests or maintain an allowlist.
- Moderate: `!takedown` labels inside the space, or remove a writer.

## Empty states

New space with no posts, a member not yet admitted, an expired story - each
gets a deliberate screen rather than blank space.
