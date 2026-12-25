# Native app (Android v1)

Status: design settled in D36 (2026-12-25); slice 1 of #93 (Android scaffold,
Keystore secret store, durable OAuth state, on-device handle resolver, manifest
groundwork) landed in `native/`. Release hardening, release build smoke and
stable native metadata/App Links (#96) remain in slices 2-3; iOS signing is
deferred to #102. The architecture context is D33
([decisions.md](decisions.md)) and the shared mutual-rule contract is
[friends.md](friends.md).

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
  be a native public client with DPoP-bound tokens and the exact callback; no
  production route is hard-coded (#96 will publish `/native/client-metadata.json`).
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
- **Tests:** `native/test/` has 39 Vitest tests covering the secret-store
  wrapper, pending/session store semantics across a simulated process restart
  (shared map), cold-start callback completion, session restore, sign-out wipe,
  corrupt/missing/failing blobs, and both handle-resolution paths with
  timeouts, size limits and malformed answers.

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
      exported), custom scheme intent filter restricted to scheme
      `space.chatmo` and path `/callback` (no host/wildcard).
- [ ] Release build is non-debuggable; WebView debugging disabled; Capacitor
      bridge logging of `appUrlOpen`/callback URLs disabled; no callback URLs,
      auth codes, tokens, DPoP material or session JSON in logcat, console or
      crash output. **Partial (slice 1):** `release` sets `debuggable false`,
      `minifyEnabled`/`shrinkResources`; Capacitor config sets
      `loggingBehavior: "none"`; `MainActivity` disables WebView debugging on
      non-debuggable builds; app code logs error codes only (never URLs, codes
      or tokens). A full release APK/logcat audit remains slice 2.
- [ ] WebView locked to the local app bundle origin: no arbitrary navigation,
      no mixed content, no file access beyond app assets, explicit bridge
      surface only, no third-party script origins. **Partial (slice 1):**
      `allowNavigation: []`, `cleartext: false`, `allowMixedContent: false`,
      file/content access off, mixed content never, popups/multiple windows
      off, geolocation off, safe browsing on. Explicit navigation interception
      beyond Capacitor's allowlist and a full release audit remain slice 2.
- [x] Secret store plugin: Keystore AES-256-GCM wrapping key, device-only
      storage, no plaintext files beside it; delete on sign-out; covered by
      `native/test/` unit tests and exercised on the API 37 emulator.
- [ ] Native metadata route `/native/client-metadata.json` and App Links
      (`assetlinks.json` with the release signing cert SHA-256) prepared with
      #96 once package id/signing key exist. No route is hard-coded in `native/`.

## Release verification

Run on the API 37 emulator (`android-env` flake, `/home/user/Projects/android-env`)
and the physical Galaxy S23 Ultra before tagging a release; record evidence
without secrets:

- [ ] Fresh sign-in with the app force-stopped mid-login: pending auth survives
      and the callback completes on cold start. **Slice 1 emulator check:** the
      encrypted persistence probe (secret + pending-state entry) survived
      force-stop and relaunch and decrypted correctly; full OAuth callback needs
      the published metadata (#96) and is covered by the Vitest cold-start
      test.
- [ ] Session restore after force-stop; access-token refresh/rotation; space
      credential exchange and renewal (~10 min lifetime).
- [ ] Story flow: upload blob, create story, read feed, fetch media (matching
      bytes), comment.
- [ ] Friend flow: invite via rendezvous using service-auth (`rpc` scope) and
      own-half accept.
- [ ] Sign-out revokes the grant at the PDS and wipes local storage.
- [ ] Backup exclusion verified (manifest/data-extraction rules and file scan);
      logcat scan clean of callback URLs/codes/tokens; no requests to
      `public.api.bsky.app`; cleartext disabled.

## Open follow-ups

- #93 implementation slices: native scaffold + secret store/pending auth; then
  release hardening, resolver and release smoke.
- #96 stable native metadata and App Links (`space.chatmo`, signing cert).
- #102 iOS signing path and build (Apple Developer account + macOS/cloud CI).
- #94 cross-PDS probe deferred until after v1 launch.
- #97 account deletion including local device wipe.
