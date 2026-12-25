# Native app (Android v1)

Status: design settled in D36 (2026-12-25); no native app code has landed in
`native/` yet. Implementation slices are tracked in #93, with stable native
metadata/App Links in #96 and the deferred iOS signing path in #102. The
architecture context is D33 ([decisions.md](decisions.md)) and the shared
mutual-rule contract is [friends.md](friends.md).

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
  in the Keystore-backed secret store. A hardware-bound non-exportable Keystore
  key that signs DPoP proofs through the native bridge is the revisit upgrade
  (custom `RuntimeImplementation.createKey` / a `Key.createJwt` subclass using
  the public JWK); adopt it if the custom-SDK cost is acceptable and the
  threat model calls for XSS/token-exfiltration resistance.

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

## Platform hardening checklist

- [ ] Android manifest: backups off (`android:allowBackup="false"`) or explicit
      backup/data-extraction rules excluding the secret store; no cleartext
      traffic (network security config); minimal exported components; custom
      scheme intent filter validated to the exact `space.chatmo:/callback`
      redirect.
- [ ] Release build is non-debuggable; WebView debugging disabled; Capacitor
      bridge logging of `appUrlOpen`/callback URLs disabled; no callback URLs,
      auth codes, tokens, DPoP material or session JSON in logcat, console or
      crash output.
- [ ] WebView locked to the local app bundle origin: no arbitrary navigation,
      no mixed content, no file access beyond app assets, explicit bridge
      surface only, no third-party script origins.
- [ ] Secret store plugin: Keystore AES-256-GCM wrapping key, device-only
      storage, no plaintext files beside it; delete on sign-out; covered by
      native/unit tests.
- [ ] Native metadata route `/native/client-metadata.json` and App Links
      (`assetlinks.json` with the release signing cert SHA-256) prepared with
      #96 once package id/signing key exist.

## Release verification

Run on the API 37 emulator (`android-env` flake, `/home/user/Projects/android-env`)
and the physical Galaxy S23 Ultra before tagging a release; record evidence
without secrets:

- [ ] Fresh sign-in with the app force-stopped mid-login: pending auth survives
      and the callback completes on cold start.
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
