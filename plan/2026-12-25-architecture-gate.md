# 2026-12-25 - Architecture gate: direct native clients and a thin server

Status: working note, superseded in part (2026-12-26): the native app is now
built in `native/` (D38 slices A-G) and live-verified on the emulator and S23
(`docs/native.md`); the web app still implements the D9 confidential-client
BFF. The settled choice is D33 in
[`docs/decisions/native-and-friends.md`](../docs/decisions/native-and-friends.md).
This note keeps the original gate record: what it proved, what it did not, and
the follow-ups.

## What was tested

Two throwaway spikes outside the repository (raw evidence in
`/home/user/Projects/chatmo-spike/RESULTS.md`; native shell in
`/home/user/Projects/chatmo-native-spike`; Android tooling in
`/home/user/Projects/android-env`):

- **Stage 1 - public loopback client (2026-12-24, bsky.social).** Fresh
  throwaway accounts, a public client with no keyset
  (`token_endpoint_auth_method=none`, PKCE + DPoP; loopback development
  client_id) and the official SDKs. The grant contained all 18 requested
  scopes (`atproto`, `blob:image/jpeg|png|webp`, and the 14
  `space:space.chatmo.community` grants) with `authority=self` rewritten to
  the account DID. PAR, refresh rotation, space creation, delegation-token ->
  space-credential exchange, blob upload, story create/read, media fetch,
  mutual comments both ways, non-member/removed-member denials, blob MIME
  scope rejection and post-sign-out revoke failure all passed.
- **Stage 2 - Capacitor 9.2.1 Android shell (2026-12-25).** Vite shell using
  `@atproto/oauth-client-browser` 0.6.2, `@atproto/lex` 0.8.4 and
  `@atproto/lex-space` 0.1.3, with public metadata temporarily hosted under
  chatmo.space and redirect `space.chatmo:/callback`. On the API 37 emulator
  and a physical Galaxy S23 Ultra (SM-S918U, Android 16) all seven self-test
  steps passed: session (200, 18 scopes), forced refresh, own space,
  9561-byte PNG upload, story create/read, media fetch with matching sha256.
  Brave Custom Tabs returned to the app via the custom scheme on the S23;
  session restore survived force-stop on both devices; sign-out revoked the
  grant.

## Extra probes on the S23 Ultra

- **Space-credential renewal - pass.** With one persistent SpaceClient /
  credential provider per session and a 600 s credential lifetime, after
  `renewAt` (60 s margin) the same process logged `renew:true`,
  `hadCredential:true`, `credentialNeedsRenewal:true`, minted a new
  credential, passed all operations and created a new story - no re-auth.
- **Pending-auth cold start after force-stop - fail.** The callback
  cold-started the app after force-stop and `initCallback` threw
  `Unknown authorization session <state>`: pending OAuth state in WebView
  IndexedDB did not survive the abrupt kill. Normal callback and session
  restore across force-stop both worked.
- **Debug-build audit - hardening needed.** Manifest had
  `allowBackup=true` with no backup rules; the debug Capacitor bridge logged
  the raw `appUrlOpen` callback URL (including the auth code); the debug APK
  was debuggable; tokens and DPoP key lived in WebView IndexedDB, not
  Keystore. `@atproto/oauth-client-browser` resolved handles via
  `https://public.api.bsky.app` (leaks handles/IPs to Bluesky).

## Limits / not tested

- Cross-PDS: no non-bsky account; Blacksky rsky uses DPoP transport and
  documents HTTP Message Signatures/`cnf.kid` separately (#94).
- CORS: bsky.social PDS returned `access-control-allow-origin: *` and
  reflected authorization/DPoP headers; other PDS hosts are untested.
- Public-client refresh/session maximum lifetime (spec <= 2 weeks) and
  long-run rotation were not observed to expiry.
- DPoP nonce rotation was handled by the SDK, not individually instrumented.
- No iOS build or real-device iOS testing (needs macOS/cloud signing).

## Findings that shape the architecture

- A public client receives every space + image blob scope on bsky.social and
  can drive the full member flow without a server secret or token.
- The space host enforces **per-space** access only: with one-sided
  membership, B could read and comment in A's space while A could not read
  B's. Mutual-only is a client/reader rule (#95).
- The device must own durable pending-auth and token storage (Keystore /
  Keychain), not WebView IndexedDB; pending auth must survive process death.

## Decision

D33: native clients are direct public OAuth clients with device-held
credentials; the web app stays on the confidential-client BFF as a hybrid
bridge; the server keeps only thin helper roles (public client metadata /
App Links, invite rendezvous/mailbox, later content-blind push relay, web BFF,
lexicon authority). See `docs/decisions.md` D33 for the full bullet list,
trust boundaries and migration order.

## Follow-ups

- #32 publish `space.chatmo.*` lexicons and narrow scopes — **done
  2026-12-25**: published from `chatmo.bsky.social`
  (`did:plc:yykl2qldpspy4hcqzaif4jdb`), `_lexicon.chatmo.space` TXT set, seven
  schemas resolve; read/manage grants omit `collection=*`, dormant
  post/media grants removed, scope coverage handles expanded tokens and
  re-consents old wildcard tokens
  ([chatmo-rename plan](2026-12-22-chatmo-rename.md)).
- #89 design PDS-backed friend/invite state, handshake races and invite
  discovery/rendezvous (priority raised to P1-next).
- #93 native hardening and stack decision (Keystore/durable auth state,
  backups off, log redaction, resolver, release smoke, stack/iOS path).
- #94 cross-PDS public-client probe (Blacksky/Northsky/self-hosted).
- #95 shared mutual-rule contract and conformance fixtures.
- #96 stable native client metadata and App Links/Universal Links.
- #97 account deletion for app stores and direct-native lifecycle.
- #77 invite links are now also the native discovery path; #86/#87 remain
  web-BFF concerns; #78 expiry cleanup gains client-side cleanup; #75/#79
  update server/legal scope; #69 handshake rules move into #89; #68 comment
  loading gets native lazy loading.
- #92 story deletion stays open (owner-only record delete + cleanup).

## Cleanup state (verified 2026-12-25 01:23Z)

Both temporary metadata URLs return 404 after `fe5d9773`; test grants were
revoked; the S23 app was uninstalled; the emulator was stopped; test
stories/comments expire naturally. No keys, tokens, auth codes or callback
URLs belong in the repo.

## Sources

- AT Protocol OAuth: https://atproto.com/specs/oauth (checked 2026-12-25).
- AT Protocol Spaces: https://atproto.com/specs/space and
  https://atproto.com/guides/spaces (checked 2026-12-25).
- @atproto/lex-space, @atproto/oauth-client-browser (SDK packages used in the
  spikes; checked 2026-12-25).
