# Stories

Status: draft (record flow updated for D17/D18)

24-hour media posts, like Snapchat/Instagram stories, each in their author's
own personal `space.chatmo.community` space (D17) - friends read them through
the author's space, and comment on them (D18).

## The honest limitation

atproto has no native ephemerality. A deleted record is a repo operation; the
PDS, sync services and app indexes may keep copies. Expiry is therefore
app-level: clients stop showing a story, and the app deletes it best-effort.

Because stories live in spaces, they are never broadcast to the public network
- the only copies are ones inside the infrastructure of the space owner and
their friends.

## Record shape

The story lexicon follows D14: a plaintext envelope (`image`, `createdAt`,
`expiresAt` - what expiry filtering and blob pinning need) plus an opaque
`payload` string for the caption.

```json
{
  "lexicon": 1,
  "id": "space.chatmo.story",
  "defs": { "main": { "type": "record", "key": "tid", "record": {
    "type": "object",
    "required": ["image", "createdAt", "expiresAt", "payload"],
    "properties": {
      "image":     { "type": "blob", "accept": ["image/jpeg", "image/png", "image/webp", "application/octet-stream"], "maxSize": 10485760 },
      "createdAt": { "type": "string", "format": "datetime" },
      "expiresAt": { "type": "string", "format": "datetime" },
      "payload":   { "type": "string", "maxLength": 6000 }
    }
  }}}
}
```

Unencrypted `payload` is `{ "v": 1, "text": "..." }` - `text` up to 200
graphemes / 2000 bytes; a caption-less story carries `{ "v": 1 }`. Full shapes,
limits and the deferred encryption outline: [decisions/records.md](decisions/records.md) (D14).

Precedent: `blue.flashes.story.post` (image blob + `expiresInMinutes`, default
1440).

## Flow

1. Post: upload the blob to the member's PDS, then `space.create` the story in
   their own personal space.
2. Read: list the member's story repo, keep `expiresAt > now`, `getBlob` the
   images. A viewer sees their own stories plus their accepted mutuals'.
3. Expire: filter on read; the web BFF also runs a bounded, non-overlapping
   best-effort sweep of active signed-in subjects (by default every 30 minutes)
   to delete their expired own stories and comments. Opportunistic cleanup on
   view remains, so records are still filtered immediately even if a sweep or
   PDS operation fails.
4. Moderate: still open - there is no community authority to write a
   `!takedown` label; each account moderates only its own space.

## UI

- The story ring and viewer live on `/stories`; the signed-in viewer's own
  stories and their friends' stories appear side by side.
- Tap through; mark as viewed locally.
- Friends comment on a story (D18: `storyComment` records written into the
  owner's space from the commenter's repo); comments are hidden when the story
  expires or the commenter is no longer a mutual.
- A story is a record, so other admitted apps see the same ones - the format
  is the author's, not the web app's.

## Open

- Video stories (blob type + transcoding).
- Replies: settled by D18 - comments are `storyComment` records, not posts.
- Where stories live: settled by D17 - each account's own personal space; the
  old "own modality space vs shared main space" question is moot.
