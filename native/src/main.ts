import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { JoseKey } from '@atproto/jwk-jose';
import './style.css';
import {
  AuthError,
  NativeOAuthService,
  isClientMetadataUrl,
  parseCallbackUrl,
} from './oauth-client';
import { OAuthSecureStores } from './oauth-store';
import {
  SecretStoreError,
  createNativeSecretStore,
  type SecretStore,
} from './secret-store';
import type { OAuthSession } from '@atproto/oauth-client';

const PROBE_SECRET_KEY = 'selftest.persist.secret';
const PROBE_SECRET_VALUE = 'chatmo-persist-probe-v1';
const PROBE_STATE_KEY = 'selftest.persist.state';

const ENV_METADATA_URL = (import.meta.env.VITE_CHATMO_CLIENT_METADATA_URL ?? '').trim();
const ENV_DOH_ENDPOINT = (import.meta.env.VITE_CHATMO_DOH_ENDPOINT ?? '').trim();

const secretStore: SecretStore = createNativeSecretStore();

let metadataUrl = ENV_METADATA_URL;
let service: NativeOAuthService | null = null;
let serviceUrl: string | null = null;
let currentSession: OAuthSession | null = null;
let busy = false;

const root = document.getElementById('app') as HTMLElement;

root.innerHTML = `
  <main>
    <h1>chatmo</h1>
    <p class="sub">native auth shell · device-held public OAuth client</p>

    <section aria-label="Status">
      <div class="row" style="justify-content:space-between;align-items:center">
        <span class="status" id="status-label">Starting…</span>
        <span class="note" id="platform-label" style="margin:0"></span>
      </div>
      <p class="note" id="session-detail"></p>
      <div class="row" id="session-actions" hidden>
        <button class="secondary" id="check-session" type="button">Check session</button>
        <button class="secondary" id="restore-session" type="button">Restore</button>
        <button class="secondary" id="signout" type="button">Sign out</button>
      </div>
    </section>

    <section aria-label="Sign in">
      <label for="metadata-url">Client metadata URL (client_id)</label>
      <input id="metadata-url" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false"
             placeholder="https://…/native/client-metadata.json" />
      <label for="handle">Handle</label>
      <input id="handle" autocomplete="off" autocapitalize="none" spellcheck="false"
             placeholder="alice.bsky.social" />
      <div class="row">
        <button id="signin" type="button">Sign in</button>
      </div>
      <p class="note">Opens the system browser for OAuth (PKCE + DPoP). Pending state is stored encrypted before the browser opens and survives force-stop.</p>
    </section>

    <section aria-label="Storage self-test">
      <div class="row">
        <button class="secondary" id="selftest" type="button">Storage self-test</button>
        <button class="secondary" id="probe-write" type="button">Write persistence probe</button>
      </div>
      <p class="note" id="storage-detail">Secret store: checking…</p>
      <p class="note" id="probe-detail"></p>
    </section>

    <pre id="log" aria-live="polite"></pre>
  </main>
`;

const statusLabel = document.getElementById('status-label') as HTMLElement;
const platformLabel = document.getElementById('platform-label') as HTMLElement;
const sessionDetail = document.getElementById('session-detail') as HTMLElement;
const sessionActions = document.getElementById('session-actions') as HTMLElement;
const metadataInput = document.getElementById('metadata-url') as HTMLInputElement;
const handleInput = document.getElementById('handle') as HTMLInputElement;
const signInButton = document.getElementById('signin') as HTMLButtonElement;
const checkButton = document.getElementById('check-session') as HTMLButtonElement;
const restoreButton = document.getElementById('restore-session') as HTMLButtonElement;
const signOutButton = document.getElementById('signout') as HTMLButtonElement;
const selfTestButton = document.getElementById('selftest') as HTMLButtonElement;
const probeWriteButton = document.getElementById('probe-write') as HTMLButtonElement;
const storageDetail = document.getElementById('storage-detail') as HTMLElement;
const probeDetail = document.getElementById('probe-detail') as HTMLElement;
const logEl = document.getElementById('log') as HTMLElement;

