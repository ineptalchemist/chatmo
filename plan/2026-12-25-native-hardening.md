# 2026-12-25 - Native app hardening and stack decision (#93, D36)

Status: decision recorded in
[D36](../docs/decisions.md#d36---native-app-capacitor-android-first-in-repo-keystore-wrapped-secrets-on-device-handle-resolution-2026-12-25);
reference design in [docs/native.md](../docs/native.md). Implementation not
started yet; the existing spike lives outside the repo
(`/home/user/Projects/chatmo-native-spike`, Android tooling in
`/home/user/Projects/android-env`).

## Owner decisions (2026-12-25)

- Android first; the app lives in this repo under `native/` (a separate repo
  was considered; in-repo keeps lexicons, fixtures, payload codec and tokens
  atomic for a single maintainer and can be extracted later).
- Display name `chatmo`; applicationId/bundle id `space.chatmo`; callback
  scheme `space.chatmo:/callback`.
- Stack: Capacitor shell + first-party native plugins on the proven spike
  stack.
- Secret storage: Keystore-wrapped secret store for pending auth, session
  tokens and the DPoP key (v1). Owner asked whether hardware-bound DPoP is
  worth doing first; recommendation accepted: Keystore-wrapped at-rest
  protection closes the spike's gaps, and hardware-bound non-exportable DPoP
  signing is a documented upgrade path via the core OAuth client's `Key`
  abstraction if needed later.
- Handle resolution: on-device direct (HTTPS well-known, then DNS TXT) rather
  than a chatmo resolver; no `public.api.bsky.app` default.
- iOS is post-v1 and tracked in #102 (needs Apple Developer account and
  macOS/cloud signing).
- Cross-PDS probe (#94) is deferred by the owner until after v1 launch; v1 is
  verified on bsky.social only with the web BFF as fallback for other PDS
  hosts.

## Why this shape

The architecture-gate spike proved the full public-client flow on the API 37
emulator and the physical Galaxy S23 Ultra with Capacitor 9.2.1 and the
official TS SDKs (`@atproto/oauth-client`, `@atproto/lex`,
`@atproto/lex-space`), including space credential renewal. It also exposed
what blocks a shippable build: pending OAuth state in WebView IndexedDB did
not survive force-stop; tokens and DPoP key lived in IndexedDB; the debug
manifest allowed backups and logged the raw callback URL; handle resolution
leaked to `public.api.bsky.app`.

SDK observations (packages inspected in the spike, 2026-12-25):
`BrowserOAuthClient` hides the session/state stores and runtime and stores
CryptoKeyPairs in IndexedDB, so the production client should use the core
`@atproto/oauth-client` `OAuthClient` with custom native-backed stores and a
`RuntimeImplementation` whose `createKey` can later return a hardware-backed
`Key` subclass (`createJwt` signs through the native bridge).

## Implementation slices

1. **Native scaffold + secret store + durable pending auth** (first task):
   `native/` Capacitor/Vite TypeScript package; shared-contract imports;
   Keystore AES-GCM wrapping-key plugin + encrypted pending-auth/session/DPoP
   store; core `OAuthClient` wired to the native stores; pending-auth
   cold-start fix; basic sign-in/restore/sign-out self-test on the API 37
   emulator. No release signing or store submission yet.
2. **Release hardening + on-device resolver:** manifest/backup rules, no
   cleartext, WebView lockdown, log redaction, on-device well-known + DNS TXT
   resolver plugin, release build config.
3. **Release smoke + evidence:** non-debuggable build on emulator and physical
   S23, complete the verification checklist in `docs/native.md`, record
   evidence (no secrets), update docs/trust and close the #93 checklist.
4. **After #93:** #96 metadata/App Links (`space.chatmo`, signing cert);
   native feature slices; #97 account deletion/device wipe; #102 iOS.
   Invite XRPC lexicons can be published before #96.

## Evidence / open questions

- Release smoke logs will be recorded here (redacted) when slices land.
- Play Console app-name availability for "chatmo" still to check at listing
  time; package id `space.chatmo` is permanent once published.
- Native v1 feature scope (stories feed/comments/friends/profile beyond the
  hardened shell) needs its own slice plan after the shell lands.

## Sources

- [Architecture gate note](2026-12-25-architecture-gate.md), D33/D36 in
  [docs/decisions.md](../docs/decisions.md), [docs/native.md](../docs/native.md).
- AT Protocol OAuth https://atproto.com/specs/oauth and handle resolution
  https://atproto.com/specs/handle (checked 2026-12-25).
- `@atproto/oauth-client` 0.12.0 / `@atproto/jwk` 0.9.0 interfaces, inspected
  2026-12-25.
