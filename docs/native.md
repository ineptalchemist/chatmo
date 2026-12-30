# Native app (Android v1)

Status: design settled in D36 (auth shell) and D38 (v1 feature architecture)
(2026-12-25). Slices 1-2 of #93/#96 landed in `native/` and the web app
(Android scaffold, Keystore secret store, durable OAuth state, on-device
handle resolver, stable native metadata and App Links, env-driven release
signing, full WebView navigation lockdown and logging audit). The owner
release keystore signs the release APK; production App Links serve its
fingerprint and verify on the emulator and the Galaxy S23 Ultra; the
auth-shell release smoke passed on both (2026-12-25) and #96 is closed.
Feature slices A-G (shared contracts, data layer, stories/comments,
friends/invites, screens, composer, profile hub, live two-account
verification) landed on main (2026-12-26); the plan is
[plan/2026-12-25-native-v1.md](../plan/2026-12-25-native-v1.md). iOS signing
is deferred to #102. The architecture context is D33
([decisions/native-and-friends.md](decisions/native-and-friends.md)) and the
shared mutual-rule contract is [friends.md](friends.md).

## Shape

- **Stack:** Capacitor shell + first-party native plugins on the spike stack
  (Capacitor 9, Vite, TypeScript, `@atproto/oauth-client`, `@atproto/lex`,
  `@atproto/lex-space`). Android first (minSdk 26, target 37 as spiked; confirm
  Play target at release time).
- **Location:** in-repo `native/` package with its own build and dependencies.
  It may import the shared pure contracts (lexicons, payload codec,
  `fixtures/mutual-rules.json`, design tokens) but never `src/server/`.
- **Identity:** display name `chatmo`; Android applicationId `space.chatmo`
  (permanent once published); callback scheme `space.chatmo:/callback`; OAuth
  `client_name` chatmo. The Android release keystore is held by the owner,
  never in the repo or CI.