metadataInput.value = metadataUrl;
platformLabel.textContent = Capacitor.isNativePlatform() ? 'Android' : 'browser (native plugin unavailable)';

function appendLog(line: string): void {
  logEl.textContent += (logEl.textContent ? '\n' : '') + line;
}

function errorCode(err: unknown): string {
  if (err instanceof AuthError) return err.code;
  if (err instanceof SecretStoreError) return err.code;
  if (err instanceof Error && typeof (err as Error & { code?: unknown }).code === 'string') {
    return (err as Error & { code: string }).code;
  }
  return 'unexpected_error';
}

function errorMessage(err: unknown): string {
  const code = errorCode(err);
  switch (code) {
    case 'invalid_handle':
      return 'Enter a valid handle (for example alice.bsky.social).';
    case 'client_unconfigured':
    case 'client_metadata_url_invalid':
      return 'Enter an https client metadata URL.';
    case 'client_metadata_fetch_failed':
    case 'client_metadata_invalid':
      return 'Client metadata could not be loaded.';
    case 'handle_resolution_failed':
      return 'Handle could not be resolved.';
    case 'callback_url_invalid':
    case 'callback_failed':
      return 'Sign-in callback could not be completed.';
    case 'session_restore_failed':
      return 'Stored session could not be restored.';
    case 'secret_store_unavailable':
    case 'sign_in_failed':
      return 'Sign-in could not be started.';
    case 'sign_out_failed':
      return 'Local credentials could not be cleared.';
    default:
      return 'Operation failed.';
  }
}

function setBusy(value: boolean): void {
  busy = value;
  signInButton.disabled = value;
  checkButton.disabled = value;
  restoreButton.disabled = value;
  signOutButton.disabled = value;
  selfTestButton.disabled = value;
  probeWriteButton.disabled = value;
}

function setSignedOut(status = 'Signed out'): void {
  currentSession = null;
  statusLabel.textContent = status;
  statusLabel.className = 'status';
  sessionDetail.textContent = '';
  sessionActions.hidden = true;
}

async function setSignedIn(session: OAuthSession): Promise<void> {
  currentSession = session;
  statusLabel.textContent = 'Signed in';
  statusLabel.className = 'status ok';
  sessionActions.hidden = false;
  await refreshSessionDetail();
}

async function refreshSessionDetail(refresh = false): Promise<void> {
  if (!currentSession) return;
  try {
    const info = await currentSession.getTokenInfo(refresh);
    const detail: string[] = [`DID: ${info.sub}`];
    const scopeCount = info.scope.split(/\s+/).filter(Boolean).length;
    detail.push(`${scopeCount} scope${scopeCount === 1 ? '' : 's'}`);
    detail.push(info.expiresAt ? `expires ${info.expiresAt.toISOString()}` : 'no token expiry');
    if (info.expired) detail.push('expired');
    sessionDetail.textContent = detail.join(' · ');
  } catch (err) {
    sessionDetail.textContent = `Session status unavailable (${errorCode(err)})`;
  }
}

async function ensureMetadataUrl(): Promise<string> {
  if (metadataUrl) return metadataUrl;
  const saved = await new OAuthSecureStores({ secretStore }).readMetadataUrl();
  if (saved) {
    metadataUrl = saved;
    if (!metadataInput.value) metadataInput.value = saved;
    return saved;
  }
  throw new AuthError('client_unconfigured', 'Client metadata URL is not configured');
}

function getService(url: string): NativeOAuthService {
  if (service && serviceUrl === url) return service;
  service = new NativeOAuthService({
    secretStore,
    metadataUrl: url,
    ...(ENV_DOH_ENDPOINT ? { dohEndpoint: ENV_DOH_ENDPOINT } : {}),
  });
  serviceUrl = url;
  return service;
}

