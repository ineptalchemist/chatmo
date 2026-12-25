# 2026-12-25 - Native app hardening and stack decision (#93, D36)

Status: decision recorded in
[D36](../docs/decisions/native-and-friends.md#d36---native-app-capacitor-android-first-in-repo-keystore-wrapped-secrets-on-device-handle-resolution-2026-12-25);
reference design in [docs/native.md](../docs/native.md). **Slice 1 implemented
2026-12-25** in `native/` (scaffold, Keystore secret store plugin, durable
pending-auth/session stores, on-device resolver, manifest groundwork).
**Slice 2 implemented 2026-12-25** (stable native metadata/redirect hand-off,
App Links placeholder, env-driven release signing, full WebView navigation
lockdown, logging audit, native CI/audit/dependabot). Slice 3 (release smoke on
emulator/S23, logcat scan, live 8-scope consent) remains. The original spike
stays outside the repo (`/home/user/Projects/chatmo-native-spike`, Android
tooling in `/home/user/Projects/android-env`).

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

### Slice 1 progress (2026-12-25)

Delivered in `native/` (separate pnpm package, root web package/CI untouched):

- Capacitor 9.2.1 / Vite 8 / TypeScript shell with appId `space.chatmo`, appName
  `chatmo`, `webDir: dist`, `loggingBehavior: "none"`, `allowNavigation: []`,
  `cleartext: false`, `allowMixedContent: false`; committed generated project
  under `native/android/` (Gradle wrapper 9.8.2, AGP 9.4.1, minSdk 26,
  compile/target 37). Minimal auth-lifetime UI (status, metadata URL + handle
  sign-in, Check session, Restore, Sign out, Storage self-test, persistence
  probe). No production metadata route hard-coded.
- Keystore plugin `ChatmoSecretStore` (`SecretStorePlugin.kt`): AES-256-GCM
  under a non-exportable AndroidKeyStore 256-bit key (encrypt/decrypt, GCM,
  NoPadding, randomized encryption), random 12-byte IV per write, key name as
  AAD, hashed file name under `noBackupFilesDir/chatmo-secrets`, atomic
  temp+rename writes, `clear` wipes files and Keystore alias. JS wrapper fails
  closed with `SecretStoreError` and accepts an injected bridge for tests. Bug
  found during emulator verification: missing `@CapacitorPlugin(name =
  "ChatmoSecretStore")` annotation caused the bridge call to fail; fixed and
  re-verified.
- Core `@atproto/oauth-client` 0.12.0 `OAuthClient` with custom `StateStore`
  (encrypted pending-state blob, 10 min TTL pruning, durable before `authorize`
  resolves, corrupt records dropped) and `SessionStore` (encrypted session +
  DPoP JWK per DID, active DID pointer written after session). No IndexedDB for
  secrets. Sign-out revokes at the PDS best-effort and always clears local
  secret storage; corrupt/missing/unreadable blobs fail closed. DPoP key is a
  JS P-256 `JoseKey` wrapped by the secret store in v1; `DpopKeyCodec` /
  `createKey` is the hardware-bound signer seam.
- On-device handle resolver: handle syntax validation, HTTPS
  `/.well-known/atproto-did` (DID validated), fallback DoH JSON TXT
  `_atproto.<handle>` (`did=<did>`) with configurable endpoint (default
  Cloudflare), 5 s timeout, 2 KiB/64 KiB response caps, positive/negative cache
  TTL, malformed/conflicting answer rejection, no bsky/chatmo resolver.
- Manifest/release groundwork: `allowBackup=false`, `fullBackupContent=false`,
  `data_extraction_rules.xml` excluding all domains from cloud backup and device
  transfer, `network_security_config.xml` + `usesCleartextTraffic=false`,
  exact `space.chatmo` + `/callback` scheme filter, non-exported FileProvider,
  release build `debuggable false` with minify/shrinkResources, WebView
  debugging off for non-debuggable builds, file/content access and mixed
  content off, popups off.

Commands run (from the workspace, no secrets in output):

- `nix develop -c bash -lc 'cd native && pnpm test'` - 4 files, **39 passed**.
- `nix develop -c bash -lc 'cd native && pnpm build'` - `tsc --noEmit` + Vite
  build succeeded (271 modules, `dist/`).
- `nix develop -c bash -lc 'cd native && pnpm sync'` - copied web assets and
  registered `@capacitor/app` + `@capacitor/browser`.
- `nix develop /home/user/Projects/android-env -c bash -lc 'cd native/android
  && ./gradlew assembleDebug --console=plain'` - **BUILD SUCCESSFUL**, debug APK
  at `native/android/app/build/outputs/apk/debug/app-debug.apk`.
- API 37 emulator (`chatmo-api37`, headless): installed debug APK, tapped
  Storage self-test, then Write persistence probe. `Secret store: available
  (Keystore AES-GCM)`; `Persistence probe: secret present, pending state present
  (decrypted)`. `run-as` listing showed two ciphertext-only `.bin` files
  (415 B + 53 B, mode 0600) and grep found no plaintext probe value.
  `am force-stop space.chatmo` then relaunch: both entries still decrypt
  (`Persistence probe: secret present, pending state present (decrypted)`), two
  files remain. Emulator killed with `adb emu kill`.
- Root web checks unchanged and passing: `nix develop -c pnpm check` (0 errors),
  `nix develop -c pnpm test` (unit + protocol + node, 35 node tests shown, exit
  0).

Remaining for slice 2: release signing configuration and non-debuggable release
APK verification, full WebView navigation lockdown/navigation interception and
logcat audit, published `/native/client-metadata.json` + App Links (#96),
on-device fresh OAuth callback/refresh/sign-out smoke against a real PDS once
metadata is published, browser-side no-backup/file scan audit.

Open questions for slice 2:

- Which host/origin serves the production client metadata and App Links
  (assumed chatmo.space `/native/client-metadata.json` per D36/#96); whether
  the metadata needs a `client_uri`/terms/privacy URL set.
- Release keystore ownership/rotation and how the signing cert SHA-256 is fed
  to `assetlinks.json` without committing material.
- Whether to lock WebView navigation in native code (override URL loading to
  reject anything outside the app bundle origin) beyond Capacitor's
  `allowNavigation` list, and whether Custom Tabs should be restricted to
  known authorization hosts.
- Whether DoH TXT should also support RFC 8484 wire format / a native Android
  DNS helper instead of JSON DoH for broader provider compatibility.

### Slice 2 progress (2026-12-25)

Resolved / delivered:

- **Native metadata (#96):** web middleware serves
  `/native/client-metadata.json` (`src/server/native-metadata.ts`) from
  `CHATMO_ORIGIN` (production `https://chatmo.space`), public native client
  with redirects `space.chatmo:/callback` and `/native/callback`. Scopes are
  `BASE_SCOPES` (atproto + 3 blob + 12 space, shared with `SCOPE`) plus the 8
  invite `rpc` scopes driven by `INVITE_NSIDS` with
  `aud=did:web:chatmo.space%23chatmo` (24 tokens; only `inviteList` has been
  live-probed on bsky.social so far). Deterministic pretty JSON,
  `Cache-Control: public, max-age=300`, GET/HEAD (POST 405), no secret/jwks
  fields; `did.json` unchanged.
- **HTTPS redirect route:** `src/pages/native/callback.astro` reads only
  `code`/`state`/`iss`, builds an escaped `space.chatmo:/callback?...` URL and
  hands off via a nonce CSP inline script, with returning/not-installed
  fallback and manual link. `private, no-store`, `no-referrer`,
  `default-src 'none'` + nonce script/style only.
- **App Links placeholder:** `/.well-known/assetlinks.json`
  (`src/server/assetlinks.ts`) is driven by `CHATMO_ANDROID_SIGNING_SHA256`
  (comma-separated, colon/no-colon normalized uppercase colon form). Unset ->
  `[]`; invalid or mixed invalid -> `[]` fail closed without echo; valid -> one
  Digital Asset Links entry for `space.chatmo` /
  `delegate_permission/common.handle_all_urls`. Android manifest adds the
  `autoVerify="true"` https filter for `chatmo.space` pathPrefix
  `/native/callback`. No keystore/fingerprint literal in the repo.
- **Custom-scheme filter verified:** emulator `cmd package query-activities`
  resolves `space.chatmo:/callback?...` to `space.chatmo/.MainActivity`.
  Finding: with no host/authority Android ignores the `path` attribute (any
  path on `space.chatmo:/` matches; `host=""` matches nothing; `host="*"` only
  matches `space.chatmo://host/callback`). Kept the hostless scheme filter as in
  slice 1; `parseCallbackUrl` enforces exact empty-host `/callback` path. The
  https filter does enforce `pathPrefix` on the emulator; `pm get-app-links`
  reported `chatmo.space: none` as expected with the empty placeholder.
- **Release signing:** `native/android/app/build.gradle` configures release
  signing only when `CHATMO_RELEASE_KEYSTORE`, `..._KEYSTORE_PASSWORD`,
  `..._KEY_ALIAS`, `..._KEY_PASSWORD` are all set and the file exists;
  otherwise release stays unsigned without failing. `debuggable false`,
  minify/shrink kept. Debug and unsigned release builds both succeed.
- **WebView lockdown/log audit:** new `NavigationLockWebViewClient` installed
  by `MainActivity` allows only the app bundle origin (`bridge.getAppUrl()`,
  `https://localhost`) and consumes all external http(s)/custom-scheme
  navigations; existing WebSettings hardening and `allowNavigation: []`,
  cleartext/mixed-content off remain. Code audit: `loggingBehavior: "none"` in
  both config spots, no `console.*` in `native/src`, fixed error codes only
  in UI log, no Android `Log`/`System.out` in app classes, `appUrlOpen` only
  parsed. Slice 3 still does the device logcat/crash sweep.
- **Native CI/deps:** new `native` job in `ci.yml`; `native/pnpm-workspace.yaml`
  has `minimatch@<11.0.8` override and ignores `GHSA-mrhx-c7xc-m3w5` (review
  2027-03-17); lockfile regenerated; `security.yml` audits native too;
  Dependabot `/native` npm entry; docs (native/development/security/testing)
  and `.env.example` updated.

Commands run (workspace, no secrets in output):

- `nix develop -c bash -lc 'pnpm exec vitest run src/server/native-metadata.unit.test.ts src/server/assetlinks.unit.test.ts src/server/native-callback.unit.test.ts src/server/config.unit.test.ts src/server/well-known.unit.test.ts'` - **31 passed** (5 files).
- `nix develop -c bash -lc 'pnpm check'` - **0 errors** (2 pre-existing hints in scripts/local-pds.mjs).
- `nix develop -c bash -lc 'pnpm test'` - unit + protocol + node all passed (node **35 passed**).
- `nix develop -c bash -lc 'pnpm build'` - production server build succeeded; runtime probe with temp ES256 key/`CHATMO_ORIGIN=https://chatmo.space`: metadata 200 with expected body/`public, max-age=300`, POST 405; assetlinks unset `[]` and set returns normalized `space.chatmo` entry; `/native/callback?...` returns hand-off HTML with `private, no-store`, `no-referrer`, nonce CSP and drops extra params; `/.well-known/did.json` unchanged.
- `nix develop -c bash -lc 'cd native && pnpm install --frozen-lockfile'` - lockfile up to date; `pnpm test` - **5 files, 44 passed**; `pnpm build` - tsc + Vite build succeeded (271 modules); `pnpm sync` - copied `dist` and registered `@capacitor/app`/`@capacitor/browser`; `pnpm audit --prod` - **passes (1 held high zod ignored per policy)**.
- `nix develop /home/user/Projects/android-env -c bash -lc 'cd native/android && ./gradlew assembleDebug assembleRelease --console=plain'` - **BUILD SUCCESSFUL**; debug APK `native/android/app/build/outputs/apk/debug/app-debug.apk`, unsigned release APK `native/android/app/build/outputs/apk/release/app-release-unsigned.apk`; merged release manifest has both intent filters.
- API 37 emulator: installed debug APK; `query-activities` resolves `space.chatmo:/callback?code=test&state=s` to `space.chatmo/.MainActivity` (and https `/native/callback` to our activity, not other paths). `pm get-app-links space.chatmo` shows `chatmo.space: none` (empty placeholder until release cert is set). Leftover `space.chatmo.spike` from the old spike was uninstalled on the emulator to remove ambiguity. With 4 GB emulator RAM, `am start -n space.chatmo/.MainActivity` launched the debug APK to `ResumedActivity` (`pid` alive, no FATAL/AndroidRuntime crash); logcat showed only the non-secret Capacitor startup line and no callback URL/code/token lines (device logcat sweep on a signed release remains slice 3).

Decisions / deviations:

- Metadata `client_id`/`client_uri`/redirect host derive from `CHATMO_ORIGIN`
  (production yields the exact `https://chatmo.space/...` document) so local
  dev/live builds stay coherent; canonical remote is fixed by production env.
- `assetlinks.json` fails closed to `[]` on any malformed configured
  fingerprint rather than publishing a partial list; it never echoes input.
- No Apple AASA file (deferred to #102, no Apple team id invented).
- `docs/testing.md` CI table got one added row; if another D37 task edits the
  same table, keep both rows (minor merge conflict possible).
- HTML callback page-style scoped CSS only, no third-party scripts/assets.

Remaining for slice 3: signed release APK build with owner keystore (owner
step documented), emulator/S23 smoke of OAuth callback with the published
metadata (including consent for all 8 invite `rpc` scopes), force-stop
pending-auth/refresh/space-credential/friend-flow checks, browser-side backup
file scan, and device logcat/crash sweep of callback URLs/codes/tokens; close
the #93 checklist and record redacted evidence.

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
