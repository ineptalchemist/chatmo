# Architecture

Status: sketch

## Shape

```
browser  (the yapchat web app: SvelteKit or similar)
   |  atproto OAuth (sign in with handle)
   v
member's PDS  (any: bsky.social, blacksky, northsky, ...)
   |  getDelegationToken
   v
space host  (the yapchat community authority's PDS, or a small host)
   |  authorizeSpaceSync -> 10-minute space credential
   v
the shared space  (reads and writes across members' repos)
```

## Pieces

| Piece | What | Who runs it |
|---|---|---|
| Web app | UI, OAuth client, credential cache, the view over the space | us |
| Space authority | The community account; decides admission (allowlist, requests) | community admin |
| Space host | Issues credentials, keeps the writer set | the authority's PDS, or a small host |
| Sync service (later) | Durable index and live stream via `jetstream-spaces` | optional |
| Chat (optional) | Existing `chat.bsky.convo` for messaging | Bluesky's chat service |

The first version needs **no sync service**: for a small community, list the
allowlist and read each member's repo on demand. Add `jetstream-spaces` when a
live feed and notifications matter.

## The view

The Bluesky AppView cannot show space content - it only indexes the public
network. The app's own view merges member repos by `createdAt`, builds reply
trees client-side, and renders. This is small: the SDK does the protocol work.

## Deployment

- One origin for the app: `client_id` and `redirect_uri` must share it, e.g.
  `https://club.example.com/oauth-client-metadata.json` and
  `https://club.example.com/oauth/callback`.
- A domain with TLS for the app. Development needs none:
  `http://localhost` is the sanctioned OAuth exception.
- If we later run our own PDS/space host, give it its own subdomain (group
  hosts want a wildcard for handles).
- Media storage is the main cost; records live on members' PDSes.

## Trust model

Members-only, unencrypted. To match a Mastodon instance's single-operator trust,
self-host the PDS/space host too. Otherwise the authority's host and each
member's PDS can read the content.
