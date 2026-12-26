// Native app entry (D38 slice D): wires the release onboarding/rail/story/
// comments flow to the D36 OAuth service and D38 data runtime. Production
// client metadata is compiled in (config.ts); diagnostics and the storage
// probe are gone from the release UI. Never renders tokens, callback URLs or
// secrets.
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import './style.css';
import { NativeOAuthService, parseCallbackUrl } from './oauth-client';
import { createNativeSecretStore } from './secret-store';
import { resolveClientMetadataUrl, resolveDohEndpoint } from './config';
import { applyDesignTokens } from './tokens';
import { AppController } from './screens/app';
import { createStoryRuntime } from './screens/story-runtime';

const metadataUrl = resolveClientMetadataUrl(import.meta.env.VITE_CHATMO_CLIENT_METADATA_URL ?? '');
const dohEndpoint = resolveDohEndpoint(import.meta.env.VITE_CHATMO_DOH_ENDPOINT ?? '');
const secretStore = createNativeSecretStore();
const auth = new NativeOAuthService({
  secretStore,
  metadataUrl,
  ...(dohEndpoint ? { dohEndpoint } : {}),
});

const root = document.getElementById('app');
if (!root) throw new Error('missing #app root');

applyDesignTokens(document);

async function openBrowser(url: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await Browser.open({ url });
  } else {
    window.location.assign(url);
  }
}

async function closeBrowser(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Browser.close();
    } catch {
      // the Custom Tab may already be closed
    }
  }
}

const controller = new AppController({
  root,
  auth,
  createRuntime: (session) => createStoryRuntime(session),
  openBrowser,
  closeBrowser,
  now: () => Date.now(),
  isOffline: () => typeof navigator !== 'undefined' && navigator.onLine === false,
});

async function boot(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await App.addListener('appUrlOpen', (event) => {
      if (parseCallbackUrl(event.url)) void controller.handleCallbackUrl(event.url);
    });
    await App.addListener('appStateChange', (state) => {
      if (state.isActive) controller.refreshOnResume();
    });
    await App.addListener('backButton', () => {
      if (!controller.goBack()) void App.exitApp();
    });
    const launch = await App.getLaunchUrl().catch(() => null);
    if (launch?.url && parseCallbackUrl(launch.url)) {
      await controller.handleCallbackUrl(launch.url);
      return;
    }
  }
  await controller.start();
}

void boot();
