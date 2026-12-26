import { describe, expect, it } from 'vitest';
import {
  DESIGN_TOKENS_STYLE_ID,
  applyDesignTokens,
  buildTokenCss,
  designTokens,
  formatTokenValue,
  kebabTokenName,
} from '../src/tokens';

describe('design tokens for the native shell', () => {
  it('imports design/tokens.json and emits light + dark custom properties', () => {
    const css = buildTokenCss();
    expect(css).toContain(':root {');
    expect(css).toContain('@media (prefers-color-scheme: dark)');
    expect(css).toContain('--color-bg: #faf4ed;');
    expect(css).toContain('--color-surface: #fffaf3;');
    expect(css).toContain('--color-berry: #933e6e;');
    expect(css).toContain('--palette-light-surface: #fffaf3;');
    expect(css).toContain('--glass-fill: rgba(255, 250, 243, 0.82);');
    expect(css).toContain('--radius-card: 26px;');
    expect(css).toContain('--typography-family-ui: "DM Mono", ui-monospace, monospace;');
    expect(css).toContain('--typography-size-wordmark-mobile: 1.25rem;');
    expect(css).toContain('--elevation-sheet: 0 -12px 32px rgba(87, 82, 121, 0.16);');
    expect(css).toContain('--size-profile-avatar: 32px;');

    const darkStart = css.indexOf('@media (prefers-color-scheme: dark)');
    const dark = css.slice(darkStart);
    expect(dark).toContain('--color-bg: #191724;');
    expect(dark).toContain('--color-surface: #1f1d2e;');
    expect(dark).toContain('--glass-fill: rgba(31, 29, 46, 0.82);');
    expect(dark).toContain('--elevation-sheet: 0 -12px 32px rgba(7, 6, 12, 0.5);');
  });

  it('uses the same token values as design/tokens.json', () => {
    const palette = (designTokens.palette.light.bg as { $value: string }).$value;
    expect(palette).toBe('#faf4ed');
    const darkBg = (designTokens.palette.dark.bg as { $value: string }).$value;
    expect(darkBg).toBe('#191724');
    expect(kebabTokenName('profileAvatar')).toBe('profile-avatar');
    expect(kebabTokenName('sizeWordmarkMobile')).toBe('size-wordmark-mobile');
    expect(formatTokenValue({ $type: 'cubicBezier', $value: [0.22, 1, 0.36, 1] })).toBe(
      'cubic-bezier(0.22, 1, 0.36, 1)',
    );
    expect(formatTokenValue({ $type: 'fontFamily', $value: ['Space Mono', 'monospace'] })).toBe(
      '"Space Mono", monospace',
    );
  });

  it('injects one style element with the generated token CSS', () => {
    const appended: unknown[] = [];
    const existing: { textContent: string } | null = null;
    const doc = {
      getElementById(id: string) {
        expect(id).toBe(DESIGN_TOKENS_STYLE_ID);
        return existing;
      },
      createElement(tag: string) {
        expect(tag).toBe('style');
        const element = { id: '', textContent: '' };
        appended.push(element);
        return element;
      },
      head: { appendChild() {} },
    } as unknown as Document;
    const style = applyDesignTokens(doc);
    expect(style.id).toBe(DESIGN_TOKENS_STYLE_ID);
    expect(style.textContent).toContain('--color-bg: #faf4ed;');
    expect(appended).toHaveLength(1);
  });
});
