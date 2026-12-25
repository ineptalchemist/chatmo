import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

function read(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
}

const config = JSON.parse(read('../capacitor.config.json')) as {
  loggingBehavior?: string;
  server?: Record<string, unknown>;
  android?: Record<string, unknown>;
};
const manifest = read('../android/app/src/main/AndroidManifest.xml');
const buildGradle = read('../android/app/build.gradle');
const mainActivity = read('../android/app/src/main/java/space/chatmo/MainActivity.java');
const lockClient = read('../android/app/src/main/java/space/chatmo/NavigationLockWebViewClient.java');

describe('native release hardening contract (#93 slice 2)', () => {
  it('disables Capacitor bridge logging and navigation allowlists', () => {
    expect(config.loggingBehavior).toBe('none');
    expect(config.server).toMatchObject({
      androidScheme: 'https',
      cleartext: false,
      allowNavigation: [],
    });
    expect(config.android).toMatchObject({
      allowMixedContent: false,
      webContentsDebuggingEnabled: false,
      loggingBehavior: 'none',
    });
  });

  it('declares both the custom-scheme callback and the verified https App Link', () => {
    expect(manifest).toContain('android:allowBackup="false"');
    expect(manifest).toContain('android:usesCleartextTraffic="false"');
    expect(manifest).toContain('android:fullBackupContent="false"');
    expect(manifest).not.toContain('android:host="*"');
    expect(manifest).not.toContain('android:pathPattern');
    expect(manifest).toContain('android:scheme="space.chatmo"');
    expect(manifest).toContain('android:path="/callback"');
    expect(manifest).toMatch(/<intent-filter android:autoVerify="true">/);
    expect(manifest).toContain('android:scheme="https"');
    expect(manifest).toContain('android:host="chatmo.space"');
    expect(manifest).toContain('android:pathPrefix="/native/callback"');
  });

  it('locks the WebView to the app bundle origin and keeps its hardening settings', () => {
    expect(mainActivity).toContain('setAllowFileAccess(false)');
    expect(mainActivity).toContain('setAllowContentAccess(false)');
    expect(mainActivity).toContain('setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW)');
    expect(mainActivity).toContain('setJavaScriptCanOpenWindowsAutomatically(false)');
    expect(mainActivity).toContain('setSupportMultipleWindows(false)');
    expect(mainActivity).toContain('setSafeBrowsingEnabled(true)');
    expect(mainActivity).toContain('setWebContentsDebuggingEnabled(false)');
    expect(mainActivity).toContain('bridge.setWebViewClient(new NavigationLockWebViewClient(bridge))');
    expect(lockClient).toContain('extends BridgeWebViewClient');
    expect(lockClient).toContain('shouldOverrideUrlLoading');
    expect(lockClient).toContain('getAppUrl()');
    expect(lockClient).toContain('return true;');
  });

  it('keeps release non-debuggable, minified and environment-signed', () => {
    expect(buildGradle).toContain('debuggable false');
    expect(buildGradle).toContain('minifyEnabled true');
    expect(buildGradle).toContain('shrinkResources true');
    for (const name of [
      'CHATMO_RELEASE_KEYSTORE',
      'CHATMO_RELEASE_KEYSTORE_PASSWORD',
      'CHATMO_RELEASE_KEY_ALIAS',
      'CHATMO_RELEASE_KEY_PASSWORD',
    ]) {
      expect(buildGradle).toContain(name);
    }
    expect(buildGradle).not.toMatch(/storePassword\s+["'][^"']+["']/);
    expect(buildGradle).not.toMatch(/keyPassword\s+["'][^"']+["']/);
  });

  it('has no console logging of callback URLs, codes or tokens in native source', () => {
    const dir = fileURLToPath(new URL('../src', import.meta.url));
    const files = readdirSync(dir).filter((name) => name.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = read(`../src/${file}`);
      expect(source).not.toMatch(/\bconsole\.(log|info|debug|warn|error)\s*\(/);
    }
    for (const java of [mainActivity, lockClient]) {
      expect(java).not.toMatch(/\bLog\.[vdiew]\s*\(/);
      expect(java).not.toContain('System.out');
    }
  });
});
