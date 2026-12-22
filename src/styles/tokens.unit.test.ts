import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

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

const tokens = JSON.parse(
  await readFile(path.join(ROOT, 'design', 'tokens.json'), 'utf8'),
) as {
  palette: Record<'light' | 'dark', Record<string, Token>>;
  gradient: { camera: Record<string, Token>; art: Record<string, Token> };
  glass: { scrim: Record<string, Token> };
  typography: Record<string, Token>;
  space: Record<string, Token>;
  radius: Record<string, Token>;
  border: Record<string, Token>;
  elevation: Record<string, Token>;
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
    expect(tokens.space['1'].$value).toBe('4px');
    expect(tokens.radius.card.$value).toBe('26px');
    expect(tokens.border.widthStrong.$value).toBe('2px');
    expect(tokens.elevation.dock.$type).toBe('shadow');
    expect(tokens.motion.easeOut.$value).toEqual([0.22, 1, 0.36, 1]);
    expect(tokens.size.hitTarget.$value).toBe('44px');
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
    // docs/design.md prints 6.66 for light accent-ink on berry; surface-on-berry
    // computes to 6.41 (still AA). Pinned to the computed value; see report.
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

  it('caption surface stays readable over the ink scrim on fixture art hills', () => {
    const surface = palette('light').surface;
    const scrimValue = tokens.glass.scrim.card.$value as string;
    for (const key of ['duskHill', 'seaHill', 'gardenHill']) {
      const hill = tokens.gradient.art[key].$value as string;
      const composite = compositeOver(scrimValue, hill);
      expect(contrast(surface, composite)).toBeGreaterThanOrEqual(4.5);
    }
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
      '--glass-scrim-card: rgba(25, 23, 36, 0.45);',
      '--gradient-camera: var(--gradient-camera-light);',
      '--gradient-camera-angle: 135deg;',
      '--gradient-art-dusk-top: #8775ab;',
      '--typography-family-wordmark: "Space Mono", ui-monospace, monospace;',
      '--typography-family-ui: "DM Mono", ui-monospace, monospace;',
      '--typography-size-wordmark: 24px;',
      '--typography-weight-bold: 700;',
      '--typography-line-height-body: 1.5;',
      '--space-1: 4px;',
      '--radius-card: 26px;',
      '--border-width: 1px;',
      '--border-width-strong: 2px;',
      '--elevation-dock: 0 8px 24px rgba(25, 23, 36, 0.12);',
      '--motion-rail-step: 320ms;',
      '--motion-ease-out: cubic-bezier(0.22, 1, 0.36, 1);',
      '--motion-ease-snap: proximity;',
      '--size-hit-target: 44px;',
      '--bg: var(--color-bg);',
      '--accent-ink: var(--color-surface);',
      '--radius-md: var(--radius-card);',
      '--text-sm: var(--typography-size-body);',
      '--shadow-overlay: var(--elevation-dock);',
      '--measure: 40rem;',
    ];
    for (const token of required) expect(css, token).toContain(token);

    const darkBlock = css.slice(css.indexOf('@media (prefers-color-scheme: dark)'));
    expect(darkBlock).toContain('--color-bg: #191724;');
    expect(darkBlock).toContain('--color-text: #e0def4;');
    expect(darkBlock).toContain('--glass-fill: rgba(31, 29, 46, 0.82);');
    expect(darkBlock).toContain('--gradient-camera: var(--gradient-camera-dark);');
  });
});
