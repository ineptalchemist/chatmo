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

- Stories at `/stories`, the signed-in home: a rail of your friends' current
  stories (one large image card per person, your own story first as "your
  story", with the first card centered and following cards to the right), an
  expanded story carousel at `/stories?story=<repo>/<rkey>` (one full-width
  scroll-snap slide per active story, opening centered on the selected story;
  native swipe on mobile, clamped prev/next arrows on desktop), and a bottom
  dock with `gallery` (links to `/stories`), the camera button (opens the
  image-picker story form; JPEG/PNG/WebP only, no video) and `friends`. Each
  expanded slide has its own comments and comment bar (own story shows the
  disabled note). On desktop the expanded card is shadow-less with a compact
  bottom-right comments panel (first four comments visible, the rest scroll
  inside the panel); mobile keeps comments below the card with the same cap
  (D25). The screen follows the v1.7 mobile / v1.8 desktop v2 visual
  design (`docs/design.md`, `docs/design-stories.md`); the old
  story-ring/compose layout has been removed.
- Friends at `/friends`: invite by handle or DID, accept/decline incoming
  invites, cancel outgoing ones, and unfriend (which immediately hides that
  person's stories and comments).
- The legacy shared-space surfaces (feed, posting, media, the members roster)
  are removed: `/feed`, `/post` and `/members` no longer exist, and the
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
