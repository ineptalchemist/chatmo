# Settings extension procedure

Status: settled

`/settings` is the authenticated entry point for app settings. This document is the contributor procedure for adding one real setting without turning the route, view model or Astro component into an authorization or domain boundary.

## Contract

`src/server/views/settings-view.ts` owns the settings registry. Every entry has a stable, safe lowercase-hyphen `id`, trimmed non-empty `title` and `summary`, and a discriminated state:

- `reserved`: metadata for an extension point whose subroute does not exist yet. Reserved entries are not rendered as controls, links or visible metadata.
- `ready`: an actionable entry with an `href` exactly equal to `/settings/<id>`. The builder rejects unsafe or duplicate ids, unsafe text, and any external, relative, cross-id or decorated href.

`buildSettingsView` freezes the view and its entries, preserves registry order within the ready and reserved lists, and returns `empty` while no ready entry exists. `SETTINGS_SECTIONS` keeps account deletion reserved and promotes `sessions` to ready at `/settings/sessions`; reserved metadata stays non-rendered. `/settings` has no incoming global link.

`SettingsFramework.astro` consumes only the validated model. An empty view renders the existing sentence. A ready view renders its ready list as semantic links with title and summary. Reserved metadata never reaches the framework output.

## Add a setting

1. Start from the owning issue and name the domain layer that owns the behavior. Account/session UI, persistence, PDS writes and session behavior must not be inferred from a visual request.
2. Add `src/pages/settings/<id>.astro` for the authenticated HTTP boundary. Use `src/server/views/settings-<id>-view.ts` for a pure render model and a focused `Settings<Feature>.astro` component for presentation. Keep domain data, authorization and mutations out of the Astro component; keep domain operations in the existing server, native or session module that owns them, not in the view model.
3. Keep the registry entry `reserved` while the subroute is incomplete. Promote it to `ready` only when `src/pages/settings/<id>.astro` exists and the feature's route contract is tested. Use `settingsHref(id)` or the equivalent exact route.
4. Do not request scopes, PDS records, storage or persistence unless the owning setting actually requires them. A setting-specific need is a protocol/domain decision, not a framework default.
5. Update `docs/shape.md` with the route/view/component contract and `docs/ux.md` plus the relevant design document with the member-visible behavior and states. Update the owning decision if the setting changes a settled boundary.
6. An incoming link from `/profile`, `AppTopBar`, the dock, dev navigation or any other global entry point is a separate approval. Do not add it unless the owning issue explicitly grants that navigation change.

## Sessions example

`sessions` demonstrates the complete route: `src/pages/settings/sessions.astro` resolves the viewer, parses native GET/POST input, calls `src/server/session-management.ts`, and passes `src/server/views/settings-sessions-view.ts` safe summaries to `SettingsSessions.astro`. The route lists active web `app_session` rows, not OAuth JSON or native device credentials; it never sends the stored hash or raw `sid`. Each row shows only UTC created, last-used and expiry timestamps—no IP, user agent, device name or custom label. The component offers DID-scoped revoke for non-current rows and a required confirmation checkbox for sign-out-everywhere. The 30-day absolute expiry remains; idle expiry and device metadata are not implied by this setting.

## Authentication and mutations

Read-only settings still resolve the authenticated viewer at the server route and redirect signed-out requests consistently with `/settings`. Method handling is explicit.

For POST or any mutation, the route must:

1. resolve the authenticated DID from the server session;
2. authorize the exact object or action server-side, using the domain's ownership rules;
3. validate all input at the HTTP boundary before calling the operation;
4. perform one explicit domain action in the owning module;
5. map failures to fixed, friendly errors without exposing raw upstream errors, secrets, tokens, cookies or credential material in HTML or logs.

Do not perform auth, session, PDS or persistence work in an Astro component or page-level rendering expression. Destructive settings require an explicit confirmation and tests for partial failure and cleanup semantics, including what remains changed when a later operation fails.

## Test and documentation matrix

At minimum, each setting updates the tests at the boundary that can catch its failure:

- pure view-model tests for state, validation, ordering and error mapping;
- route tests for authorization, signed-out behavior and allowed methods;
- protocol tests when PDS or space records are read, written or deleted;
- end-to-end coverage when a member-visible flow changes;
- rendered-component or route output tests proving reserved metadata is not exposed and ready links are exact.

Update the route/view/component contracts in `docs/shape.md`, the user journey in `docs/ux.md`, and the applicable file under `docs/design/`. Add a new design file rather than burying an unrelated setting's visual design in this procedure.

## Worker brief acceptance checklist

A worker brief is ready when it names the owning issue and domain layer, the setting `id`, current reserved entry (if any), subroute, view, focused component, required methods, authorization rule, validation and error states, domain operation owner, confirmation/cleanup requirements, protocol or storage impact, exact tests, docs to update, and approved incoming navigation. Acceptance means the subroute works, the registry promotion is validated, reserved metadata remains hidden, and unrelated settings stay unchanged.

## Do not guess

Escalate instead of choosing when the brief does not settle:

- the domain owner or server/native/session module for the action;
- authorization, account ownership, or the affected object;
- destructive-action confirmation, rollback and partial-failure behavior;
- a new scope, PDS record, persistence requirement or migration;
- friendly error copy or how an upstream failure maps;
- a route name, page state or visual behavior not covered by design;
- an incoming link from `/profile`, AppTopBar, dock, dev navigation or another global entry point;
- whether a user-visible browser flow needs end-to-end or screenshot coverage.

Keep the entry reserved until the unresolved point is settled and the complete ready-route contract is testable.
