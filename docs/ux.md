# UX

Status: sketch (updated for D17/D18: personal story spaces, mutuals, comments)

## Sign in

Like "Sign in with Google":

1. Visit the site (public landing page).
2. "Sign in with your Atmosphere account" - enter a handle.
3. Redirect to the member's own PDS; the consent screen lists the space scopes.
4. Approve, return to the app with an atproto OAuth session - and land on
   `/stories`, where the first load creates your personal space.

The account's host does not matter - bsky.social, Blacksky, Northsky behave the
same, because the handle resolves to that member's server.

## Inside

- Stories at `/stories`: a ring of your friends' current stories, links to
  your own active story, a compose form for a new 24-hour story, and comments
  on the selected story.
- Friends at `/friends`: invite by handle or DID, accept/decline incoming
  invites, cancel outgoing ones, and unfriend (which immediately hides that
  person's stories and comments).
- The legacy shared-space surfaces (feed, posting, media, the members roster)
  are retired: `/feed`, `/post` and `/members` redirect to `/stories`, and the
  stories MVP lists only stories and comments.

## What members do NOT get

- Their yapchat stories and comments do not appear in the Bluesky app or
  anywhere on the public network. Relays do not carry space data.
- No Bluesky notifications for yapchat activity; yapchat builds its own.
- No network-wide discovery of their content.

If the app ever republishes something publicly (say a "share to Bluesky"
button), that is an explicit, visible choice - not a side effect.

## Admin experience

Superseded by D17/D18: there is no community admin. Every account is the
authority of its own personal story space, and membership is the mutual-friend
relation managed through invitations - no allowlist or join requests.

## Empty states

No personal space yet, no active stories, an expired story, no mutuals - each
gets a deliberate screen rather than blank space.
