# 2026-12-16 - app skeleton

Status: done

## What was built

The spike (a throwaway Astro project) became the yapchat app skeleton:

```
src/server/   config, oauth (confidential client), stores, lexicons, space
src/pages/    index, feed, post, stories, members, login, oauth/callback,
              client-metadata.json, jwks.json, dev/create-space
scripts/      local-pds.mjs (PDS+PLC fixture), e2e-signin.mjs (Playwright)
```

## Verified

`astro check`: 0 errors. A headless-browser e2e against a local PDS passed:
sign in through the PDS consent screen (space scopes shown), create the
community space, write a post, read it back on the feed, post a story with a
blob and see its 24h expiry.

## Known gaps

- Sessions and OAuth state are in memory (lost on restart); persist them before
  anyone real uses it.
- The space type's Lexicon is not resolvable (the domain is not owned yet), so
  the app uses wildcard/collection scopes.
- Stories are filtered by expiry and not deleted; no scheduler yet.
- The allowlist is not enforced yet - any signed-in account can write to the
  space if the space admits them (memberspace policy decides).
- No styling beyond plain HTML.
