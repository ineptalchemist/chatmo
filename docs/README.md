# Docs

The reference layer for chatmo. Start with concepts, then architecture and shape.

| Page | What's in it |
|---|---|
| [concepts.md](concepts.md) | The atproto data model: PDSes, spaces, groups, accounts |
| [architecture.md](architecture.md) | The system: web app (BFF), native direct clients (D33), personal spaces, sign-in, records, flows, trust, deployment |
| [friends.md](friends.md) | Friends: PDS-backed roster halves, mutual-rule contract, invite rendezvous, unfriend cleanup |
| [native.md](native.md) | Native Android app (D36): stack and repo layout, Keystore secret storage, pending auth, on-device handle resolution, hardening and release checks |
| [shape.md](shape.md) | The repository outline: modules, where a change goes, flows |
| [development.md](development.md) | Running the dev environment (the netns, the fixture, the e2e) |
| [testing.md](testing.md) | Test layers, CI mapping, property-test rules |
| [smoke-test.md](smoke-test.md) | Real-network smoke check: cloudflared quick tunnel, gates, runbook |
| [ux.md](ux.md) | What a member sees: sign-in, stories, the profile hub (friends, settings), nothing escaping to Bluesky |
| [design.md](design.md) | Visual direction: mood, palette, type, glass/dock/card treatment, light/dark, accessibility; token source `design/tokens.json` |
| [design-stories.md](design-stories.md) | The stories main screen spec: rail/expanded/dock geometry, states, routes, components (v1.7 mobile + v1.8 desktop v2) |
| [stories.md](stories.md) | 24-hour stories: record shape, expiry strategy |
| [trust.md](trust.md) | What chatmo can access, what it stores, and how to reduce user trust |
| [security.md](security.md) | Threat model, secret handling, audit and supply-chain policy |
| [decisions.md](decisions.md) | Settled v1 choices, each with a revisit trigger |
| [open-questions.md](open-questions.md) | Undecided things, with the options |