async function openBrowser(url: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await Browser.open({ url });
  } else {
    window.location.assign(url);
  }
}

async function startSignIn(): Promise<void> {
  if (busy) return;
  const requestedUrl = metadataInput.value.trim();
  const handle = handleInput.value;
  if (!requestedUrl || !isClientMetadataUrl(requestedUrl)) {
    appendLog('Sign-in not started: client metadata URL must be an https URL');
    return;
  }
  if (!handle.trim()) {
    appendLog('Sign-in not started: enter a handle');
    return;
  }
  setBusy(true);
  try {
    metadataUrl = new URL(requestedUrl).href;
    const authService = getService(metadataUrl);
    appendLog('Sign-in started');
    const url = await authService.startSignIn(handle);
    appendLog('Pending sign-in state persisted');
    await openBrowser(url);
  } catch (err) {
    appendLog(`Sign-in failed (${errorCode(err)}): ${errorMessage(err)}`);
    if (err instanceof AuthError && err.code === 'secret_store_unavailable') {
      storageDetail.textContent = 'Secret store: unavailable';
    }
  } finally {
    setBusy(false);
  }
}

async function handleCallbackUrl(rawUrl: string): Promise<void> {
  if (busy) return;
  setBusy(true);
  try {
    const url = await ensureMetadataUrl();
    const authService = getService(url);
    const session = await authService.handleCallback(rawUrl);
    await setSignedIn(session);
    appendLog('Sign-in callback completed');
    void refreshSessionDetail(false);
  } catch (err) {
    appendLog(`Callback failed (${errorCode(err)}): ${errorMessage(err)}`);
  } finally {
    if (Capacitor.isNativePlatform()) {
      void Browser.close().catch(() => {});
    }
    setBusy(false);
  }
}

async function restoreExistingSession(): Promise<void> {
  let url: string;
  try {
    url = await ensureMetadataUrl();
  } catch {
    setSignedOut('Signed out');
    return;
  }
  try {
    const session = await getService(url).restoreSession();
    if (session) {
      await setSignedIn(session);
      appendLog('Session restored');
    } else {
      setSignedOut('Signed out');
      appendLog('No stored session');
    }
  } catch (err) {
    setSignedOut('Signed out');
    appendLog(`Restore failed (${errorCode(err)}): ${errorMessage(err)}`);
  }
}

async function signOut(): Promise<void> {
  if (busy) return;
  setBusy(true);
  try {
    let url: string | null = null;
    try {
      url = await ensureMetadataUrl();
    } catch {
      url = null;
    }
    const authService = url ? getService(url) : new NativeOAuthService({ secretStore });
    const result = await authService.signOut();
    setSignedOut('Signed out');
    appendLog(result.revoked ? 'Signed out; grant revoked at PDS; local secrets wiped' : 'Signed out; local secrets wiped');
    await refreshProbeDetail();
  } catch (err) {
    appendLog(`Sign-out failed (${errorCode(err)}): ${errorMessage(err)}`);
  } finally {
    setBusy(false);
  }
}

async function runStorageSelfTest(): Promise<void> {
  if (busy) return;
  setBusy(true);
  try {
    const nonce = randomHex(12);
    const key = `selftest.${nonce}`;
    const value1 = `v1-${randomHex(16)}`;
    const value2 = `v2-${randomHex(16)}`;
    await secretStore.set(key, value1);
    if ((await secretStore.get(key)) !== value1) throw new SecretStoreError('get', 'Mismatch');
    await secretStore.set(key, value2);
    if ((await secretStore.get(key)) !== value2) throw new SecretStoreError('get', 'Mismatch');
    await secretStore.remove(key);
    if ((await secretStore.get(key)) !== null) throw new SecretStoreError('get', 'Not removed');
    storageDetail.textContent = 'Secret store: self-test passed';
    appendLog('Storage self-test passed');
  } catch (err) {
    storageDetail.textContent = `Secret store: self-test failed (${errorCode(err)})`;
    appendLog(`Storage self-test failed (${errorCode(err)})`);
  } finally {
    setBusy(false);
  }
}

