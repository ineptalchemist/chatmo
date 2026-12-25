# Docs

The reference layer for chatmo. Start with concepts, then architecture and shape.

| Page | What's in it |
|---|---|
| [concepts.md](concepts.md) | The atproto data model: PDSes, spaces, groups, accounts |
| [architecture.md](architecture.md) | The system: web app (BFF), native direct clients (D33), personal spaces, sign-in, records, flows, trust, deployment |
| [friends.md](friends.md) | Friends: PDS-backed roster halves, mutual-rule contract, invite rendezvous, unfriend cleanup |
| [messages.md](messages.md) | Direct messages (D39): per-author direct space outboxes, message records, inbox probes, unfriend revocation |
| [native.md](native.md) | Native Android app (D36, D38): stack and repo layout, Keystore secret storage, pending auth, on-device handle resolution, hardening and release checks, feature architecture |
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
| [decisions.md](decisions.md) | Index of settled v1 choices (D# | summary | status | revisit trigger | link) |
| [decisions/foundations.md](decisions/foundations.md) | Decisions: platform, trust and naming (D1–D13, D16, D29) |
| [decisions/records.md](decisions/records.md) | Decisions: record shapes, feed contracts and story posting (D14, D15, D18, D32) |
| [decisions/story-screens.md](decisions/story-screens.md) | Decisions: personal story spaces and presentation architecture (D17, D20, D30, D31, D35, D37) |
| [decisions/visual-design.md](decisions/visual-design.md) | Decisions: visual direction, typography and screen design (D19, D21–D28) |
| [decisions/native-and-friends.md](decisions/native-and-friends.md) | Decisions: native clients and PDS-backed friends (D33, D34, D36, D38) |
| [decisions/messages.md](decisions/messages.md) | Decisions: direct messages (D39) |
| [open-questions.md](open-questions.md) | Undecided things, with the options |
