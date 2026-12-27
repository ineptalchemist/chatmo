# Plan

Working notes from design sessions, newest first.

- [`2026-12-26-web-responsiveness.md`](2026-12-26-web-responsiveness.md) -
  worker-reference plan for #154 and follow-on optimization: browser/server
  timing harness, request deduplication, bounded parallelism, reconciliation
  policy, visible pending/optimistic UI, and the closed Slice 6 Option 1
  architecture decision.
- [`2026-12-26-compose-message.md`](2026-12-26-compose-message.md) -
  D43 compose-message from the `/messages` tab: inbox centre compose pencil
  (foam → iris), recipient popover (threads first, then mutuals by name),
  `/messages/<did>?compose=1` composer handoff, empty/no-mutuals CTAs and the
  persisted `<nav class="dock">`-only restructure (page-owned popovers);
  implementation slice checklist, previews/baselines and risks.
- [`2026-12-26-profile-home-builder.md`](2026-12-26-profile-home-builder.md) -
  D42 profile/home builder: `space.chatmo.home` record, payload v1, chatmo
  theme only, `/home/<actor>` view + `/profile/home` builder, profile editing
  and chatmo-first precedence; slices #139-#143, roadmap #144-#146.
 Unlike `docs/`, these carry
the status of unfinished work and may go stale.

- [`2026-12-26-persistent-shell.md`](2026-12-26-persistent-shell.md) -
  persistent shell research from #136, decided as D41 (2026-12-26): Astro
  ClientRouter + `transition:persist` on the shared dock (then top bar),
  `prefetch: false`, `data-astro-reload` guardrails, swap-aware scripts and
  inner-scroll memory; slices S0-S4 pending, open questions resolved in D41.
- [`2026-12-26-main-menu-dock.md`](2026-12-26-main-menu-dock.md) -
  D40 `/stories` main-menu dock: tab bar on `/stories` + `/messages` inbox,
  camera chooser popover, rem/fluid units, no hint copy; design settled,
  implementation slice pending.
- [`2026-12-26-light-audit.md`](2026-12-26-light-audit.md) -
  Light audit with two GLM flash read-only agents (web perimeter + D39/space data
  and logging): verified low/note findings, #125/#126 follow-ups and the docs
  fixes.
- [`2026-12-26-spaces-write-access.md`](2026-12-26-spaces-write-access.md) -
  Spaces research after the D39 smoke: write access is a host writer-set/tracking
  control, not a local write gate; spec/PDS evidence, what chatmo controls and the
  docs correction.
- [`2026-12-26-d39-live-smoke.md`](2026-12-26-d39-live-smoke.md) -
  D39 direct-message live two-account smoke on production: outbox/skey,
  read-only membership, computed-URI read, delete/inbox/timings, unfriend
  revocation timing and the full-access PDS write observation.
- [`2026-12-25-direct-messages.md`](2026-12-25-direct-messages.md) -
  D39 direct messages v1 design: per-author `space.chatmo.direct` outboxes,
  `space.chatmo.message` records, inbox probes, unfriend revocation timing,
  architect review corrections and issues #113-#117.
- [`2026-12-25-native-v1.md`](2026-12-25-native-v1.md) -
  D38 native v1 feature architecture: shared pure contracts in `shared/`,
  the direct PDS/space data layer (credentials, stories/comments, D34
  friends, rendezvous invites), plain-TS screens, slices A-G and tests.
- [`2026-12-25-native-hardening.md`](2026-12-25-native-hardening.md) -
  D36 native app design: Capacitor Android-first in-repo, Keystore-wrapped
  secrets and durable pending auth, on-device handle resolution, release
  hardening/verification and the #93 slice plan.
- [`2026-12-25-friend-state-design.md`](2026-12-25-friend-state-design.md) -
  draft design for #89/#95: PDS-backed friend halves, thin invite rendezvous
  (service-auth/link tokens), mutual-rule contract, web BFF migration and
  implementation slices; awaiting owner answers.
- [`2026-12-25-architecture-gate.md`](2026-12-25-architecture-gate.md) -
  D33 architecture gate: public-client direct PDS/space spike on emulator + S23,
  evidence/limits, thin-server roles, mutual rule contract and follow-up issues.
- [`2026-12-24-story-submission-idempotency.md`](2026-12-24-story-submission-idempotency.md) -
  D32 duplicate story-post fix: per-composer submission id used as record rkey
  with replay/race idempotency, composer submit lock, docs/tests and #92
  deletion follow-up.
- [`2026-12-24-expanded-story-redesign.md`](2026-12-24-expanded-story-redesign.md) -
  issue #91 (D18): mobile expanded near-full-height photo detent, floating
  close/pill/chat handle/bar, 72% story-chat sheet with grouping gestures and
  no-JS fallback, desktop chat-panel echo/AA, verified geometry/tests and
  remaining CI-baseline/real-device caveats.
- [`2026-12-24-mobile-polish-verification.md`](2026-12-24-mobile-polish-verification.md) -
  mobile-native slice 5 (#85): touch/hover/selection polish, composer hints,
  responsive matrix verified across routes/sizes, breakpoint audit and
  remaining real-device iPhone/Android caveats.
- [`2026-12-23-test-harness.md`](2026-12-23-test-harness.md) - fixture tier
  (protocol + e2e two-account flows) and on-demand `pnpm live:check` with saved
  account states; what was verified and what remains.
- [`2026-12-23-first-live-run.md`](2026-12-23-first-live-run.md) - first
  real-PDS run at chatmo.space: sign-in and personal-space stories worked;
  mutuals/comments pending.
- [`2026-12-22-chatmo-rename.md`](2026-12-22-chatmo-rename.md) - the staged
  yapchat -> chatmo rename (D29): S0-S4 done, S5 repo prep done and awaiting
  the owner's publisher account and DNS.
- [`2026-12-21-production-hosting-and-costs.md`](2026-12-21-production-hosting-and-costs.md) - hypothetical
  production hosting shape, responsibilities and rough running costs.
- [`2026-12-16-app-skeleton.md`](2026-12-16-app-skeleton.md) - done: the spike
  became the app skeleton, with what was verified and the known gaps.
- [`2026-12-16-client-spike.md`](2026-12-16-client-spike.md) - the Astro-first
  confidential-client spike: checklist, what it decides.
- [`2026-12-16-initial-sketch.md`](2026-12-16-initial-sketch.md) - the first
  research and design session that produced `docs/`.