function randomHex(bytes: number): string {
  const data = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(data);
  return [...data].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function refreshStorageStatus(): Promise<void> {
  try {
    await secretStore.get(PROBE_SECRET_KEY);
    storageDetail.textContent = 'Secret store: available (Keystore AES-GCM)';
  } catch (err) {
    storageDetail.textContent = `Secret store: unavailable (${errorCode(err)})`;
  }
}

async function writePersistenceProbe(): Promise<void> {
  if (busy) return;
  setBusy(true);
  try {
    const stores = new OAuthSecureStores({ secretStore });
    const key = await JoseKey.generate(['ES256']);
    await secretStore.set(PROBE_SECRET_KEY, PROBE_SECRET_VALUE);
    await stores.stateStore.set(PROBE_STATE_KEY, {
      iss: 'https://probe.invalid',
      dpopKey: key,
      authMethod: { method: 'none' },
      verifier: 'probe',
      appState: 'probe',
    });
    await refreshProbeDetail();
    appendLog('Persistence probe written (test secret + pending-state entry)');
  } catch (err) {
    appendLog(`Persistence probe failed (${errorCode(err)})`);
  } finally {
    setBusy(false);
  }
}

async function refreshProbeDetail(): Promise<void> {
  try {
    const secret = await secretStore.get(PROBE_SECRET_KEY);
    const stores = new OAuthSecureStores({ secretStore });
    const state = await stores.stateStore.get(PROBE_STATE_KEY);
    const secretOk = secret === PROBE_SECRET_VALUE;
    const pendingOk = Boolean(
      state && state.iss === 'https://probe.invalid' && state.verifier === 'probe' && state.dpopKey.isPrivate,
    );
    if (!secretOk && !pendingOk) {
      probeDetail.textContent = 'Persistence probe: not present';
    } else {
      probeDetail.textContent = `Persistence probe: secret ${secretOk ? 'present' : 'missing'}, pending state ${pendingOk ? 'present (decrypted)' : 'missing'}`;
    }
  } catch (err) {
    probeDetail.textContent = `Persistence probe: unreadable (${errorCode(err)})`;
  }
}

signInButton.addEventListener('click', () => void startSignIn());
checkButton.addEventListener('click', () => void refreshSessionDetail(false));
restoreButton.addEventListener('click', () => void restoreExistingSession());
signOutButton.addEventListener('click', () => void signOut());
selfTestButton.addEventListener('click', () => void runStorageSelfTest());
probeWriteButton.addEventListener('click', () => void writePersistenceProbe());

async function boot(): Promise<void> {
  setBusy(true);
  try {
    if (!metadataUrl) {
      try {
        const saved = await new OAuthSecureStores({ secretStore }).readMetadataUrl();
        if (saved) {
          metadataUrl = saved;
          metadataInput.value = saved;
        }
      } catch {
        // ignore; metadata URL can still be entered manually
      }
    }
    void refreshStorageStatus();
    await refreshProbeDetail();
    if (Capacitor.isNativePlatform()) {
      await App.addListener('appUrlOpen', (event) => {
        if (parseCallbackUrl(event.url)) void handleCallbackUrl(event.url);
      });
      const launch = await App.getLaunchUrl().catch(() => null);
      if (launch?.url && parseCallbackUrl(launch.url)) {
        setBusy(false);
        await handleCallbackUrl(launch.url);
        return;
      }
    }
    await restoreExistingSession();
  } catch (err) {
    appendLog(`Startup failed (${errorCode(err)})`);
    void refreshProbeDetail();
  } finally {
    setBusy(false);
  }
}

void boot();
