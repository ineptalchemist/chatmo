# 2026-12-16 - initial sketch

Status: open

## What was done

- Researched atproto Spaces (public beta 2026-12-01) and Atmosphere Groups (beta).
- Settled the v1 shape in `docs/decisions.md`: subdomain layout, a memberspace
  under a dedicated community account, space-record messaging, polling sync,
  allowlist admission, authority-only moderation, `com.yapchat.*` lexicons, a
  confidential (BFF) OAuth client, and a community trust model that can expand.
- Sketched messaging (space records), media (blobs), stories (app-level expiry).
- Created this repository and wrote `docs/`.

## What is next

- Spike: confidential-client sign-in + space credential exchange in Astro and in
  SvelteKit (the machine already has an Astro dev environment).
- Choose the trust-model scope for v1 (docs/open-questions.md Q10).
- Define the first lexicons (post, story, member, community space type).
