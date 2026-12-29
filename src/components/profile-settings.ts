// D46 profile settings panel runtime: palette + gentle-motion controls scoped
// per `[data-settings-panel]` root. Uses Base's window.__chatmoTheme when
// present (production) and falls back to root dataset/cookies in dev previews.
// Tests: profile-hub-tabs.unit.test.ts.
import { registerPageRuntime } from '../layouts/page-runtime';

const PALETTE_LABELS: Record<string, string> = {
  'pearl-dark': 'Pearl-nebula · dark',
  'pearl-light': 'Pearl-nebula · light',
  'sunfade-dark': 'Sunfade · dark',
  'sunfade-light': 'Sunfade · light',
};

interface ChatmoThemeApi {
  getPalette(): string;
  setPalette(name: string): void;
  getReducedMotion(): boolean;
  setReducedMotion(reduced: boolean): void;
}

type ThemeWindow = Window & { __chatmoTheme?: ChatmoThemeApi };

function themeApi(doc: Document): ChatmoThemeApi | undefined {
  return (doc.defaultView as ThemeWindow | null)?.__chatmoTheme;
}

function readCookie(doc: Document, name: string): string | null {
  const prefix = `${name}=`;
  for (const part of doc.cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) return decodeURIComponent(trimmed.slice(prefix.length));
  }
  return null;
}

function writeCookie(doc: Document, name: string, value: string): void {
  doc.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=31536000; samesite=lax`;
}

function currentPalette(doc: Document, api?: ChatmoThemeApi): string {
  const fromApi = api?.getPalette();
  if (fromApi && fromApi in PALETTE_LABELS) return fromApi;
  const fromDataset = doc.documentElement.dataset.palette;
  if (fromDataset && fromDataset in PALETTE_LABELS) return fromDataset;
  const fromCookie = readCookie(doc, 'chatmo_palette');
  if (fromCookie && fromCookie in PALETTE_LABELS) return fromCookie;
  // Match the stylesheet default when no Base bootstrap or toolbar set the root.
  return 'pearl-dark';
}

function currentReducedMotion(doc: Document, api?: ChatmoThemeApi): boolean {
  if (api) return api.getReducedMotion();
  return doc.documentElement.dataset.reducedMotion === 'true';
}

function syncPanel(root: HTMLElement, doc: Document, api?: ChatmoThemeApi): void {
  const palette = currentPalette(doc, api);
  const reduced = currentReducedMotion(doc, api);
  const label = root.querySelector<HTMLElement>('[data-settings-palette-label]');
  if (label) label.textContent = PALETTE_LABELS[palette] ?? palette;
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-palette-choice]')) {
    button.setAttribute('aria-pressed', button.dataset.paletteChoice === palette ? 'true' : 'false');
  }
  const motion = root.querySelector<HTMLButtonElement>('[data-motion-toggle]');
  if (motion) motion.setAttribute('aria-checked', reduced ? 'true' : 'false');
}

export function syncProfileSettings(doc: Document): void {
  const api = themeApi(doc);
  for (const root of doc.querySelectorAll<HTMLElement>('[data-settings-panel]')) {
    syncPanel(root, doc, api);
  }
}

function applyPalette(doc: Document, palette: string): void {
  if (!(palette in PALETTE_LABELS)) return;
  const api = themeApi(doc);
  if (api) {
    api.setPalette(palette);
  } else {
    doc.documentElement.dataset.palette = palette;
    writeCookie(doc, 'chatmo_palette', palette);
  }
  syncProfileSettings(doc);
}

function applyReducedMotion(doc: Document, reduced: boolean): void {
  const api = themeApi(doc);
  if (api) {
    api.setReducedMotion(reduced);
  } else {
    doc.documentElement.dataset.reducedMotion = reduced ? 'true' : 'false';
    writeCookie(doc, 'chatmo_motion', reduced ? 'gentle' : 'default');
  }
  syncProfileSettings(doc);
}

export function initProfileSettings(): void {
  registerPageRuntime('profile-settings', (doc) => {
    doc.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const paletteButton = target.closest<HTMLButtonElement>('[data-palette-choice]');
      if (paletteButton?.dataset.paletteChoice) {
        applyPalette(doc, paletteButton.dataset.paletteChoice);
        return;
      }
      const motionButton = target.closest<HTMLButtonElement>('[data-motion-toggle]');
      if (motionButton) {
        const api = themeApi(doc);
        applyReducedMotion(doc, !currentReducedMotion(doc, api));
      }
    });
    doc.addEventListener('astro:page-load', () => syncProfileSettings(doc));
    doc.defaultView?.addEventListener('chatmo:palette-change', () => syncProfileSettings(doc));
    doc.defaultView?.addEventListener('chatmo:motion-change', () => syncProfileSettings(doc));
    syncProfileSettings(doc);
  });
}
