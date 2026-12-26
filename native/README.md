# chatmo native (Android v1)

Capacitor Android shell and first-party native plugins for the chatmo native app
(D36, [docs/native.md](../docs/native.md)). This is a separate pnpm package with
its own lockfile; it does not share dependencies with the root web app.

## Layout

- `src/secret-store.ts` - JS wrapper over the `ChatmoSecretStore` Capacitor
  plugin (`get`/`set`/`remove`/`clear` over string blobs); fails closed on device
  errors with `SecretStoreError`, no plaintext/WebView fallback. Accepts an
  injected bridge for unit tests.
- `src/oauth-store.ts` - custom `StateStore` / `SessionStore` backed by the
  secret store. Pending auth (state, PKCE verifier, DPoP key) is persisted
  before the browser opens and survives force-stop; pending records expire and
  are pruned. Sessions and the active-DID pointer are encrypted; corrupt or
  unreadable entries are dropped/fail closed.
- `src/runtime.ts` - `RuntimeImplementation` and `DpopKeyCodec` seam; v1 wraps a
  JS P-256 `JoseKey` in the secret store, a future hardware-bound signer can
  replace the codec without changing the stores.
- `src/oauth-client.ts` - builds the core `@atproto/oauth-client` `OAuthClient`
  with the custom stores, loads/validates the public client metadata URL, uses
  the exact redirect `space.chatmo:/callback`, and exposes sign-in, callback,
  restore and sign-out (revoke best-effort, then clear local secrets).
- `src/handle-resolver.ts` - on-device handle resolution: validate syntax, fetch
  `https://<handle>/.well-known/atproto-did`, then fall back to DNS TXT
  `_atproto.<handle>` over DoH JSON (default
  `https://cloudflare-dns.com/dns-query`). No `public.api.bsky.app` or chatmo
  resolver.
- `src/main.ts` - native app entry (D38 slice D): compiles in the production
  client metadata URL, renders the session-restore splash → onboarding →
  stories rail → expanded story → comments sheet flow, and wires Android
  resume/back/URL listeners. The old auth diagnostic status screen, storage
  self-test and persistence probe are gone from the release flow.
- `src/config.ts` - production client metadata URL
  (`https://chatmo.space/native/client-metadata.json`) with optional build-time
  `VITE_CHATMO_CLIENT_METADATA_URL` / `VITE_CHATMO_DOH_ENDPOINT` overrides.
- `src/tokens.ts` + `src/style.css` - design tokens imported from
  `design/tokens.json` and emitted as light/dark CSS custom properties.
- `src/views/` - pure typed view models per screen with explicit `now`
  (onboarding, restore splash, stories rail, expanded story, comments sheet,
  profile hub identity/friends/add-friend/invites/settings, time/author
  helpers); unit-tested without a DOM.
- `src/screens/` - plain-TypeScript DOM screens (app shell, onboarding, rail,
  story + D18 bottom-sheet chat, composer popup, splash, profile hub),
  `PhotoUrlStore` object-URL cleanup, `image-picker.ts` (lazy
  `@capacitor/camera` wrapper with classified errors) and `story-runtime.ts`:
  AppSession → SessionSpaceCredentials → SpacesService → IdentityService +
  FriendsService → StoryDataService (`getStoryFeed`, `listStoryComments`,
  `createStoryComment`, `createStory`, blob/avatar fetch), including the
  documented `createFriendsMutualDirectory` adapter from slice C
  `FriendsService` (`readOwnHalf` + `candidateMutualDids`, `verifyMutual`) and
  the full `FriendsService` exposed as `runtime.friendsService` for the profile
  hub (friends/invites/sign-out).
- `src/views/composer.ts` - D35/D32 composer view model (picking, validated
  photo, caption draft, submit lock, success, classified errors, one
  submission id per open); `src/screens/composer-screen.ts` is the popup.
- `android/` - generated Capacitor project with `MainActivity` (plugin
  registration + WebView hardening) and `SecretStorePlugin.kt` (AES-256-GCM
  under a non-exportable Android Keystore key, ciphertext in
  `noBackupFilesDir/chatmo-secrets`, no logging of key material).
- `test/` - Vitest suite with a fake secret store / shared map that simulates
  process restart; view-model, token/config, photo-store, story-runtime and
  profile screen/controller wiring tests run without network (the profile
  screen/wiring suites use the minimal in-memory DOM in `test/fake-dom.ts`).

## Commands

Run package commands from the repo's Nix devShell (Node 24 + pnpm), and Android
builds from the pinned `android-env` flake (`/home/user/Projects/android-env`):

```sh
nix develop -c bash -lc 'cd native && pnpm install --frozen-lockfile'
nix develop -c bash -lc 'cd native && pnpm test'          # vitest run (view models + screen wiring + data)
nix develop -c bash -lc 'cd native && pnpm build'         # tsc --noEmit + vite build
nix develop -c bash -lc 'cd native && pnpm sync'          # cap sync android
nix develop -c bash -lc 'cd native && pnpm audit --prod'
nix develop /home/user/Projects/android-env -c bash -lc \
  'cd native/android && ./gradlew assembleDebug'
nix develop /home/user/Projects/android-env -c bash -lc \
  'cd native/android && ./gradlew assembleRelease'       # unsigned unless release env vars set
```

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`;
an unsigned release APK is `android/app/build/outputs/apk/release/app-release-unsigned.apk`.
To run it on the API 37 emulator, start `android-emulator` from the
`android-env` shell in another terminal, then `adb install -r` the APK and
`adb shell am start -n space.chatmo/.MainActivity`; stop the emulator with
`adb emu kill`.

## Configuration and limits (slice 2)

- The release onboarding flow uses the compiled production client metadata URL
  `https://chatmo.space/native/client-metadata.json` and never asks for it;
  `VITE_CHATMO_CLIENT_METADATA_URL` can override it at build time for dev
  (invalid overrides fall back to production). The web app publishes the
  production metadata at `/native/client-metadata.json` (and the https
  hand-off page `/native/callback`), derived from `CHATMO_ORIGIN`.
- `VITE_CHATMO_DOH_ENDPOINT` overrides the DoH JSON endpoint used for the DNS
  TXT fallback. Privacy: the handle host sees the well-known request and the
  DoH provider sees `_atproto.<handle>`; chatmo servers do not.
- Release signing is env-driven: `CHATMO_RELEASE_KEYSTORE`,
  `CHATMO_RELEASE_KEYSTORE_PASSWORD`, `CHATMO_RELEASE_KEY_ALIAS` and
  `CHATMO_RELEASE_KEY_PASSWORD`; when any is absent `assembleRelease` builds
  unsigned without failing. The server's `CHATMO_ANDROID_SIGNING_SHA256` feeds
  `/.well-known/assetlinks.json` (unset returns `[]`).
- `NavigationLockWebViewClient` locks WebView navigation to the app bundle
  origin; external http(s)/custom-scheme navigations are blocked and OAuth
  stays in the system browser/Custom Tabs. Capacitor bridge logging is off
  (`loggingBehavior: "none"`) and app code logs fixed error codes only.
- Full release smoke/logcat sweep, signed release build and the full
  stories/friends UI are slice 3/later; see
  [docs/native.md](../docs/native.md) and
  [plan/2026-12-25-native-hardening.md](../plan/2026-12-25-native-hardening.md).
- Never commit a keystore, keys, passwords, fingerprints, tokens,
  `local.properties` or secrets.
