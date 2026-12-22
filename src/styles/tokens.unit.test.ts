import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildTokensCss } from '../../scripts/build-tokens.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

interface Token {
  $type: string;
  $value: unknown;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function linear(channel: number): number {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

function compositeOver(rgba: string, bgHex: string): string {
  const m = rgba.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error(`not an rgba colour: ${rgba}`);
  const [r, g, b, a = 1] = m[1].split(',').map((part) => parseFloat(part.trim()));
  const [br, bg, bb] = hexToRgb(bgHex);
  const mix = [r * a + br * (1 - a), g * a + bg * (1 - a), b * a + bb * (1 - a)];
  return `#${mix.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

function kebab(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
}

const tokens = JSON.parse(await readFile(path.join(ROOT, 'design', 'tokens.json'), 'utf8')) as {
  palette: Record<'light' | 'dark', Record<string, Token>>;
  gradient: { camera: Record<string, Token>; art: Record<string, Token> };
  glass: {
    light: Record<string, Token>;
    dark: Record<string, Token>;
    scrim: Record<string, Token>;
    pill: Record<string, Token>;
  };
  typography: Record<string, Token>;
  space: Record<string, Token>;
  radius: Record<string, Token>;
  border: Record<string, Token>;
  elevation: {
    dock: Token;
    glow: Token;
    desktop?: Record<string, Token>;
    dark?: { dock: Token; glow: Token; desktop?: Record<string, Token> };
  };
  motion: Record<string, Token>;
  size: Record<string, Token>;
};

function palette(theme: 'light' | 'dark'): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, token] of Object.entries(tokens.palette[theme])) {
    if (key.startsWith('$')) continue;
    out[key] = token.$value as string;
  }
  return out;
}

describe('design token source', () => {
  it('parses the DTCG document and includes the contract groups', () => {
    expect(tokens.palette.light.bg.$value).toBe('#faf4ed');
    expect(tokens.palette.dark.bg.$value).toBe('#191724');
    expect((tokens.typography.familyWordmark as Token).$value).toEqual([
      'Space Mono',
      'ui-monospace',
      'monospace',
    ]);
    expect(tokens.typography.familyUi.$value).toEqual(['DM Mono', 'ui-monospace', 'monospace']);
    expect(tokens.typography.weightBold.$value).toBe(700);
    expect(tokens.typography.sizeInput.$value).toBe('16px');
    expect(tokens.space['1'].$value).toBe('4px');
    expect(tokens.radius.card.$value).toBe('26px');
    expect(tokens.radius.cardDesktop.$value).toBe('30px');
    expect(tokens.border.widthStrong.$value).toBe('2px');
    expect(tokens.elevation.dock.$type).toBe('shadow');
    expect(tokens.elevation.dark?.dock.$value).toBe('0 8px 24px rgba(0, 0, 0, 0.35)');
    expect(tokens.elevation.desktop?.card.$value).toBe('0 24px 52px rgba(87, 82, 121, 0.16)');
    expect(tokens.elevation.dark?.desktop?.card.$value).toBe('0 24px 52px rgba(7, 6, 12, 0.5)');
    expect(tokens.motion.easeOut.$value).toEqual([0.22, 1, 0.36, 1]);
    expect(tokens.size.hitTarget.$value).toBe('44px');
    expect(tokens.size.closeButtonMobile.$value).toBe('32px');
    expect(tokens.size.cardExpandedDesktopW.$value).toBe('1000px');
    expect(tokens.size.cardExpandedDesktopH.$value).toBe('640px');
    expect(tokens.size.cardExpandedDesktopX.$value).toBe('220px');
    expect(tokens.size.cardExpandedDesktopY.$value).toBe('112px');
    expect(tokens.size.commentBarDesktopW.$value).toBe('1000px');
    expect(tokens.size.commentBarDesktopH.$value).toBe('64px');
    expect(tokens.size.commentBarDesktopY.$value).toBe('772px');
    expect(tokens.size.nameplateAvatar.$value).toBe('44px');
    expect(tokens.size.commentAvatar.$value).toBe('24px');
    expect(tokens.size.commentsW.$value).toBe('260px');
    expect(tokens.size.commentsTop.$value).toBe('82px');
    expect(tokens.size.commentsRight.$value).toBe('24px');
    expect(tokens.size.scrimTopH.$value).toBe('140px');
    expect(tokens.size.scrimBottomH.$value).toBe('240px');
    expect(tokens.size.scrimRightW.$value).toBe('300px');
    expect(tokens.typography.sizeNameplate.$value).toBe('20px');
    expect(tokens.typography.sizeEyebrow.$value).toBe('9px');
    expect(tokens.typography.sizeComment.$value).toBe('11.5px');
    expect(tokens.typography.sizeDescription.$value).toBe('13px');
    expect(tokens.size.measure.$value).toBe('40rem');
    expect(tokens.size.focusOffset.$value).toBe('2px');
    expect(tokens.glass.scrim.card.$value).toBe('rgba(25, 23, 36, 0.68)');
    expect(tokens.glass.scrim.top.$value).toBe('rgba(25, 23, 36, 0.72)');
    expect(tokens.glass.scrim.bottom.$value).toBe('rgba(25, 23, 36, 0.76)');
    expect(tokens.glass.scrim.right.$value).toBe('rgba(25, 23, 36, 0.72)');
    expect(tokens.glass.pill.time.$value).toBe('rgba(25, 23, 36, 0.68)');
    expect(tokens.glass.pill.timeUrgent.$value).toBe('rgba(25, 23, 36, 0.78)');
  });
});

describe('WCAG AA contrast pairs from docs/design.md', () => {
  // Rounded to two decimals, matching the table in docs/design.md. Target
  // ratios: 4.5:1 normal text, 3:1 large text / non-text UI boundaries.
  const cases: Array<{
    name: string;
    theme: 'light' | 'dark';
    fg: string;
    bg: string;
    min: number;
    documented: number;
  }> = [
    { name: 'text on bg', theme: 'light', fg: 'text', bg: 'bg', min: 4.5, documented: 6.66 },
    { name: 'text on surface', theme: 'light', fg: 'text', bg: 'surface', min: 4.5, documented: 7.0 },
    { name: 'muted on bg', theme: 'light', fg: 'muted', bg: 'bg', min: 4.5, documented: 4.72 },
    { name: 'muted on surface', theme: 'light', fg: 'muted', bg: 'surface', min: 4.5, documented: 4.96 },
    { name: 'berry on bg', theme: 'light', fg: 'berry', bg: 'bg', min: 4.5, documented: 6.09 },
    { name: 'berry on surface', theme: 'light', fg: 'berry', bg: 'surface', min: 4.5, documented: 6.41 },
    { name: 'accent-ink on berry', theme: 'light', fg: 'surface', bg: 'berry', min: 4.5, documented: 6.41 },
    { name: 'rose.strong on bg (large/UI)', theme: 'light', fg: 'roseStrong', bg: 'bg', min: 3, documented: 3.84 },
    { name: 'boundary on bg (non-text)', theme: 'light', fg: 'boundary', bg: 'bg', min: 3, documented: 3.36 },
    { name: 'boundary on surface (non-text)', theme: 'light', fg: 'boundary', bg: 'surface', min: 3, documented: 3.53 },
    { name: 'danger on danger.bg', theme: 'light', fg: 'danger', bg: 'dangerBg', min: 4.5, documented: 5.71 },
    { name: 'text on bg', theme: 'dark', fg: 'text', bg: 'bg', min: 4.5, documented: 13.39 },
    { name: 'text on surface', theme: 'dark', fg: 'text', bg: 'surface', min: 4.5, documented: 12.5 },
    { name: 'muted on bg', theme: 'dark', fg: 'muted', bg: 'bg', min: 4.5, documented: 5.48 },
    { name: 'muted on surface', theme: 'dark', fg: 'muted', bg: 'surface', min: 4.5, documented: 5.12 },
    { name: 'berry on bg', theme: 'dark', fg: 'berry', bg: 'bg', min: 4.5, documented: 7.5 },
    { name: 'berry on surface', theme: 'dark', fg: 'berry', bg: 'surface', min: 4.5, documented: 7.0 },
    { name: 'accent-ink on berry', theme: 'dark', fg: 'surface', bg: 'berry', min: 4.5, documented: 7.0 },
    { name: 'rose.strong on bg', theme: 'dark', fg: 'roseStrong', bg: 'bg', min: 4.5, documented: 6.07 },
    { name: 'boundary on bg (non-text)', theme: 'dark', fg: 'boundary', bg: 'bg', min: 3, documented: 4.31 },
    { name: 'boundary on surface (non-text)', theme: 'dark', fg: 'boundary', bg: 'surface', min: 3, documented: 4.03 },
    { name: 'danger on danger.bg', theme: 'dark', fg: 'danger', bg: 'dangerBg', min: 4.5, documented: 5.52 },
  ];

  for (const c of cases) {
    it(`${c.theme}: ${c.name}`, () => {
      const p = palette(c.theme);
      const actual = contrast(p[c.fg], p[c.bg]);
      expect(actual).toBeGreaterThanOrEqual(c.min);
      expect(Number(actual.toFixed(2))).toBe(c.documented);
    });
  }

  it('every light palette role has a dark counterpart', () => {
    const lightRoles = Object.keys(tokens.palette.light).filter((key) => !key.startsWith('$'));
    const darkRoles = new Set(
      Object.keys(tokens.palette.dark).filter((key) => !key.startsWith('$')),
    );
    for (const role of lightRoles) {
      expect(darkRoles.has(role), `palette.dark.${role}`).toBe(true);
    }
  });

  it('camera gradient glyph ink passes AA at both stops in both themes', () => {
    for (const theme of ['light', 'dark'] as const) {
      const p = palette(theme);
      const from = tokens.gradient.camera[`${theme}From`].$value as string;
      const to = tokens.gradient.camera[`${theme}To`].$value as string;
      const [fromRatio, toRatio] = [contrast(p.ink, from), contrast(p.ink, to)];
      expect(fromRatio).toBeGreaterThanOrEqual(4.5);
      expect(toRatio).toBeGreaterThanOrEqual(4.5);
      if (theme === 'light') {
        expect(Number(fromRatio.toFixed(2))).toBe(6.21);
        expect(Number(toRatio.toFixed(2))).toBe(4.66);
      } else {
        expect(Number(fromRatio.toFixed(2))).toBe(10.45);
        expect(Number(toRatio.toFixed(2))).toBe(8.43);
      }
    }
  });

  it('glass text roles pass AA over each theme composite fill', () => {
    const documented: Record<'light' | 'dark', Record<'text' | 'berry' | 'muted', number>> = {
      light: { text: 6.94, berry: 6.35, muted: 4.92 },
      dark: { text: 12.66, berry: 7.09, muted: 5.18 },
    };
    for (const theme of ['light', 'dark'] as const) {
      const p = palette(theme);
      const fill = tokens.glass[theme].fill.$value as string;
      const composite = compositeOver(fill, p.bg);
      for (const role of ['text', 'berry', 'muted'] as const) {
        const ratio = contrast(p[role], composite);
        expect(ratio).toBeGreaterThanOrEqual(4.5);
        expect(Number(ratio.toFixed(2))).toBe(documented[theme][role]);
      }
    }
  });

  it('caption scrim and time pills pass AA over a pure white photo (worst case)', () => {
    const surface = palette('light').surface;
    const white = '#ffffff';
    const cases: Array<[string, string, number]> = [
      ['scrim.card', tokens.glass.scrim.card.$value as string, 5.86],
      ['pill.time', tokens.glass.pill.time.$value as string, 5.86],
      ['pill.timeUrgent', tokens.glass.pill.timeUrgent.$value as string, 8.37],
    ];
    for (const [name, alpha, documented] of cases) {
      const composite = compositeOver(alpha, white);
      const ratio = contrast(surface, composite);
      expect(ratio, name).toBeGreaterThanOrEqual(4.5);
      expect(Number(ratio.toFixed(2)), name).toBe(documented);
    }
  });

  it('caption surface stays readable over the ink scrim on fixture art hills', () => {
    const surface = palette('light').surface;
    const scrimValue = tokens.glass.scrim.card.$value as string;
    for (const key of ['duskHill', 'duskHillFar', 'seaHill', 'gardenHill']) {
      const hill = tokens.gradient.art[key].$value as string;
      const composite = compositeOver(scrimValue, hill);
      const ratio = contrast(surface, composite);
      expect(ratio, key).toBeGreaterThanOrEqual(4.5);
      expect(Number(ratio.toFixed(2)), key).toBeGreaterThanOrEqual(14.02);
    }
  });

  it('desktop v2 overlay text stays inside the full-alpha scrim zone in every text region', () => {
    const px = (value: unknown) => parseFloat(String(value));
    const percent = (value: unknown) => parseFloat(String(value)) / 100;

    // Top scrim: the name plate (insetY + 44px avatar) must end before the
    // full-alpha hold stop.
    const topH = px(tokens.size.scrimTopH.$value);
    const topHold = percent(tokens.size.scrimTopSolid.$value);
    const nameplateBottom =
      px(tokens.size.nameplateInsetY.$value) + px(tokens.size.nameplateAvatar.$value);
    expect(topHold).toBeGreaterThan(0);
    expect(topHold).toBeLessThanOrEqual(1);
    expect(nameplateBottom).toBeLessThanOrEqual(topH * topHold);

    // Bottom scrim: worst-case ALT TEXT block = 200 graphemes wrapping at the
    // 520px text width (monospace advance ~0.6em) must start at or below the
    // full-alpha stop (measured from the scrim's top edge).
    const cardH = px(tokens.size.cardExpandedDesktopH.$value);
    const bottomH = px(tokens.size.scrimBottomH.$value);
    const bottomHold = percent(tokens.size.scrimBottomSolid.$value);
    const descSize = px(tokens.typography.sizeDescription.$value);
    const descLineHeight = tokens.typography.lineHeightDescription.$value as number;
    const eyebrowH =
      px(tokens.typography.sizeEyebrow.$value) *
      (tokens.typography.lineHeightTight.$value as number);
    const charsPerLine = Math.floor(px(tokens.size.altTextW.$value) / (descSize * 0.6));
    const maxLines = Math.ceil(200 / charsPerLine);
    const altBlockH =
      px(tokens.size.altEyebrowGap.$value) + eyebrowH + maxLines * descSize * descLineHeight;
    const altTopInScrim =
      cardH - px(tokens.size.altTextBottom.$value) - altBlockH - (cardH - bottomH);
    expect(altTopInScrim).toBeGreaterThanOrEqual(bottomH * bottomHold);

    // Right scrim: the comments column starts (commentsRight + commentsW) in
    // from the card's right edge; that point must be past the full-alpha stop.
    const rightW = px(tokens.size.scrimRightW.$value);
    const rightHold = percent(tokens.size.scrimRightSolid.$value);
    const commentsLeftInScrim =
      rightW - (px(tokens.size.commentsRight.$value) + px(tokens.size.commentsW.$value));
    expect(commentsLeftInScrim).toBeGreaterThanOrEqual(rightW * rightHold);
  });

  it('desktop v2 overlay scrims pass AA over a pure white photo (worst case)', () => {
    const surface = palette('light').surface;
    const white = '#ffffff';
    const cases: Array<[string, string, number]> = [
      ['scrim.top (name plate)', tokens.glass.scrim.top.$value as string, 6.76],
      ['scrim.bottom (ALT TEXT)', tokens.glass.scrim.bottom.$value as string, 7.77],
      ['scrim.right (comments column)', tokens.glass.scrim.right.$value as string, 6.76],
    ];
    for (const [name, alpha, documented] of cases) {
      const composite = compositeOver(alpha, white);
      const ratio = contrast(surface, composite);
      expect(ratio, name).toBeGreaterThanOrEqual(4.5);
      expect(Number(ratio.toFixed(2)), name).toBe(documented);
    }
  });
});

describe('self-hosted fonts', () => {
  it('declares @font-face files that exist and match the shipped weights', async () => {
    const globalCss = await readFile(path.join(ROOT, 'src', 'styles', 'global.css'), 'utf8');
    const faces = [...globalCss.matchAll(/@font-face\s*\{([^}]+)\}/g)].map((match) => {
      const block = match[1];
      const family = block.match(/font-family:\s*"([^"]+)"/)?.[1];
      const weight = Number(block.match(/font-weight:\s*(\d+)/)?.[1]);
      const url = block.match(/url\("([^"]+)"\)/)?.[1];
      return { family, weight, url };
    });

    expect(faces).toHaveLength(4);
    const expected: Record<string, string> = {
      'Space Mono:700': 'SpaceMono-Bold.woff2',
      'DM Mono:400': 'DMMono-Regular.woff2',
      'DM Mono:500': 'DMMono-Medium.woff2',
      'DM Mono:700': 'DMMono-Medium.woff2',
    };
    for (const face of faces) {
      expect(face.family, 'font-family').toBeTruthy();
      expect(face.url, 'src url').toBeTruthy();
      expect(face.url, 'src url').toMatch(/^\/fonts\/.+\.woff2$/);
      expect(expected[`${face.family}:${face.weight}`]).toBe(path.basename(face.url ?? ''));
      expect(existsSync(path.join(ROOT, 'public', (face.url ?? '').replace(/^\//, '')))).toBe(true);
    }

    expect(
      faces.some(
        (face) =>
          face.family === (tokens.typography.familyWordmark.$value as string[])[0] &&
          face.weight === tokens.typography.weightBold.$value,
      ),
    ).toBe(true);
    expect(
      faces.some(
        (face) =>
          face.family === (tokens.typography.familyUi.$value as string[])[0] &&
          face.weight === tokens.typography.weightRegular.$value,
      ),
    ).toBe(true);
    expect(
      faces.some(
        (face) =>
          face.family === (tokens.typography.familyUi.$value as string[])[0] &&
          face.weight === tokens.typography.weightBold.$value &&
          face.url === '/fonts/DMMono-Medium.woff2',
      ),
    ).toBe(true);
  });
});

describe('token generator guards', () => {
  const clone = () => structuredClone(tokens) as any;

  it('rejects object-valued tokens with a clear error', () => {
    const bad = clone();
    bad.elevation.dock.$value = { x: 1 };
    expect(() => buildTokensCss(bad)).toThrow(/object-valued \$value/);
  });

  it('rejects unresolved {} aliases', () => {
    const bad = clone();
    bad.typography.sizeAuthor.$value = '{typography.sizeAuthor}';
    expect(() => buildTokensCss(bad)).toThrow(/unresolved alias \{typography\.sizeAuthor\}/);
  });

  it('rejects missing token groups', () => {
    const bad = clone();
    delete bad.space;
    expect(() => buildTokensCss(bad)).toThrow(/missing token group "space"/);
  });

  it('rejects unknown $type values', () => {
    const bad = clone();
    bad.radius.card.$type = 'mystery';
    expect(() => buildTokensCss(bad)).toThrow(/unknown \$type "mystery"/);
  });

  it('rejects a light role without a dark counterpart', () => {
    const bad = clone();
    delete bad.palette.dark.rose;
    expect(() => buildTokensCss(bad)).toThrow(/palette\.dark\.rose: every light role needs a dark counterpart/);
  });
});

describe('generated tokens.css', () => {
  it('is up to date with scripts/build-tokens.mjs and exposes required tokens', async () => {
    const result = spawnSync(process.execPath, ['scripts/build-tokens.mjs', '--check'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(result.status, result.stderr).toBe(0);

    const css = await readFile(path.join(ROOT, 'src', 'styles', 'tokens.css'), 'utf8');
    expect(buildTokensCss(tokens)).toBe(css);
    expect(css).toContain(
      'Generated from design/tokens.json by scripts/build-tokens.mjs; do not edit.',
    );
    expect(css).toContain('color-scheme: light dark;');
    expect(css).toContain('@media (prefers-color-scheme: dark)');

    const required = [
      '--color-bg: #faf4ed;',
      '--color-surface: #fffaf3;',
      '--color-berry: #933e6e;',
      '--color-muted-soft: #797593;',
      '--color-danger-bg: #fbf1f3;',
      '--glass-fill: rgba(255, 250, 243, 0.82);',
      '--glass-scrim-card: rgba(25, 23, 36, 0.68);',
      '--glass-scrim-top: rgba(25, 23, 36, 0.72);',
      '--glass-scrim-bottom: rgba(25, 23, 36, 0.76);',
      '--glass-scrim-right: rgba(25, 23, 36, 0.72);',
      '--glass-scrim-overlay-hairline: rgba(255, 250, 243, 0.28);',
      '--glass-pill-time: rgba(25, 23, 36, 0.68);',
      '--glass-pill-time-urgent: rgba(25, 23, 36, 0.78);',
      '--gradient-camera: var(--gradient-camera-light);',
      '--gradient-camera-angle: 135deg;',
      '--gradient-art-dusk-top: #8775ab;',
      '--typography-family-wordmark: "Space Mono", ui-monospace, monospace;',
      '--typography-family-ui: "DM Mono", ui-monospace, monospace;',
      '--typography-size-wordmark: 24px;',
      '--typography-size-input: 16px;',
      '--typography-size-nameplate: 20px;',
      '--typography-size-eyebrow: 9px;',
      '--typography-size-comment: 11.5px;',
      '--typography-size-description: 13px;',
      '--typography-letter-spacing-eyebrow: 0.8px;',
      '--typography-line-height-description: 1.55;',
      '--typography-line-height-comment: 1.35;',
      '--typography-weight-bold: 700;',
      '--typography-line-height-body: 1.5;',
      '--space-1: 4px;',
      '--radius-card: 26px;',
      '--radius-card-desktop: 30px;',
      '--border-width: 1px;',
      '--border-width-strong: 2px;',
      '--elevation-dock: 0 8px 24px rgba(25, 23, 36, 0.12);',
      '--elevation-desktop-card: 0 24px 52px rgba(87, 82, 121, 0.16);',
      '--elevation-desktop-dock: 0 12px 32px rgba(87, 82, 121, 0.16);',
      '--elevation-desktop-arrow: 0 6px 18px rgba(87, 82, 121, 0.14);',
      '--elevation-desktop-close: 0 4px 14px rgba(87, 82, 121, 0.14);',
      '--elevation-desktop-camera: 0 8px 26px rgba(144, 122, 169, 0.38);',
      '--elevation-desktop-send: 0 5px 16px rgba(144, 122, 169, 0.3);',
      '--motion-rail-step: 320ms;',
      '--motion-ease-out: cubic-bezier(0.22, 1, 0.36, 1);',
      '--motion-ease-snap: proximity;',
      '--size-hit-target: 44px;',
      '--size-close-button: 36px;',
      '--size-close-button-mobile: 32px;',
      '--size-card-expanded-desktop-w: 1000px;',
      '--size-card-expanded-desktop-h: 640px;',
      '--size-card-expanded-desktop-x: 220px;',
      '--size-card-expanded-desktop-y: 112px;',
      '--size-comment-bar-desktop-w: 1000px;',
      '--size-comment-bar-desktop-h: 64px;',
      '--size-comment-bar-desktop-y: 772px;',
      '--size-comment-bar-desktop-gap: 20px;',
      '--size-expanded-gutter-desktop: 24px;',
      '--size-expanded-desktop-bottom: 64px;',
      '--size-gutter-desktop: 56px;',
      '--size-nameplate-avatar: 44px;',
      '--size-nameplate-inset-x: 26px;',
      '--size-nameplate-inset-y: 22px;',
      '--size-comment-avatar: 24px;',
      '--size-comments-top: 82px;',
      '--size-comments-right: 24px;',
      '--size-comments-w: 260px;',
      '--size-scrim-top-h: 140px;',
      '--size-scrim-bottom-h: 240px;',
      '--size-scrim-right-w: 300px;',
      '--size-scrim-top-solid: 55%;',
      '--size-scrim-bottom-solid: 40%;',
      '--size-scrim-right-solid: 4%;',
      '--size-alt-text-left: 30px;',
      '--size-alt-text-bottom: 36px;',
      '--size-alt-text-box-w: 562px;',
      '--size-alt-text-w: 520px;',
      '--size-alt-eyebrow-gap: 6px;',
      '--size-time-pill-desktop-h: 32px;',
      '--size-time-pill-desktop-w: 92px;',
      '--size-measure: 40rem;',
      '--size-focus-offset: 2px;',
      '--bg: var(--color-bg);',
      '--accent-ink: var(--color-surface);',
      '--radius-md: var(--radius-card);',
      '--text-sm: var(--typography-size-body);',
      '--shadow-overlay: var(--elevation-dock);',
      '--measure: var(--size-measure);',
      '--focus-offset: var(--size-focus-offset);',
    ];
    for (const token of required) expect(css, token).toContain(token);

    const darkBlock = css.slice(css.indexOf('@media (prefers-color-scheme: dark)'));
    expect(darkBlock).toContain('--color-bg: #191724;');
    expect(darkBlock).toContain('--color-text: #e0def4;');
    expect(darkBlock).toContain('--color-muted-soft: #908caa;');
    expect(darkBlock).toContain('--glass-fill: rgba(31, 29, 46, 0.82);');
    expect(darkBlock).toContain('--gradient-camera: var(--gradient-camera-dark);');
    expect(darkBlock).toContain('--elevation-dock: 0 8px 24px rgba(0, 0, 0, 0.35);');
    expect(darkBlock).toContain('--elevation-glow: 0 0 0 6px rgba(235, 188, 186, 0.25);');
    expect(darkBlock).toContain('--elevation-desktop-card: 0 24px 52px rgba(7, 6, 12, 0.5);');
    expect(darkBlock).toContain('--elevation-desktop-send: 0 5px 16px rgba(196, 167, 231, 0.3);');
    for (const role of Object.keys(tokens.palette.light).filter((key) => !key.startsWith('$'))) {
      expect(darkBlock, `dark --color-${kebab(role)}`).toContain(`--color-${kebab(role)}:`);
    }
  });
});