- **v1 scope:** Android only, verified on bsky.social only. The cross-PDS
  public-client probe (#94) is deferred until after v1 launch; the web BFF
  stays the fallback for other PDS hosts. iOS is post-v1 (#102). Account
  deletion and device wipe are #97.

## Implementation status (slice 1, #93)

The package lives in [`native/`](../native/README.md) with its own lockfile and
does not touch the root web package.

- **Shell:** Capacitor 9.2.1, Vite 8 + TypeScript, `@atproto/oauth-client`
  0.12.0, `@atproto/lex` 0.8.4, `@atproto/lex-space` 0.1.3. `capacitor.config.json`
  sets appId `space.chatmo`, appName `chatmo`, webDir `dist`, `loggingBehavior:
  "none"`, no allowed navigation, no cleartext and no mixed content. The
  generated project is committed under `native/android/` (Gradle wrapper 9.8.2,
  AGP 9.4.1, minSdk 26, compile/target 37); build outputs, `.gradle`, `.kotlin`
  and `local.properties` are ignored.
- **Secret store:** `native/src/secret-store.ts` wraps the
  `ChatmoSecretStore` Capacitor plugin
  (`native/android/app/src/main/java/space/chatmo/secrets/SecretStorePlugin.kt`).
  The Kotlin side encrypts each value with AES-256-GCM (128-bit tag, random
  12-byte IV per write) under a non-exportable Android Keystore key
  (encrypt/decrypt purpose, GCM/NoPadding, 256-bit); the key name is GCM AAD and
  only a SHA-256 hash of it names the entry file under
  `noBackupFilesDir/chatmo-secrets`. Writes are temp-file + rename, reads verify
  the format header and tag, and `clear` deletes the directory contents and the
  Keystore alias. No plaintext/ciphertext/key material is logged or returned
  except the requested decrypted value; device errors fail closed (no
  plaintext or WebView-storage fallback).
- **Durable OAuth stores:** `native/src/oauth-store.ts` implements the core
  `StateStore` and `SessionStore` over the secret store. Pending state (state,
  issuer, PKCE verifier, DPoP key JWK, auth method, appState, creation time) is
  one encrypted blob; `set` must succeed before `authorize` returns the URL, so
  the record is durable before the Custom Tab opens. Pending records older than
  10 minutes are pruned, corrupt records/blobs are dropped, and unreadable
  entries fail closed. Sessions are one encrypted entry per DID plus an active
  DID pointer written after the session; corrupt or mismatched entries are
  removed. Sign-out revokes at the PDS (best effort) and then clears every
  secret entry even if revocation fails.
- **OAuth client:** `native/src/oauth-client.ts` builds the core `OAuthClient`
  with the custom stores and a `RuntimeImplementation` from
  `native/src/runtime.ts`. `authorize`/`callback` use the exact redirect
  `space.chatmo:/callback` and `responseMode: 'query'`. Client metadata is
  loaded from a configurable https metadata URL (its client_id) and checked to
  be a native public client with DPoP-bound tokens and the exact callback; the
  production metadata is published by the web app at
  `/native/client-metadata.json` (slice 2, #96).
  The DPoP key is still a JS P-256 `JoseKey` wrapped by the secret store in v1;
  `DpopKeyCodec`/`createKey` is the seam for the future hardware-bound signer.
- **Handle resolver:** `native/src/handle-resolver.ts` validates/normalizes AT
  Protocol handle syntax, tries `https://<handle>/.well-known/atproto-did`
  (validating the DID), then falls back to a DoH JSON TXT query for
  `_atproto.<handle>` (`did=<did>`). Default endpoint
  `https://cloudflare-dns.com/dns-query` (`VITE_CHATMO_DOH_ENDPOINT` overrides),
  5 s timeout, well-known body capped at 2 KiB and DoH body at 64 KiB, 5 min
  positive / 30 s negative cache, malformed/conflicting/oversized answers
  rejected. No `public.api.bsky.app` or chatmo resolver. Privacy: handle hosts
  see well-known requests and the DoH provider sees `_atproto.<handle>`
  queries; chatmo servers never see them.
- **Minimal UI:** `native/src/main.ts` is a status/auth-lifetime screen: session
  state, client metadata URL + handle sign-in, Check session, Restore, Sign out,
  Storage self-test, and a persistence probe (test secret + pending-state entry)
  used for the emulator force-stop check. Full stories/friends UI is later.
- **Tests:** `native/test/` has 44 Vitest tests covering the secret-store
  wrapper, pending/session store semantics across a simulated process restart
  (shared map), cold-start callback completion, session restore, sign-out wipe,
  corrupt/missing/failing blobs, both handle-resolution paths with timeouts,
  size limits and malformed answers, and the native hardening contract
  (`hardening.test.ts`: Capacitor config, manifest filters/backup/cleartext,
  WebView lockdown settings, release signing env vars and no console logging).

## Implementation status (slice 2, #96/#93)

- **Native client metadata:** `src/server/native-metadata.ts` builds the
  public metadata document served by middleware at
  `/native/client-metadata.json` (independent of the web BFF
  `/client-metadata.json`). `client_id` is `<CHATMO_ORIGIN>/native/client-metadata.json`,
  `client_name` `chatmo`, `client_uri` `<origin>`, `tos_uri` `<origin>/terms`,
  `policy_uri` `<origin>/privacy`, `application_type`
  `native`, `token_endpoint_auth_method` `none`, `dpop_bound_access_tokens`
  true, PKCE/authorization-code with refresh, redirect URIs
  `space.chatmo:/callback` and `<origin>/native/callback`, and a narrow scope
  string: the shared base scopes (`BASE_SCOPES`: `atproto` + 3 blob + 20 space)
  plus the 8 invite rendezvous permissions
  `rpc:space.chatmo.invite<Verb>?aud=did:web:chatmo.space%23chatmo` (driven by
  `INVITE_NSIDS` so strings cannot drift). The API 37 emulator sign-in on
  production metadata (bsky.social, 2026-12-25) granted all 24 scopes then
  listed (32 now with the five D39 direct-message grants and three D42 home
  grants), including all eight
  invite `rpc` permissions; live per-NSID use of them in
  the friend flow is verified in the D38 slices. The document is
  deterministic JSON with
  `Cache-Control: public, max-age=300`, `Access-Control-Allow-Origin: *` (public
  non-credentialed fetch from the native WebView), GET/HEAD only (405
  otherwise), and contains no secret/jwks fields; `did.json` behavior is
  unchanged.
- **HTTPS redirect hand-off:** `src/pages/native/callback.astro` serves the
  advertised `<origin>/native/callback`. It reads only `code`, `state` and
  `iss`, percent-encodes them into a `space.chatmo:/callback?...` link, and
  redirects via a nonce-restricted inline script with a "Returning to chatmo…"
  status and "make sure the app is installed" fallback (plus a manual open
  link). Headers: `Cache-Control: private, no-store`,
  `Referrer-Policy: no-referrer`, CSP `default-src 'none'` with only the nonce
  script/style; no third-party assets or logging.
- **App Links / assetlinks:** middleware serves `/.well-known/assetlinks.json`
  from `src/server/assetlinks.ts`. `CHATMO_ANDROID_SIGNING_SHA256` holds
  comma-separated release signing cert SHA-256 fingerprints (colon or no-colon
  accepted, normalized to uppercase colon form). Unset/empty returns the valid
  placeholder `[]`; any malformed configured value also fails closed to `[]`
  without echoing it. When set it emits one Digital Asset Links entry for
  package `space.chatmo` with `delegate_permission/common.handle_all_urls`.
  Cached `public, max-age=300`; GET/HEAD only. Production sets
  `CHATMO_ANDROID_SIGNING_SHA256` to the owner release certificate
  (2026-12-25) and serves the `space.chatmo` entry; device verification waits
  for the signed release APK. The manifest has an `autoVerify="true"` https
  filter for host `chatmo.space` path prefix `/native/callback` alongside the
  custom-scheme filter. iOS AASA is deferred to #102; no Apple team id is
  invented.
- **Custom-scheme filter check (2026-12-25, API 37 emulator):** the existing
  `<data android:scheme="space.chatmo" android:path="/callback" />` still
  resolves `space.chatmo:/callback?...` to `space.chatmo/.MainActivity`.
  Android ignores the `path` attribute when no host/authority is present (a
  hostless filter with a path matches any path; adding `host=""` matches
  nothing and `host="*"` only matches the `space.chatmo://host/callback` form),
  so the manifest keeps the hostless scheme filter and `parseCallbackUrl` in
  `native/src/oauth-client.ts` enforces the exact empty-host `/callback` path.
  The https filter does enforce `pathPrefix`; emulator query showed
  `space.chatmo/.MainActivity` for `https://chatmo.space/native/callback...`
  and not for other paths. A leftover `space.chatmo.spike` app on the dev
  emulator also claimed the scheme until uninstalled; that is a dev-emulator
  artifact, not a manifest issue.
- **Release signing config:** `native/android/app/build.gradle` reads
  `CHATMO_RELEASE_KEYSTORE`, `CHATMO_RELEASE_KEYSTORE_PASSWORD`,
  `CHATMO_RELEASE_KEY_ALIAS` and `CHATMO_RELEASE_KEY_PASSWORD` at build time.
  Only when all four are non-empty and the keystore file exists is the release
  `signingConfig` configured; otherwise the release build is unsigned and
  still succeeds (no committed key material, no failure on missing secrets).
  `debuggable false`, `minifyEnabled`/`shrinkResources` stay on.
- **WebView navigation lockdown:** `NavigationLockWebViewClient.java` replaces
  Capacitor's client in `MainActivity.hardenWebView`. Only the app bundle
  origin (`bridge.getAppUrl()`, `https://localhost` by default: scheme, host
  and effective port) may load in the WebView; every external http(s),
  custom-scheme, file or data navigation is consumed and never loaded/launched
  from the WebView. Capacitor's `allowNavigation: []`, cleartext/mixed-content
  off, file/content access off, popups/multiple windows off, geolocation off,
  safe browsing on and WebView debugging off for non-debuggable builds remain.
  OAuth continues to open in the system browser/Custom Tabs via
  `@capacitor/browser`.
- **Logging/callback audit (code level):** Capacitor config sets
  `loggingBehavior: "none"` (root and android) so bridge/plugin `Logger` calls
  are no-ops; `native/src` has no `console.*` calls and only logs fixed
  status/error codes to the on-screen status element (never callback URLs,
  auth codes, tokens, DPoP key or session JSON); `@capacitor/app`'s
  `appUrlOpen` payload is passed only to `parseCallbackUrl`/the callback
  handler and not logged; the Android `MainActivity`/navigation client and the
  Keystore plugin do not use `android.util.Log`/`System.out`. Slice 3 must
  confirm on a release build/device that logcat has no callback URL/code/token
  lines and that no crash dump carries them. Also keep `loggingBehavior: none`
  and avoid adding console logging of URL/query values.
- **Native CI and dependency hygiene:** `.github/workflows/ci.yml` has a fast
  `native` job (`pnpm --dir native install --frozen-lockfile`, `test`, `build`)
  with no Android SDK/Gradle. `native/pnpm-workspace.yaml` overrides
  `minimatch@<11.0.25` to `^11.0.31` and
  `@isaacs/nonrecursive-glob-match@<1.1.11` to `^1.1.14` and documents/ignores
  the zod `GHSA-mrhx-c7xc-m3w5` advisory (review by 2027-03-17); the lockfile
  is regenerated and `pnpm --dir native audit --prod` passes. `security.yml`
  now audits the native package too and Dependabot watches `/native` npm
  updates.

## Implementation status (slice E, D38)

- **Camera/gallery acquisition:** `@capacitor/camera` 9.0.2 was audited
  (2026-12-25) before use; the full merged-manifest/source audit result is
  below. `native/src/screens/image-picker.ts` wraps it behind `ImagePicker`
  (`pick('camera' | 'gallery') -> { bytes, mime, fileName? }`), lazily importing
  the plugin so Node/Vitest never loads native plugin code. It uses the v9
  `takePhoto`/`chooseFromGallery` calls (full quality, no gallery save, no
  editing, no metadata), fetches the Capacitor `webPath` to bytes with the
  base64 `thumbnail` as fallback, sniffs the MIME from the bytes (declared
  types are never trusted) and throws classified `ImagePickError`s
  (`cancelled`, `permission_denied`, `capture_failed`) without retaining raw
  plugin messages, paths or bytes.
- **Composer view model and popup:** `native/src/views/composer.ts` is the
  pure typed state machine (closed, picking, editing with validated photo,
  caption draft, submitting lock, success, classified errors: unsupported
  type, too large, permission denied, capture failed, offline, upload failed
  with retry). It uses the shared `image-type`, `media-limits` and story
  payload limits, mints one D32 `newStorySubmissionId` per composer open and
  reuses it across retries, and takes explicit `now`. The screen
  (`native/src/screens/composer-screen.ts`) is the D35 popup over the rail:
  4:3 preview object URL (revoked on replace/close), camera/gallery buttons,
  caption input with counter, `Post story`/`Cancel`, busy/error/success states,
  dialog ARIA, Escape/backdrop/Cancel close and focus restore. The dock
  (`app-shell.ts`) adds `gallery` and camera triggers; `AppController` adds a
  `composer` phase/overlay, ignores stale pick/submit results, locks double
  submits, closes the composer first on Android back, and refreshes the rail
  after success. `story-runtime.ts` exposes `createStory`/`StoryDataService`
  → `createOwnStory` over the same session-scoped credentials and blob
  uploader.
- **Tests:** `views-composer.test.ts` (all states, shared-rule validation,
  submit lock, id reuse, offline/retry, error copy/no leaks),
  `screens-image-picker.test.ts` (fake camera module, byte conversion,
  fallbacks, lazy load, error classification) and create-story additions in
  `screens-story-runtime.test.ts` (upload, rkey, payload/expiry, replay,
  invalid uploads).

## Composer camera/gallery audit (D38 slice E, 2026-12-25)

- **Dependency:** `@capacitor/camera` 9.0.2 (peer `@capacitor/core >=9.0.0`,
  resolved 9.2.1), Android library `io.ionic.libs:ioncamera-android:1.1.0`
  plus `androidx.exifinterface` 1.4.2, `com.google.android.material` 1.14.0 and
  their existing AndroidX transitive set. Library manifest minSdk 24 merges
  into the app's minSdk 26; compile/target 37, AGP 9.4.1 and Java 21 match
  `native/android`. `npx cap sync android` registers `:capacitor-camera` in
  `capacitor.settings.gradle` and `capacitor.build.gradle`.
- **Merged manifest (`android/app/build/intermediates/merged_manifest/debug/...`,
  verified against the per-library manifests and merger report):**
  - **Permissions:** no new `<uses-permission>` entries (still only
    `INTERNET`). The camera plugin declares none; `CAMERA`,
    `READ_EXTERNAL_STORAGE` and `WRITE_EXTERNAL_STORAGE` are not requested and
    the plugin treats them as not needed when undeclared. We never pass
    `saveToGallery`.
  - **Queries:** the plugin manifest adds `<queries>` for
    `android.media.action.IMAGE_CAPTURE`, `ACTION_GET_CONTENT` and
    `ACTION_PICK`.
  - **Components:** `IONCAMRLoadingActivity` and `IONCAMRImageEditorActivity`
    have no intent filters and no `exported` attribute (not exported);
    `IONCAMROpenPhotoPickerActivity` is `exported="false"`;
    `com.google.android.gms.metadata.ModuleDependencies` service is
    `enabled="false"` and `exported="false"` (backported photo picker trigger).
    `IONCAMRFileProvider` (`space.chatmo.camera.provider`) is
    `exported="false"`, `grantUriPermissions="true"` with `@xml/ioncamera_paths`
    (files/cache/external paths); the existing app `FileProvider` is
    unchanged. The only `exported="true"` component in the merged manifest is
    `androidx.profileinstaller.ProfileInstallReceiver`, which comes from the
    pre-existing `androidx.appcompat:appcompat:1.8.0` runtime dependency (not
    the camera plugin) and is guarded by `android.permission.DUMP`.
    `androidx.startup.InitializationProvider` is `exported="false"`.
  - **Cleartext/backup:** `android:usesCleartextTraffic="false"`,
    `networkSecurityConfig` and `allowBackup="false"` are unchanged; the
    plugin adds no network code, URL or cleartext configuration. The ioncamera
    library merges `requestLegacyExternalStorage="true"` on `<application>`,
    which is ignored on target 37 and does not grant access.
  - **Intents:** stock camera capture and the system photo picker/`ACTION_PICK`
    (and `ACTION_OPEN_DOCUMENT` fallback); optional `ACTION_EDIT` is only
    reached when `editable` is not `'no'` — our wrapper passes `editable:
    'no'`. No plugin logging (`Log.*`/`System.out`) was found in the Android
    sources.
- **Verdict: PASS** — use `@capacitor/camera`; the D38 first-party picker
  fallback is not needed. No extra runtime permissions, exported entry points,
  cleartext or app-backup changes are introduced.

## Implementation status (slices D and F, D38)

- **Screens and view models:** `native/src/views/` holds the pure typed view
  models with explicit `now`: onboarding/sign-in, session-restore splash,
  stories rail, expanded story, comments sheet, time/author helpers, and the
  slice F profile hub (`profile*.ts` - identity header and person rows,
  friends list with unfriend confirmation/pending lock, add-friend handle/DID
  validation + success/error, invites with status labels/expiry/time-left and
  per-action pending locks, settings sign-out confirm/pending/error).
  `native/src/screens/` holds the plain-TS DOM shell (top bar + stories dock +
  profile button), release onboarding (compiled production metadata URL,
  handle input, pending note, fixed error states), stories rail, expanded
  story, D18 bottom-sheet comments/chat with posting lock, fixed copy and
  object-URL cleanup, and the slice F profile hub screen (read-only identity
  with avatar bytes, targeted invite form, incoming accept/decline, outgoing
  cancel/dismiss, mutuals with remove confirmation, Settings sign-out). Styling
  comes from `design/tokens.json` (light/dark custom properties).
- **Data wiring:** `native/src/screens/story-runtime.ts` connects a signed-in
  `AppSession` to `SessionSpaceCredentials` → `SpacesService` → records/blobs/
  `IdentityService` + `FriendsService` → slice B `getStoryFeed`,
  `listStoryComments` and `createStoryComment`; the documented
  `createFriendsMutualDirectory` adapter derives `candidateMutuals` from
  `FriendsService.readOwnHalf` + `candidateMutualDids` and verifies with
  `FriendsService.verifyMutual`. The same runtime exposes the full slice C
  `FriendsService` as `runtime.friendsService` (`friendsServiceFactory` seam)
  for the profile hub; opening the hub reconciles own friend changes best
  effort without blocking render, actions refresh the lists, and sign-out
  calls `NativeOAuthService.signOut()` (revoke at the PDS best effort + local
  wipe), disposes the runtime/photo stores and returns to onboarding with the
  signed-out note. Android back/wordmark/dock return from the hub to the rail
  and `visibilitychange`/app-state resume refreshes the active screen.
- **Tests:** native Vitest suites run without network: `views-*.test.ts`,
  `views-profile*.test.ts`, `tokens.test.ts`, `config.test.ts`,
  `screens-photo-urls.test.ts`, `screens-story-runtime.test.ts`, and
  `screens-profile.test.ts` (profile screen + AppController wiring with
  fakes and the minimal in-memory DOM in `test/fake-dom.ts`) in addition to
  the slice A-C data suites.

## Feature architecture (D38)

Full plan and slice list: [plan/2026-12-25-native-v1.md](../plan/2026-12-25-native-v1.md).

- **Shared pure contracts (`shared/`):** `payload.ts`, `mutual-rules.ts`,
  `image-type.ts`, `media-limits.ts` and platform-neutral
  `story-submission.ts` (Web Crypto) move to the repo root; `src/server/`
  re-exports them for the web app. Native imports `shared/`, the generated
  `src/lexicons/` and `fixtures/` only - never `src/server/` (a native unit
  test enforces it).
- **Native data layer (`native/src/data/`):** session-scoped space credential
  provider (per-space cache, reuse until `needsRenewal`, single-flight, forced
  renew), own-space find/create and open spaces, typed record reads/writes and
  blob upload/fetch with the shared checks, on-device identity (DID document
  -> handle + PDS, public `app.bsky.actor.profile/self`, avatar bytes; never
  `public.api.bsky.app`), stories/comments/cleanup mirroring `space.ts` (D18,
  D32), D34 friend halves/repair/mutual verification/grace cleanup with a
  non-secret app-private observation store, and the invite rendezvous XRPC
  client using per-NSID `getServiceAuth` JWTs (targeted invites only in v1).
- **Screens:** native code under `native/src/screens/` with pure typed view
  models in `native/src/views/`; no client framework for v1. Onboarding,
  stories rail, expanded story with the comments/chat sheet, composer (native
  camera/gallery via `@capacitor/camera` if the audit passes, else a
  first-party picker), profile hub (identity, friends/invites, settings).
  Product behaviour follows D18/D31/D32/D35; the web Astro markup is not
  reused.
- **Out of v1:** #92 own-story deletion, #77 invite links/deep links, #97
  account deletion/device wipe, #102 iOS, #94 cross-PDS.
- **Tests:** native Vitest suites with injected fakes and the shared fixtures;
  the `native` CI job; live two-account emulator/S23 runs in the final slice.

## Live two-account verification (D38 slice G, 2026-12-26)

Signed release APK built from main `f7210b3e` (cert SHA-256 `6e35a635…c7bf`),
run on the API 37 emulator and the Galaxy S23 Ultra with the two throwaway
accounts (`chatmotest1`, `chatmotest2`):

- **Onboarding and sign-in:** handle on the onboarding card -> system browser
  (Chrome Custom Tabs on the emulator, Brave on the S23) -> bsky.social consent
  (24 scopes) -> restore splash -> rail. After a sign-out the onboarding card
  shows "you've been signed out."
- **Composer:** dock GALLERY opens the system photo picker (Android Photo
  Picker on the emulator, Samsung's picker on the S23), the picked photo is
  previewed in the D35 composer, a caption is typed, and Post story puts the
  story card on the rail with a 23h badge. Camera capture (`takePhoto`) was not
  exercised.
- **Story view and comments:** the own story opens with its photo and caption;
  "start the chat" opens the comments sheet; a comment posts and lists.
- **Invite, accept, mutual:** profile hub -> invite by handle creates a pending
  invite (awaiting, expires in 7d, cancel button); after switching accounts
  the invitee sees "invitations for you" and accepts; the inviter's profile
  hub on next open shows 1 mutual (and the invitee shows 1 mutual with the
  inviter). The invitee's rail then shows "1 from your circle" with the
  inviter's story, opens it, sees the inviter's comment and posts a comment;
  the inviter sees both comments.
- **Restore:** force-stop + relaunch shows the restore splash and returns to
  the rail with the story card and photo; the session also survives an
  emulator restart (2026-12-26 06:09Z).
- **Space credential renewal:** about ten minutes after sign-in (600 s
  credential lifetime, 60 s renewal margin), opening the story and the
  comments sheet still loads the media and both messages.
- **Sign-out:** profile hub -> sign out -> confirmation -> onboarding; the next
  sign-in (same or other account) completes normally.
- **Camera audit follow-up:** `content query content://space.chatmo.camera.provider`
  from adb fails with a SecurityException (provider not exported);
  `/sdcard/Android/data/space.chatmo/{cache,files}` is empty after gallery
  picks.
- **Logcat:** sweeps on both devices after the flows show no callback code or
  state, tokens, DPoP material or DID; only the system's truncated
  `dat=space.chatmo:/...` intent line.
- **On the S23:** the new build installs in place, `pm get-app-links` still
  reports `chatmo.space: verified`, sign-in via Brave works, and the gallery
  pick opens the Samsung photo picker and previews the photo.

Follow-up live checks the same day (2026-12-26 07:13-07:16Z, same emulator
and signed release build):

- **Camera capture:** the dock camera button opened the system camera; the
  captured photo previewed in the D35 composer (`takePhoto` path).
- **Unfriend:** profile hub -> remove -> confirmation ("remove from your
  circle? their stories hide right away.") -> 0 mutuals, "no mutuals yet".
- **Invite cancel:** invite by handle -> pending ("awaiting · expires in 7d")
  -> cancel -> pending invite gone. A further invite to the same account was
  refused with the app's RateLimited copy ("that's too many invite changes for
  now — try again later."), matching the rendezvous 24 h pair cooldown after a
  cancel or decline (`src/server/rendezvous.ts`, `cooldownMs`).

Still not exercised: invite decline (the pair is in the 24 h cooldown after
the cancel).

## OAuth client and secret storage

The native app is a public OAuth client (PKCE + DPoP) calling PDSes and space
hosts directly (D33). It uses the core `@atproto/oauth-client` with custom
stores/runtime backed by a native plugin, not `BrowserOAuthClient`'s
IndexedDB database.

- **Secrets:** pending authorization state (state value, PKCE verifier, DPoP
  key), session JSON including access/refresh tokens, and the DPoP private
  key. All are encrypted at rest with AES-256-GCM under a non-exportable
  Android Keystore wrapping key and decrypted only into app memory while the
  SDK uses them.
- **Never:** plaintext secrets in WebView IndexedDB/localStorage, app backups,
  logcat/console, crash output or screenshots; non-secret caches (DID
  documents, handle cache, OAuth metadata, DPoP nonce) may use ordinary
  app-private storage.
- **Pending auth life cycle:** the state record is persisted before the
  browser/Custom Tab opens; a cold start from the callback reads it and
  completes `initCallback`; pending auth must survive force-stop or process
  death. Stale state records expire and are pruned.
- **Session restore/sign-out:** session restore survives force-stop; sign-out
  clears local secret storage and revokes the grant at the PDS.
- **DPoP key decision (D36):** v1 generates a P-256 keypair in JS and wraps it
  in the Keystore-backed secret store (`joseDpopKeyCodec` in
  `native/src/runtime.ts`). A hardware-bound non-exportable Keystore key that
  signs DPoP proofs through the native bridge is the revisit upgrade (custom
  `RuntimeImplementation.createKey` / a `Key.createJwt` subclass using the
  public JWK); adopt it if the custom-SDK cost is acceptable and the threat
  model calls for XSS/token-exfiltration resistance.

## Handle resolution

Resolve handles on the device instead of a third-party AppView:

1. `GET https://<handle>/.well-known/atproto-did` (body is the DID).
2. Fall back to DNS TXT `_atproto.<handle>` (record `did=<did>`) through a
   small native helper, using the system resolver or a chosen DoH endpoint.

Both paths are needed: for example `bsky.app` has no well-known document
(checked 2026-12-25) but publishes the TXT record. Never default to
`https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle`, and do
not add a chatmo handle resolver/log for v1. The device's DNS/well-known
requests are visible to the DNS resolver and handle host, not to chatmo.
Sources: https://atproto.com/specs/handle (checked 2026-12-25).

Slice 1 implements this in `native/src/handle-resolver.ts` with a DoH JSON
client (default `https://cloudflare-dns.com/dns-query`, overridable via
`VITE_CHATMO_DOH_ENDPOINT`). The tradeoff: the chosen DoH provider sees the
`_atproto.<handle>` query (and device IP); chatmo does not. See the privacy
note above and `native/README.md`.

## Platform hardening checklist

- [x] Android manifest: `android:allowBackup="false"`, explicit
      `data_extraction_rules.xml` excluding all domains from cloud backup and
      device transfer, `fullBackupContent="false"`, cleartext traffic off
      (`usesCleartextTraffic="false"` + `network_security_config.xml`
      `cleartextTrafficPermitted="false"`), minimal exported components
      (MainActivity exported for launcher + callback; FileProvider not
      exported), custom scheme intent filter hostless `space.chatmo` with
      `path=/callback` (no wildcard host; Android ignores the path attribute
      without a host, so `parseCallbackUrl` enforces the exact empty-host
      `/callback` path), plus the verified https App Links filter for
      `chatmo.space/native/callback`.
- [x] Release build is non-debuggable; WebView debugging disabled; Capacitor
      bridge logging of `appUrlOpen`/callback URLs disabled; no callback URLs,
      auth codes, tokens, DPoP material or session JSON in logcat, console or
      crash output. **Code complete (slice 2):** `release` sets `debuggable
      false`, `minifyEnabled`/`shrinkResources`; Capacitor config sets
      `loggingBehavior: "none"`; `MainActivity` disables WebView debugging on
      non-debuggable builds; app code logs fixed error codes only (never URLs,
      codes or tokens). Device logcat/crash sweep remains in Release
      verification (slice 3).
- [x] WebView locked to the local app bundle origin: no arbitrary navigation,
      no mixed content, no file access beyond app assets, explicit bridge
      surface only, no third-party script origins. **Implemented (slice 2):**
      `NavigationLockWebViewClient` blocks every non-app-origin navigation in
      the WebView (external http(s), custom schemes, file/data) and OAuth stays
      in the system browser/Custom Tabs; `allowNavigation: []`, `cleartext:
      false`, `allowMixedContent: false`, file/content access off, mixed
      content never, popups/multiple windows off, geolocation off, safe
      browsing on.
- [x] Secret store plugin: Keystore AES-256-GCM wrapping key, device-only
      storage, no plaintext files beside it; delete on sign-out; covered by
      `native/test/` unit tests and exercised on the API 37 emulator.
- [x] Native metadata route `/native/client-metadata.json` (plus the
      `/native/callback` hand-off) and Android App Links manifest filter +
      env-driven `/.well-known/assetlinks.json` placeholder (#96, slice 2).
      Set `CHATMO_ANDROID_SIGNING_SHA256` after the owner creates the release
      keystore; iOS AASA is deferred to #102.

## Release keystore and App Links setup (owner)

No keystore, password or fingerprint literal lives in the repo. When the owner
is ready to sign a release:

1. Create the keystore **outside the repository** (for example
   `~/chatmo-release.keystore`) with `keytool -genkeypair -v -keystore
   ~/chatmo-release.keystore -alias chatmo -keyalg RSA -keysize 4096 -validity
   10000`. Back it up and keep the passwords in a password manager; losing it
   blocks Play updates unless Play App Signing is used.
2. Print its SHA-256 fingerprint: `keytool -list -v -keystore
   ~/chatmo-release.keystore -alias chatmo | grep "SHA256:"`. If Play App
   Signing is enabled, also use the App signing key certificate SHA-256 from
   the Play Console (the upload key alone is not the installed cert).
3. Build a signed release by exporting all four variables for the build:
   `CHATMO_RELEASE_KEYSTORE=/abs/path/chatmo-release.keystore`,
   `CHATMO_RELEASE_KEYSTORE_PASSWORD`, `CHATMO_RELEASE_KEY_ALIAS=chatmo` and
   `CHATMO_RELEASE_KEY_PASSWORD` (see `native/android/app/build.gradle`). If
   any is missing or the file does not exist, `./gradlew assembleRelease`
   builds an unsigned APK instead of failing.
4. Set `CHATMO_ANDROID_SIGNING_SHA256` in the production server environment to
   the release certificate SHA-256 (comma-separate multiple certs if needed;
   colon or no-colon input is normalized) and redeploy. Check
   `https://chatmo.space/.well-known/assetlinks.json`: unset returns `[]`;
   configured returns the `space.chatmo` entry with
   `delegate_permission/common.handle_all_urls`. Malformed values fail closed
   to `[]` without echoing input. Never put the value in the repo.
5. Android verifies App Links at install time against that file; until the
   fingerprint matches the installed signing cert, https links fall back to
   the browser and the custom-scheme callback still works.

## Release verification

Run on the API 37 emulator (`android-env` flake, `/home/user/Projects/android-env`)
and the physical Galaxy S23 Ultra before tagging a release; record evidence
without secrets:

- [x] Fresh sign-in with the app force-stopped mid-login: pending auth survives
      and the callback completes on cold start. **2026-12-25, signed release
      APK, API 37 emulator:** force-stopped at the bsky.social sign-in page,
      finished sign-in and consent in Custom Tabs, and the cold-started app
      completed the callback from persisted pending state (DID
      `did:plc:lkzmlapznsuzcahflwzyk5le`, 24 scopes). The Galaxy S23 Ultra
      signed in through Brave Custom Tabs normally.
- [x] Session restore after force-stop; space credential exchange and renewal
      (~10 min lifetime). **2026-12-25:** restore after force-stop is verified
      on the signed release APK (emulator and S23). **2026-12-26, D38 slice
      G:** on the emulator the signed-in session survives force-stop and the
      rail reloads the story card and photo; about ten minutes after sign-in
      (past the 600 s credential lifetime and 60 s renewal margin) the story
      view and comments sheet still load the media and comments.
- [x] Access-token refresh/rotation (1 h access token). **2026-12-26, D38
      slice G** (emulator): the app signed in at ~10:34 device time (screenshots
      at 05:35Z), the emulator restarted at 06:09Z (the session restored), and
      at 11:36 device time (~06:36Z, past the 1 h access-token expiry) opening
      the story still loaded the photo and the comments sheet listed both
      messages: the SDK refreshed the token to mint a fresh space credential.
- [x] Story flow: upload blob, create story, read feed, fetch media, comment.
      **2026-12-26, D38 slice G** (emulator): gallery pick -> composer preview
      -> Post story -> rail card -> story view and photo -> comment; the
      mutual's account reads the story and comments and posts a comment the
      owner sees.
- [x] Friend flow: invite via rendezvous using service-auth (`rpc` scope) and
      own-half accept. **2026-12-26, D38 slice G** (emulator): invite by
      handle -> invitee accepts -> both profiles show 1 mutual -> the invitee's
      rail shows the inviter's story.
- [x] Sign-out revokes the grant at the PDS and wipes local storage.
      **2026-12-25:** signed release APK on the emulator and S23 logs "Signed
      out; grant revoked at PDS; local secrets wiped"; relaunch shows Signed
      out with no stored session.
- [x] Backup exclusion verified (manifest/data-extraction rules and file scan);
      logcat scan clean of callback URLs/codes/tokens; no requests to
      `public.api.bsky.app`; cleartext disabled. **2026-12-25:** the signed
      package is not debuggable and has no ALLOW_BACKUP flag; logcat sweeps
      after sign-in, callback, restore and sign-out (emulator and S23) had no
      callback code/state, tokens, DPoP material or DIDs (only the system's
      truncated `dat=space.chatmo:/...` intent log); a debug-WebView fetch log
      showed handle resolution through the handle host's well-known and the
      DoH endpoint only.
- [x] Release APK signed with the owner keystore on emulator/S23: logcat sweep
      after sign-in/callback/sign-out is clean of callback URLs, auth codes,
      tokens, DPoP material and session JSON; App Links verification state
      matches the published assetlinks fingerprint and the custom-scheme cold
      start resolves `space.chatmo:/callback`; external WebView navigation is
      blocked while OAuth opens in the system browser. **2026-12-25:** signed
      release APK installed on the API 37 emulator and Galaxy S23 Ultra
      (apksigner certificate SHA-256 equals `/.well-known/assetlinks.json`;
      `pm get-app-links space.chatmo` reports `chatmo.space: verified` on both;
      cold-start callback verified; navigation lockdown covered by hardening
      tests). Access-token refresh/rotation still to exercise.

## Open follow-ups

- #93: slice G live two-account verification passed on the signed release APK
  from main `f7210b3e` (emulator + S23, 2026-12-26; evidence above). Camera
  capture, unfriend and invite cancel were exercised later the same day; invite
  decline still to exercise (the pair hit the rendezvous 24 h cooldown after
  the cancel).
- #96 closed 2026-12-25: release keystore, signed release APK
  (`CHATMO_RELEASE_*` in an out-of-repo 0600 file), production
  `CHATMO_ANDROID_SIGNING_SHA256`, and App Links verified on emulator and S23.
- #112 closed 2026-12-26: the 8 `space.chatmo.invite*` XRPC method lexicons were
  published from `chatmo.bsky.social` and verified with `goat`.
- D38 feature slices ([plan/2026-12-25-native-v1.md](../plan/2026-12-25-native-v1.md)):
  shared contracts, native data layer, screens, composer, profile hub, live
  two-account verification.
- #102 iOS signing path and build (Apple Developer account + macOS/cloud CI),
  including the iOS AASA/Universal Links file.
- #94 cross-PDS probe deferred until after v1 launch.
- #97 account deletion including local device wipe.
