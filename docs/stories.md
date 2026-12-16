# Stories

Status: draft

24-hour media posts, like Snapchat/Instagram stories, inside the yapchat space.

## The honest limitation

atproto has no native ephemerality. A deleted record is a repo operation; the
PDS, sync services and app indexes may keep copies. Expiry is therefore
app-level: clients stop showing a story, and the app deletes it best-effort.

Because stories live in a space, they are never broadcast to the public network
- the only copies are ones inside the community's infrastructure.

## Lexicon sketch

```json
{
  "lexicon": 1,
  "id": "com.yapchat.story",
  "defs": { "main": { "type": "record", "key": "tid", "record": {
    "type": "object",
    "required": ["image", "createdAt", "expiresAt"],
    "properties": {
      "image":     { "type": "blob", "accept": ["image/jpeg", "image/png", "image/webp"], "maxSize": 10485760 },
      "text":      { "type": "string", "maxLength": 2000 },
      "createdAt": { "type": "string", "format": "datetime" },
      "expiresAt": { "type": "string", "format": "datetime" }
    }
  }}}
}
```

Precedent: `blue.flashes.story.post` (image blob + `expiresInMinutes`, default
1440).

## Flow

1. Post: upload the blob to the member's PDS, then `space.create` the story.
2. Read: list member repos, keep `expiresAt > now`, `getBlob` the images.
3. Expire: filter on the client; a scheduled job deletes expired records with
   the author's session when available, else leaves them and keeps filtering.
4. Moderate: the authority may write a `!takedown` label to remove a story from
   the space regardless of who wrote it.

## UI

- A ring of active stories at the top of the app.
- Tap through; mark as viewed locally.
- A story is a record, so other admitted apps see the same ones - the format is
  the community's, not the web app's.

## Open

- Video stories (blob type + transcoding).
- Story replies (a post referencing the story URI?).
- Whether stories live in their own modality space or the main space.
