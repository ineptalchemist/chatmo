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

function alphaOf(rgba: string): number {
  const m = rgba.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error(`not an rgba colour: ${rgba}`);
  const parts = m[1].split(',').map((part) => parseFloat(part.trim()));
  return parts.length === 4 ? parts[3] : 1;
}

function kebab(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
}

const tokens = JSON.parse(await readFile(path.join(ROOT, 'design', 'tokens.json'), 'utf8')) as {
  palette: Record<'light' | 'dark', Record<string, Token>>;
  gradient: {
    camera: Record<string, Token>;
    compose: Record<string, Token>;
    art: Record<string, Token>;
  };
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
    sheet?: Token;
    friends?: Record<string, Token>;
    login?: Record<string, Token>;
    desktop?: Record<string, Token>;
    dark?: {
      dock: Token;
      glow: Token;
      sheet?: Token;
      friends?: Record<string, Token>;
      login?: Record<string, Token>;
      desktop?: Record<string, Token>;
    };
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
    expect(tokens.typography.sizeInput.$value).toBe('1rem');
    expect(tokens.size.dockW.$value).toBe('min(15.5rem, calc(100vw - 2rem))');
    expect(tokens.size.dockH.$value).toBe('4rem');
    expect(tokens.size.dockActiveDot.$value).toBe('0.25rem');
    expect(tokens.size.cameraButton.$value).toBe('3.5rem');
    expect(tokens.radius.dock.$value).toBe('2rem');
    expect(tokens.size.composerW.$value).toBe('350px');
    expect(tokens.space['1'].$value).toBe('4px');
    expect(tokens.radius.card.$value).toBe('26px');
    expect(tokens.radius.cardDesktop.$value).toBe('30px');
    expect(tokens.radius.panel.$value).toBe('20px');
    expect(tokens.border.widthStrong.$value).toBe('2px');
    expect(tokens.elevation.dock.$type).toBe('shadow');
    expect(tokens.elevation.sheet?.$value).toBe('0 -12px 32px rgba(87, 82, 121, 0.16)');
    expect(tokens.elevation.dark?.sheet?.$value).toBe('0 -12px 32px rgba(7, 6, 12, 0.5)');
    expect(tokens.elevation.dark?.dock.$value).toBe('0 8px 24px rgba(0, 0, 0, 0.35)');
    expect(tokens.elevation.desktop?.card.$value).toBe('0 6px 16px rgba(87, 82, 121, 0.10)');
    expect(tokens.elevation.dark?.desktop?.card.$value).toBe('0 6px 16px rgba(7, 6, 12, 0.28)');
    expect(tokens.motion.easeOut.$value).toEqual([0.22, 1, 0.36, 1]);
    expect(tokens.size.hitTarget.$value).toBe('44px');
    expect(tokens.size.closeButtonMobile.$value).toBe('32px');
    expect(tokens.size.cardExpandedTrackDesktopW.$value).toBe('920px');
    expect(tokens.size.cardExpandedTrackDesktopH.$value).toBe('584px');
    expect(tokens.size.expandedTrackGutterDesktop.$value).toBe('224px');
    expect(tokens.size.carouselGapDesktop.$value).toBe('28px');
    expect(tokens.size.cardFullscreenDesktopW.$value).toBe('1320px');
    expect(tokens.size.cardExpandedDesktopY.$value).toBe('112px');
    expect(tokens.size.expandedDesktopBottom.$value).toBe('120px');
    expect(tokens.size.commentBarDesktopH.$value).toBe('64px');
    expect(tokens.size.commentBarDesktopGap.$value).toBe('20px');
    expect(tokens.size.nameplateAvatar.$value).toBe('44px');
    expect(tokens.size.commentAvatar.$value).toBe('24px');
    expect(tokens.size.commentsW.$value).toBe('320px');
    expect(tokens.size.commentsRight.$value).toBe('24px');
    expect(tokens.size.commentsBottom.$value).toBe('20px');
    expect(tokens.size.commentsPanelMaxH.$value).toBe('220px');
    expect(tokens.size.commentsMobileMaxH.$value).toBe('254px');
    expect(tokens.size.scrimTopH.$value).toBe('112px');
    expect(tokens.size.scrimBottomH.$value).toBe('200px');
    expect(tokens.size.scrimTopSolid.$value).toBe('60%');
    expect(tokens.size.scrimBottomSolid.$value).toBe('30%');
    expect(tokens.size.scrimTopMaskSolid.$value).toBe('45%');
    expect(tokens.size.scrimTopMaskFade.$value).toBe('80%');
    expect(tokens.size.scrimBottomMaskSolid.$value).toBe('62%');
    expect(tokens.size.scrimBottomMaskFade.$value).toBe('86%');
    expect(tokens.size.inactiveSlideScale.$value).toBe(0.93);
    expect(tokens.size.inactiveSlideOpacity.$value).toBe(0.62);
    expect(tokens.size.inactiveSlideHoverScale.$value).toBe(0.95);
    expect(tokens.size.inactiveSlideHoverOpacity.$value).toBe(0.84);
    expect(tokens.typography.sizeNameplate.$value).toBe('1.25rem');
    expect(tokens.typography.sizeEyebrow.$value).toBe('0.5625rem');
    expect(tokens.typography.sizeComment.$value).toBe('0.71875rem');
    expect(tokens.typography.sizeDescription.$value).toBe('0.8125rem');
    expect(tokens.size.measure.$value).toBe('40rem');
    expect(tokens.size.focusOffset.$value).toBe('2px');
    expect(tokens.glass.scrim.card.$value).toBe('rgba(25, 23, 36, 0.63)');
    expect(tokens.glass.scrim.top.$value).toBe('rgba(25, 23, 36, 0.63)');
    expect(tokens.glass.scrim.bottom.$value).toBe('rgba(25, 23, 36, 0.63)');
    expect(tokens.glass.scrim.panel.$value).toBe('rgba(25, 23, 36, 0.72)');
    expect(tokens.glass.pill.time.$value).toBe('rgba(25, 23, 36, 0.68)');
    expect(tokens.glass.pill.timeUrgent.$value).toBe('rgba(25, 23, 36, 0.78)');
    expect(tokens.typography.sizeDisplay.$value).toBe('1.75rem');
    expect(tokens.typography.sizeDisplayDesktop.$value).toBe('2.25rem');
    expect(tokens.typography.sizePostcardHeadline.$value).toBe('2.875rem');
    expect(tokens.typography.sizeFriendsTitleDesktop.$value).toBe('2.875rem');
    expect(tokens.typography.lineHeightDisplay.$value).toBe(1.12);
    expect(tokens.elevation.friends?.row.$value).toBe(
      '0 12px 30px rgba(87, 82, 121, 0.11)',
    );
    expect(tokens.elevation.dark?.friends?.row.$value).toBe(
      '0 12px 30px rgba(7, 6, 12, 0.4)',
    );
    expect(tokens.size.friendAvatarSmall.$value).toBe('32px');
    expect(tokens.size.profileAvatar.$value).toBe('32px');
    expect(tokens.size.profileIdentityAvatar.$value).toBe('64px');
    expect(tokens.size.profileSparkleLarge.$value).toBe('16px');
    expect(tokens.size.profileSparkleMedium.$value).toBe('9px');
    expect(tokens.size.profileSparkleSmall.$value).toBe('6px');
    expect(tokens.size.friendAvatar.$value).toBe('40px');
    expect(tokens.elevation.login?.hero.$value).toBe('0 18px 40px rgba(87, 82, 121, 0.16)');
    expect(tokens.elevation.login?.card.$value).toBe('0 16px 40px rgba(87, 82, 121, 0.13)');
    expect(tokens.elevation.login?.button.$value).toBe('0 8px 22px rgba(144, 122, 169, 0.32)');
    expect(tokens.elevation.dark?.login?.hero.$value).toBe('0 18px 40px rgba(7, 6, 12, 0.5)');
    expect(tokens.elevation.dark?.login?.card.$value).toBe('0 16px 40px rgba(7, 6, 12, 0.45)');
    expect(tokens.elevation.dark?.login?.button.$value).toBe(
      '0 8px 22px rgba(196, 167, 231, 0.32)',
    );
  });
});

describe('messages and profile geometry tokens (#129)', () => {
  const geometry: Array<[string, string]> = [
    ['messagesColumnW', '720px'],
    ['messagesRowMinH', '72px'],
    ['messagesRowMinHDesktop', '80px'],
    ['messagesRowPadY', '12px'],
    ['messagesRowPadX', '16px'],
    ['messagesRowPadYDesktop', '14px'],
    ['messagesRowPadXDesktop', '20px'],
    ['messagesListGap', '4px'],
    ['messagesAvatar', '28px'],
    ['messagesPeerAvatar', '44px'],
    ['messagesBubblePadBottom', '9px'],
    ['messagesBubbleRadius', '16px'],
    ['messagesBubbleTailRadius', '6px'],
    ['messagesSkeletonTitleW', '230px'],
    ['messagesSkeletonTitleH', '28px'],
    ['messagesSkeletonTitleHDesktop', '36px'],
    ['profileColumnW', '350px'],
    ['profileLayoutW', '1208px'],
    ['profileColumnGap', 'clamp(40px, 5.56vw, 64px)'],
    ['profileCardPad', '16px'],
    ['profileCardPadDesktop', '20px'],
    ['profileGroupHeadH', '11px'],
    ['profileGroupHeadGap', '9px'],
    ['profileGroupHeadGapDesktop', '10px'],
    ['cardPadY', '26px'],
    ['cardPadYDesktop', '34px'],
  ];

  it('defines dimension tokens with descriptions', () => {
    for (const [name, value] of geometry) {
      const token = (tokens.size as Record<string, Token | undefined>)[name];
      expect(token, name).toBeTruthy();
      expect(token?.$type, `${name} $type`).toBe('dimension');
      expect(token?.$value, `${name} $value`).toBe(value);
      const description = (token as { $description?: string } | undefined)?.$description;
      expect(typeof description, `${name} $description`).toBe('string');
      expect((description ?? '').length, `${name} $description`).toBeGreaterThan(0);
    }
  });

  it('emits matching custom properties in tokens.css', async () => {
    const css = await readFile(path.join(ROOT, 'src', 'styles', 'tokens.css'), 'utf8');
    for (const [name, value] of geometry) {
      expect(css, name).toContain(`--size-${kebab(name)}: ${value};`);
    }
  });

  it('wires every geometry token into the messages and profile surfaces', async () => {
    const files = [
      'src/components/MessagesInbox.astro',
      'src/components/MessagesThread.astro',
      'src/components/MessagesSkeleton.astro',
      'src/components/MessageRow.astro',
      'src/components/ProfileIdentity.astro',
      'src/components/ProfileCircleLists.astro',
      'src/components/ProfileSettings.astro',
      'src/styles/profile.css',
      'src/pages/profile.astro',
      'src/pages/messages/index.astro',
      'src/pages/messages/[peer].astro',
      'src/pages/dev/messages.astro',
    ];
    const source = (
      await Promise.all(files.map((file) => readFile(path.join(ROOT, file), 'utf8')))
    ).join('\n');
    // D45 replaced legacy flat messages row/bubble/peer-avatar dimensions with
    // fluid 88px/92px oklab-tinted friend cards and D45 glass primitives.
    const d45RetiredMessages = new Set([
      'messagesRowMinH',
      'messagesRowMinHDesktop',
      'messagesRowPadY',
      'messagesRowPadYDesktop',
      'messagesRowPadX',
      'messagesRowPadXDesktop',
      'messagesPeerAvatar',
      'messagesPeerAvatarDesktop',
      'messagesBubblePadBottom',
      'messagesBubbleRadius',
      'messagesBubbleTailRadius',
    ]);
    for (const [name] of geometry) {
      if (d45RetiredMessages.has(name)) continue;
      expect(source, name).toContain(`var(--size-${kebab(name)})`);
    }
  });
});

describe('WCAG AA contrast pairs from docs/design/foundations.md', () => {
  // Rounded to two decimals, matching the table in docs/design/foundations.md. Target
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

  it('D43 compose gradient glyph ink passes AA at both stops in both themes', () => {
    const documented: Record<'light' | 'dark', [number, number]> = {
      light: [5.16, 4.66],
      dark: [10.37, 8.43],
    };
    for (const theme of ['light', 'dark'] as const) {
      const p = palette(theme);
      const from = tokens.gradient.compose[`${theme}From`].$value as string;
      const to = tokens.gradient.compose[`${theme}To`].$value as string;
      const ratios = [contrast(p.ink, from), contrast(p.ink, to)];
      for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(4.5);
      expect(ratios.map((ratio) => Number(ratio.toFixed(2)))).toEqual(documented[theme]);
    }
    expect(tokens.gradient.compose.angle.$value).toBe('135deg');
    expect(tokens.gradient.compose.lightFrom.$value).toBe('#56949f');
    expect(tokens.gradient.compose.lightTo.$value).toBe('#907aa9');
    expect(tokens.gradient.compose.darkFrom.$value).toBe('#9ccfd8');
    expect(tokens.gradient.compose.darkTo.$value).toBe('#c4a7e7');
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
      ['scrim.card', tokens.glass.scrim.card.$value as string, 4.92],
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
      expect(Number(ratio.toFixed(2)), key).toBeGreaterThanOrEqual(13.53);
    }
  });

  it('desktop v2 overlay text stays inside the full-alpha scrim zone in every text region', () => {
    const px = (value: unknown) => {
      const str = String(value).trim();
      return str.endsWith('rem') ? parseFloat(str) * 16 : parseFloat(str);
    };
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
    // 1024px card width (the narrowest desktop card, where the D25 comments
    // panel budget leaves the ALT text its smallest width) must start at or
    // below the full-alpha stop (measured from the scrim's top edge).
    const cardW = (viewport: number) =>
      Math.min(
        px(tokens.size.cardExpandedTrackDesktopW.$value),
        viewport - px(tokens.size.expandedTrackGutterDesktop.$value),
      );
    const altBoxW = (cardWidth: number) =>
      Math.min(
        px(tokens.size.altTextBoxW.$value),
        cardWidth -
          px(tokens.size.altTextLeft.$value) -
          px(tokens.space['5'].$value) -
          px(tokens.size.commentsW.$value) -
          px(tokens.size.commentsRight.$value),
      );
    expect(cardW(1440)).toBe(920);
    expect(cardW(1024)).toBe(800);
    const altBodyW1024 =
      altBoxW(cardW(1024)) -
      px(tokens.border.widthStrong.$value) -
      px(tokens.space['3'].$value);
    const cardH = px(tokens.size.cardExpandedTrackDesktopH.$value);
    const bottomH = px(tokens.size.scrimBottomH.$value);
    const bottomHold = percent(tokens.size.scrimBottomSolid.$value);
    const descSize = px(tokens.typography.sizeDescription.$value);
    const descLineHeight = tokens.typography.lineHeightDescription.$value as number;
    const eyebrowH =
      px(tokens.typography.sizeEyebrow.$value) *
      (tokens.typography.lineHeightTight.$value as number);
    const charsPerLine = Math.floor(altBodyW1024 / (descSize * 0.6));
    expect(charsPerLine).toBeGreaterThan(0);
    const maxLines = Math.ceil(200 / charsPerLine);
    expect(maxLines).toBeLessThanOrEqual(4);
    const altBlockH =
      px(tokens.size.altEyebrowGap.$value) + eyebrowH + maxLines * descSize * descLineHeight;
    const altTopInScrim =
      cardH - px(tokens.size.altTextBottom.$value) - altBlockH - (cardH - bottomH);
    expect(altTopInScrim).toBeGreaterThanOrEqual(bottomH * bottomHold);

    // D25 panel / ALT / nameplate budget at 1440 and 1024: the bottom-right
    // panel and bottom-left ALT TEXT never overlap (>= 20px gutter), the panel
    // sits inside the card and below the name plate/time pill, and the ALT box
    // keeps at least 4 wrapped lines of the 520px token width at 1024.
    const gapMin = px(tokens.space['5'].$value);
    for (const viewport of [1440, 1024]) {
      const width = cardW(viewport);
      const boxW = altBoxW(width);
      expect(boxW, `${viewport}: ALT box width`).toBeGreaterThan(0);
      const panelLeftInCard = width - px(tokens.size.commentsRight.$value) - px(tokens.size.commentsW.$value);
      const altRightInCard = px(tokens.size.altTextLeft.$value) + boxW;
      expect(panelLeftInCard - altRightInCard, `${viewport}: ALT/panel gutter`).toBeGreaterThanOrEqual(
        gapMin,
      );
      expect(panelLeftInCard).toBeGreaterThanOrEqual(px(tokens.size.commentsRight.$value));
      const panelTopInCard =
        cardH - px(tokens.size.commentsBottom.$value) - px(tokens.size.commentsPanelMaxH.$value);
      const headerBottom = Math.max(
        nameplateBottom,
        px(tokens.space['5'].$value) + px(tokens.size.timePillDesktopH.$value),
      );
      expect(panelTopInCard, `${viewport}: panel below name plate`).toBeGreaterThan(headerBottom);
      expect(px(tokens.size.commentsBottom.$value) + px(tokens.size.commentsPanelMaxH.$value)).toBeLessThan(
        cardH,
      );
    }
  });

  it('localizes the desktop v2 overlay scrims horizontally behind their text regions', () => {
    const px = (value: unknown) => {
      const str = String(value).trim();
      return str.endsWith('rem') ? parseFloat(str) * 16 : parseFloat(str);
    };
    const percent = (value: unknown) => parseFloat(String(value)) / 100;

    const topSolid = percent(tokens.size.scrimTopMaskSolid.$value);
    const topFade = percent(tokens.size.scrimTopMaskFade.$value);
    const bottomSolid = percent(tokens.size.scrimBottomMaskSolid.$value);
    const bottomFade = percent(tokens.size.scrimBottomMaskFade.$value);

    // Fade starts after the solid zone and finishes before the card's right edge.
    for (const [name, solid, fade] of [
      ['top', topSolid, topFade],
      ['bottom', bottomSolid, bottomFade],
    ] as const) {
      expect(solid, `${name} solid > 0`).toBeGreaterThan(0);
      expect(fade, `${name} fade after solid`).toBeGreaterThan(solid);
      expect(fade, `${name} fade before 100%`).toBeLessThan(1);
    }

    const cardW = (viewport: number) =>
      Math.min(
        px(tokens.size.cardExpandedTrackDesktopW.$value),
        viewport - px(tokens.size.expandedTrackGutterDesktop.$value),
      );
    const altBoxW = (cardWidth: number) =>
      Math.min(
        px(tokens.size.altTextBoxW.$value),
        cardWidth -
          px(tokens.size.altTextLeft.$value) -
          px(tokens.space['5'].$value) -
          px(tokens.size.commentsW.$value) -
          px(tokens.size.commentsRight.$value),
      );
    // A modest name width past the 44px avatar (Space Mono 20px is ~12px per
    // glyph, so 120px holds ~10 characters) must sit inside the top solid zone.
    const minNameW = 120;
    const nameplateStart =
      px(tokens.size.nameplateInsetX.$value) + px(tokens.size.nameplateAvatar.$value);

    const panelAlpha = alphaOf(tokens.glass.scrim.panel.$value as string);
    const scrimAlpha = alphaOf(tokens.glass.scrim.bottom.$value as string);
    const panelCoversItself = panelAlpha >= scrimAlpha;

    for (const viewport of [1440, 1024]) {
      const width = cardW(viewport);
      // Top: solid from x=0 covers the name plate start + avatar + name width.
      expect(
        nameplateStart + minNameW,
        `${viewport}: top solid zone covers name plate`,
      ).toBeLessThanOrEqual(topSolid * width);
      // Bottom: solid from x=0 covers the worst-case ALT TEXT box.
      const altRightInCard = px(tokens.size.altTextLeft.$value) + altBoxW(width);
      expect(altRightInCard, `${viewport}: bottom solid zone covers ALT box`).toBeLessThanOrEqual(
        bottomSolid * width,
      );
      // The bottom-right panel either starts at/after the scrim's fade region
      // or carries its own opaque-enough fill (0.72 panel vs 0.63 scrim).
      const panelLeftInCard =
        width - px(tokens.size.commentsRight.$value) - px(tokens.size.commentsW.$value);
      expect(
        panelLeftInCard >= bottomFade * width || panelCoversItself,
        `${viewport}: comments panel clear of the scrim fade or self-filled`,
      ).toBe(true);
    }
    expect(panelAlpha).toBeGreaterThanOrEqual(0.72);
  });

  it('D25 compact comments panels fit the header plus four comments and cap the fifth', () => {
    const px = (value: unknown) => {
      const str = String(value).trim();
      return str.endsWith('rem') ? parseFloat(str) * 16 : parseFloat(str);
    };
    const tight = tokens.typography.lineHeightTight.$value as number;

    // Desktop bottom-right panel: padding, eyebrow header, rule, list gap,
    // then four rows (name/time meta + 2px gap + wrapped single-line text)
    // separated by space-3; the fifth row starts below the panel max height.
    const pad = px(tokens.space['4'].$value);
    const eyebrow = px(tokens.typography.sizeEyebrow.$value) * tight;
    const commentSize = px(tokens.typography.sizeComment.$value);
    const rowH = commentSize * tight + 2 + commentSize * (tokens.typography.lineHeightComment.$value as number);
    const gap = px(tokens.space['3'].$value);
    const chromeTop =
      pad +
      eyebrow +
      px(tokens.space['2'].$value) +
      px(tokens.space['2'].$value) +
      px(tokens.border.width.$value) +
      gap;
    const fourRowsBottom = chromeTop + 4 * rowH + 3 * gap;
    const fifthRowTop = fourRowsBottom + gap;
    const panelMaxH = px(tokens.size.commentsPanelMaxH.$value);
    expect(fourRowsBottom).toBeLessThanOrEqual(panelMaxH);
    expect(fifthRowTop).toBeGreaterThan(panelMaxH);

    // Mobile comments list below the card: section padding, 12px header +
    // 8px gap, then four rows (meta + 2px gap + text) with 8px vertical
    // padding and a 1px hairline between rows; the fifth row's text starts
    // below the mobile max height.
    const mobilePad = px(tokens.space['3'].$value);
    const mobileHeader =
      px(tokens.typography.sizeMeta.$value) * tight + px(tokens.space['2'].$value);
    const bodySize = px(tokens.typography.sizeBody.$value);
    const mobileRowContent =
      bodySize * tight + 2 + bodySize * (tokens.typography.lineHeightBody.$value as number);
    const mobileRowPad = px(tokens.space['2'].$value);
    const hairline = px(tokens.border.width.$value);
    const firstRow = mobileRowContent + mobileRowPad;
    const nextRow = hairline + mobileRowPad * 2 + mobileRowContent;
    const fourMobileRowsBottom =
      mobilePad + mobileHeader + firstRow + 3 * nextRow;
    const fifthMobileTextTop = mobilePad + mobileHeader + firstRow + 3 * nextRow + hairline + mobileRowPad;
    const mobileMaxH = px(tokens.size.commentsMobileMaxH.$value);
    expect(fourMobileRowsBottom).toBeLessThanOrEqual(mobileMaxH);
    expect(fifthMobileTextTop).toBeGreaterThan(mobileMaxH);
  });

  it('desktop v2 overlay scrims and comments panel pass AA over a pure white photo (worst case)', () => {
    const surface = palette('light').surface;
    const white = '#ffffff';
    const cases: Array<[string, string, number]> = [
      ['scrim.top (name plate)', tokens.glass.scrim.top.$value as string, 4.92],
      ['scrim.bottom (ALT TEXT)', tokens.glass.scrim.bottom.$value as string, 4.92],
      ['scrim.panel (comments panel)', tokens.glass.scrim.panel.$value as string, 6.76],
    ];
    for (const [name, alpha, documented] of cases) {
      const composite = compositeOver(alpha, white);
      const ratio = contrast(surface, composite);
      expect(ratio, name).toBeGreaterThanOrEqual(4.5);
      expect(Number(ratio.toFixed(2)), name).toBe(documented);
    }
  });
});

describe('sign-in / landing AA guards (docs/design/landing.md section 8)', () => {
  it('submit ink on the camera gradient passes AA at both stops in both themes', () => {
    const documented: Record<'light' | 'dark', [number, number]> = {
      light: [6.21, 4.66],
      dark: [10.45, 8.43],
    };
    for (const theme of ['light', 'dark'] as const) {
      const p = palette(theme);
      const from = tokens.gradient.camera[`${theme}From`].$value as string;
      const to = tokens.gradient.camera[`${theme}To`].$value as string;
      const ratios = [contrast(p.ink, from), contrast(p.ink, to)];
      for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(4.5);
      expect(ratios.map((ratio) => Number(ratio.toFixed(2)))).toEqual(documented[theme]);
    }
  });

  it('sign-in secondary text uses the AA-adjusted muted role on both fills', () => {
    const documented: Record<'light' | 'dark', { bg: number; surface: number }> = {
      light: { bg: 4.72, surface: 4.96 },
      dark: { bg: 5.48, surface: 5.12 },
    };
    for (const theme of ['light', 'dark'] as const) {
      const p = palette(theme);
      for (const fill of ['bg', 'surface'] as const) {
        const ratio = contrast(p.muted, p[fill]);
        expect(ratio, `${theme} muted on ${fill}`).toBeGreaterThanOrEqual(4.5);
        expect(Number(ratio.toFixed(2))).toBe(documented[theme][fill]);
      }
    }
  });

  it('sign-in eyebrow berry, text and danger alert pass AA in both themes', () => {
    const documented = [
      { theme: 'light' as const, fg: 'berry', bg: 'surface', ratio: 6.41 },
      { theme: 'light' as const, fg: 'berry', bg: 'bg', ratio: 6.09 },
      { theme: 'dark' as const, fg: 'berry', bg: 'surface', ratio: 7.0 },
      { theme: 'dark' as const, fg: 'berry', bg: 'bg', ratio: 7.5 },
      { theme: 'light' as const, fg: 'text', bg: 'bg', ratio: 6.66 },
      { theme: 'dark' as const, fg: 'text', bg: 'bg', ratio: 13.39 },
      { theme: 'light' as const, fg: 'danger', bg: 'dangerBg', ratio: 5.71 },
      { theme: 'dark' as const, fg: 'danger', bg: 'dangerBg', ratio: 5.52 },
    ];
    for (const c of documented) {
      const actual = contrast(palette(c.theme)[c.fg], palette(c.theme)[c.bg]);
      expect(actual, `${c.theme} ${c.fg} on ${c.bg}`).toBeGreaterThanOrEqual(4.5);
      expect(Number(actual.toFixed(2))).toBe(c.ratio);
    }
  });

  it('sign-in input boundary passes non-text 3:1 on its bg fill in both themes', () => {
    const documented: Record<'light' | 'dark', number> = { light: 3.36, dark: 4.31 };
    for (const theme of ['light', 'dark'] as const) {
      const p = palette(theme);
      const ratio = contrast(p.boundary, p.bg);
      expect(ratio, `${theme} boundary on bg`).toBeGreaterThanOrEqual(3);
      expect(Number(ratio.toFixed(2))).toBe(documented[theme]);
      const onSurface = contrast(p.boundary, p.surface);
      expect(onSurface, `${theme} boundary on surface`).toBeGreaterThanOrEqual(3);
    }
  });

  it('fixed light surface over the dusk postcard art passes AA in both regions', () => {
    const surface = palette('light').surface;
    // Uses the same fixed dusk SVG values as
    // public/login/dusk-postcard-*.svg: hill #6A5A92 at 0.95 over the lightest
    // sky stop #F6C9A8, then the SVG ink scrim.
    const hill = compositeOver('rgba(106, 90, 146, 0.95)', '#F6C9A8');
    const desktopScrim = ((494 - 300) / (700 - 300)) * 0.9; // top of the desktop copy block
    const mobileScrim = ((280 - 180) / (320 - 180)) * 0.74; // behind the mobile caption
    const desktopBg = compositeOver(`rgba(25, 23, 36, ${desktopScrim})`, hill);
    const mobileBg = compositeOver(`rgba(25, 23, 36, ${mobileScrim})`, hill);
    const desktop = contrast(surface, desktopBg);
    const mobile = contrast(surface, mobileBg);
    expect(desktop).toBeGreaterThanOrEqual(4.5);
    expect(mobile).toBeGreaterThanOrEqual(4.5);
    expect(Number(desktop.toFixed(2))).toBe(9.14);
    expect(Number(mobile.toFixed(2))).toBe(10.33);
  });

  it('fixed light surface on the postcard badge scrim passes AA over pure white', () => {
    const surface = palette('light').surface;
    const composite = compositeOver(tokens.glass.scrim.card.$value as string, '#ffffff');
    const ratio = contrast(surface, composite);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    expect(Number(ratio.toFixed(2))).toBe(4.92);
  });

  it('avatar initials use ink on the fixed dark pastels at AA', () => {
    const ink = palette('light').ink;
    const documented: Array<[string, string, number]> = [
      ['gold', tokens.palette.dark.gold.$value as string, 10.77],
      ['foam', tokens.palette.dark.foam.$value as string, 10.37],
      ['rose', tokens.palette.dark.rose.$value as string, 10.45],
    ];
    for (const [name, fill, expected] of documented) {
      const ratio = contrast(ink, fill);
      expect(ratio, name).toBeGreaterThanOrEqual(4.5);
      expect(Number(ratio.toFixed(2))).toBe(expected);
    }
  });

  it('sign-in page uses D45 tokens, native POST /login, fixed markers, and members-only copy', async () => {
    const page = await readFile(path.join(ROOT, 'src', 'components', 'LoginLanding.astro'), 'utf8');
    for (const token of [
      'var(--ink)',
      'var(--muted)',
      'var(--accent)',
      'var(--glass-surface-border)',
      'var(--color-danger)',
      'var(--color-danger-bg)',
      'var(--shadow-card)',
      'var(--grain)',
    ]) {
      expect(page, token).toContain(token);
    }
    expect(page).toContain('name="handle"');
    expect(page).toContain('action="/login"');
    expect(page).toContain('data-astro-reload');
    expect(page).toContain('role="alert"');
    expect(page).toContain('role="status"');
    expect(page).toContain('data-landing-palette');
    expect(page).toContain('data-preview-index="0"');
    expect(page).toContain('data-preview-index="2"');
    expect(page).toContain('members-only');
    expect(page).not.toMatch(/fonts\.googleapis|fonts\.gstatic/i);
    expect(page).not.toMatch(/https?:\/\//i);
    expect(page).not.toMatch(/\b(private|confidential)\b/i);
  });
});

describe('friends page AA guards (docs/design/profile.md section 10)', () => {
  it('muted meta, quiet actions and lede pass AA on surface and bg in both themes', () => {
    const documented: Record<'light' | 'dark', { bg: number; surface: number }> = {
      light: { bg: 4.72, surface: 4.96 },
      dark: { bg: 5.48, surface: 5.12 },
    };
    for (const theme of ['light', 'dark'] as const) {
      const p = palette(theme);
      for (const fill of ['bg', 'surface'] as const) {
        const ratio = contrast(p.muted, p[fill]);
        expect(ratio, `${theme} muted on ${fill}`).toBeGreaterThanOrEqual(4.5);
        expect(Number(ratio.toFixed(2))).toBe(documented[theme][fill]);
      }
    }
  });

  it('berry eyebrows, group accents and active labels pass AA on surface and bg', () => {
    const documented: Record<'light' | 'dark', { bg: number; surface: number }> = {
      light: { bg: 6.09, surface: 6.41 },
      dark: { bg: 7.5, surface: 7.0 },
    };
    for (const theme of ['light', 'dark'] as const) {
      const p = palette(theme);
      for (const fill of ['bg', 'surface'] as const) {
        const ratio = contrast(p.berry, p[fill]);
        expect(ratio, `${theme} berry on ${fill}`).toBeGreaterThanOrEqual(4.5);
        expect(Number(ratio.toFixed(2))).toBe(documented[theme][fill]);
      }
    }
  });

  it('gradient send/accept ink passes AA at both stops in both themes', () => {
    const documented: Record<'light' | 'dark', [number, number]> = {
      light: [6.21, 4.66],
      dark: [10.45, 8.43],
    };
    for (const theme of ['light', 'dark'] as const) {
      const p = palette(theme);
      const from = tokens.gradient.camera[`${theme}From`].$value as string;
      const to = tokens.gradient.camera[`${theme}To`].$value as string;
      const ratios = [contrast(p.ink, from), contrast(p.ink, to)];
      for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(4.5);
      expect(ratios.map((ratio) => Number(ratio.toFixed(2)))).toEqual(documented[theme]);
    }
  });

  it('avatar initials use ink on all four fixed pastels at AA', () => {
    const ink = palette('light').ink;
    const documented: Array<[string, number]> = [
      ['gold', 10.77],
      ['foam', 10.37],
      ['rose', 10.45],
      ['iris', 8.43],
    ];
    for (const [name, expected] of documented) {
      const fill = tokens.palette.dark[name].$value as string;
      const ratio = contrast(ink, fill);
      expect(ratio, name).toBeGreaterThanOrEqual(4.5);
      expect(Number(ratio.toFixed(2))).toBe(expected);
    }
  });

  it('profile hub uses the semantic tokens and native forms with no dock (D40)', async () => {
    const page = (
      await Promise.all(
        [
          'src/pages/profile.astro',
          'src/components/ProfileIdentity.astro',
          'src/components/ProfileFriendsIntro.astro',
          'src/components/ProfileCircleLists.astro',
          'src/components/ProfileSettings.astro',
          'src/styles/profile.css',
        ].map((file) => readFile(path.join(ROOT, file), 'utf8')),
      )
    ).join('\n');
    for (const token of [
      'var(--gradient-camera)',
      'var(--color-ink)',
      'var(--color-muted)',
      'var(--color-berry)',
      'var(--color-boundary)',
      'var(--color-focus)',
      'var(--color-danger)',
      'var(--color-danger-bg)',
      'var(--glass-fill)',
      'var(--elevation-desktop-card)',
      'var(--elevation-login-button)',
      'var(--elevation-friends-row)',
      'var(--typography-size-display)',
      'var(--typography-size-friends-title-desktop)',
      'var(--typography-size-input)',
      'var(--size-friend-avatar)',
      'var(--size-friend-avatar-small)',
      'var(--size-profile-identity-avatar)',
    ]) {
      expect(page, token).toContain(token);
    }
    for (const intent of ['invite', 'accept', 'decline', 'cancel', 'unfriend']) {
      expect(page, intent).toContain(`value="${intent}"`);
    }
    expect(page).toContain('action="/profile"');
    expect(page).toContain('action="/logout"');
    expect(page).toContain('role="alert"');
    expect(page).toContain('id="invite-handle"');
    expect(page).toContain('aria-label="Send invite"');
    expect(page).toContain('your circle');
    expect(page).toContain('Invitations for you');
    expect(page).toContain('Pending invites');
    expect(page).toContain('Mutuals');
    expect(page).toContain('Settings');
    expect(page).toContain('identity__name');
    expect(page).toContain('identity__did');
    expect(page.match(/<script/g)?.length ?? 0).toBe(1);
    expect(page).toContain("import { initProfileMutations } from './profile-mutation';");
    expect(page).not.toMatch(/fonts\.googleapis|fonts\.gstatic/i);
    expect(page).not.toMatch(/https?:\/\//i);
    expect(page).not.toMatch(/\b(private|confidential)\b/i);
  });
});

describe('D25 expanded overlay structure contract', () => {
  it('removes the right scrim and the expanded card drop shadow', async () => {
    const card = await readFile(path.join(ROOT, 'src', 'components', 'StoryCard.astro'), 'utf8');
    expect(card).not.toContain('scrim--right');
    expect(card).not.toContain('--size-scrim-right');
    expect(card).not.toContain('--glass-scrim-right');
    // Expanded card rules set shadow none in the desktop media/container
    // queries while rail cards keep elevation.desktop.card.
    expect(card).toMatch(/\.story-card--expanded\s*\{[^}]*box-shadow:\s*none;/);
    expect(card.match(/\.story-card--expanded\s*\{[^}]*box-shadow:\s*none;/g)?.length).toBeGreaterThanOrEqual(3);
    expect(card).toContain('box-shadow: var(--elevation-desktop-card)');
    expect(card).toContain('--size-comments-w');
  });

  it('applies token-driven horizontal masks to the expanded top/bottom scrims', async () => {
    const card = await readFile(path.join(ROOT, 'src', 'components', 'StoryCard.astro'), 'utf8');
    for (const name of ['mask-image', '-webkit-mask-image']) {
      expect(card, name).toContain(name);
    }
    expect(card.match(/-webkit-mask-image:/g)?.length).toBe(2);
    expect(card.match(/(?<!-webkit-)mask-image:/g)?.length).toBe(2);
    for (const tokenVar of [
      '--size-scrim-top-mask-solid',
      '--size-scrim-top-mask-fade',
      '--size-scrim-bottom-mask-solid',
      '--size-scrim-bottom-mask-fade',
    ]) {
      // Each var appears in both the unprefixed and -webkit- mask declarations.
      expect(card.match(new RegExp(`var\\(${tokenVar}\\)`, 'g'))?.length, tokenVar).toBe(2);
    }
    expect(card).toMatch(/mask-image:\s*linear-gradient\(\s*to right,/);
  });

  it('renders the shared D18 chat room as a capped bottom-right desktop panel and mobile sheet', async () => {
    const comments = await readFile(
      path.join(ROOT, 'src', 'components', 'StoriesComments.astro'),
      'utf8',
    );
    expect(comments).toContain('--size-comments-panel-max-h');
    expect(comments).toContain('--size-comments-mobile-max-h');
    expect(comments).toContain('--glass-scrim-panel');
    expect(comments).toContain('--size-comments-bottom');
    expect(comments).toContain('overflow-y: auto');
    expect(comments).toContain('overscroll-behavior: contain');
    expect(comments).toContain('-webkit-overflow-scrolling: touch');
    expect(comments).toContain('tabindex="0"');
    expect(comments).toContain('role="log"');
    expect(comments).toContain('aria-relevant="additions"');
    expect(comments).toContain('storyChatRows');
    expect(comments).toContain('storyChatCount');
    expect(comments).toContain('STORY_CHAT_COPY');
    expect(comments).toContain('sheet-head');
    expect(comments).toContain('sheet-title');
    expect(comments).toContain('sheet-count');
    expect(comments).toContain('chat-scroll');
    expect(comments).toContain('comment-avatar');
    expect(comments).toContain('chat-bubble');
    expect(comments).toContain('chat-message--cont');
    expect(comments).toContain('chat-empty');
    expect(comments).toContain('avatarUrl');
    expect(comments).toContain('comment-handle');
    // Old own-story / legacy presentation copy and hint are gone.
    expect(comments).not.toContain('scroll for more');
    expect(comments).not.toContain('No comments yet');
    expect(comments).not.toContain('comments-heading-overlay');
    expect(comments).not.toContain('comment-sep');
    expect(comments).not.toMatch(/Comment on your story|comment-note/i);
  });

  it('keeps the D18 chat room bubble AA: transparent desktop bubbles over the 72% panel', async () => {
    const comments = await readFile(
      path.join(ROOT, 'src', 'components', 'StoriesComments.astro'),
      'utf8',
    );
    // Desktop bubbles keep the panel fill underneath (no lighter fill dilutes
    // the 6.76:1 fixed-light contrast over a white photo); they use a subtle
    // hairline outline instead.
    expect(comments).toMatch(
      /\.stories-comments--overlay .chat-bubble\s*\{[^}]*background:\s*transparent;/s,
    );
    expect(comments).toMatch(
      /\.stories-comments--overlay .chat-bubble\s*\{[^}]*border:\s*var\(--border-width\) solid var\(--glass-scrim-overlay-hairline\);/s,
    );
    expect(comments).toMatch(
      /\.stories-comments--overlay .comment-text\s*\{[^}]*color:\s*var\(--palette-light-surface\);/s,
    );
    const panel = compositeOver(tokens.glass.scrim.panel.$value as string, '#ffffff');
    expect(contrast(palette('light').surface, panel)).toBeGreaterThanOrEqual(4.5);
    expect(Number(contrast(palette('light').surface, panel).toFixed(2))).toBe(6.76);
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
      '--glass-scrim-card: rgba(25, 23, 36, 0.63);',
      '--glass-scrim-top: rgba(25, 23, 36, 0.63);',
      '--glass-scrim-bottom: rgba(25, 23, 36, 0.63);',
      '--glass-scrim-panel: rgba(25, 23, 36, 0.72);',
      '--glass-scrim-overlay-hairline: rgba(255, 250, 243, 0.28);',
      '--glass-pill-time: rgba(25, 23, 36, 0.68);',
      '--glass-pill-time-urgent: rgba(25, 23, 36, 0.78);',
      '--gradient-camera: var(--gradient-camera-light);',
      '--gradient-camera-angle: 135deg;',
      '--gradient-compose: var(--gradient-compose-light);',
      '--gradient-compose-angle: 135deg;',
      '--gradient-compose-light: linear-gradient(135deg, #56949f, #907aa9);',
      '--gradient-compose-dark: linear-gradient(135deg, #9ccfd8, #c4a7e7);',
      '--gradient-art-dusk-top: #8775ab;',
      '--typography-family-wordmark: "Space Mono", ui-monospace, monospace;',
      '--typography-family-ui: "DM Mono", ui-monospace, monospace;',
      '--typography-size-wordmark: 1.5rem;',
      '--typography-size-input: 1rem;',
      '--typography-size-nameplate: 1.25rem;',
      '--typography-size-eyebrow: 0.5625rem;',
      '--typography-size-comment: 0.71875rem;',
      '--typography-size-description: 0.8125rem;',
      '--typography-size-display: 1.75rem;',
      '--typography-size-display-desktop: 2.25rem;',
      '--typography-size-postcard-headline: 2.875rem;',
      '--typography-size-friends-title-desktop: 2.875rem;',
      '--typography-line-height-display: 1.12;',
      '--typography-letter-spacing-eyebrow: 0.05rem;',
      '--typography-line-height-description: 1.55;',
      '--typography-line-height-comment: 1.35;',
      '--typography-weight-bold: 700;',
      '--typography-line-height-body: 1.5;',
      '--space-1: 4px;',
      '--radius-card: 26px;',
      '--radius-card-desktop: 30px;',
      '--radius-panel: 20px;',
      '--border-width: 1px;',
      '--border-width-strong: 2px;',
      '--elevation-dock: 0 8px 24px rgba(25, 23, 36, 0.12);',
      '--elevation-sheet: 0 -12px 32px rgba(87, 82, 121, 0.16);',
      '--elevation-desktop-card: 0 6px 16px rgba(87, 82, 121, 0.10);',
      '--elevation-desktop-dock: 0 12px 32px rgba(87, 82, 121, 0.16);',
      '--elevation-desktop-arrow: 0 6px 18px rgba(87, 82, 121, 0.14);',
      '--elevation-desktop-close: 0 4px 14px rgba(87, 82, 121, 0.14);',
      '--elevation-desktop-camera: 0 8px 26px rgba(144, 122, 169, 0.38);',
      '--elevation-desktop-send: 0 5px 16px rgba(144, 122, 169, 0.3);',
      '--elevation-login-hero: 0 18px 40px rgba(87, 82, 121, 0.16);',
      '--elevation-login-card: 0 16px 40px rgba(87, 82, 121, 0.13);',
      '--elevation-login-button: 0 8px 22px rgba(144, 122, 169, 0.32);',
      '--elevation-friends-row: 0 12px 30px rgba(87, 82, 121, 0.11);',
      '--motion-rail-step: 320ms;',
      '--motion-ease-out: cubic-bezier(0.22, 1, 0.36, 1);',
      '--motion-ease-snap: proximity;',
      '--motion-focus-fade: 240ms;',
      '--motion-focus-move: 320ms;',
      '--size-hit-target: 44px;',
      '--size-close-button: 36px;',
      '--size-close-button-mobile: 32px;',
      '--size-friend-avatar-small: 32px;',
      '--size-friend-avatar: 40px;',
      '--size-profile-avatar: 32px;',
      '--size-profile-identity-avatar: 64px;',
      '--size-profile-sparkle-large: 16px;',
      '--size-profile-sparkle-medium: 9px;',
      '--size-profile-sparkle-small: 6px;',
      '--size-card-expanded-track-desktop-w: 920px;',
      '--size-card-expanded-track-desktop-h: 584px;',
      '--size-expanded-track-gutter-desktop: 224px;',
      '--size-carousel-gap-desktop: 28px;',
      '--size-card-fullscreen-desktop-w: 1320px;',
      '--size-card-expanded-desktop-y: 112px;',
      '--size-expanded-desktop-bottom: 120px;',
      '--size-comment-bar-desktop-h: 64px;',
      '--size-comment-bar-desktop-gap: 20px;',
      '--size-gutter-desktop: 56px;',
      '--size-nameplate-avatar: 44px;',
      '--size-nameplate-inset-x: 26px;',
      '--size-nameplate-inset-y: 22px;',
      '--size-comment-avatar: 24px;',
      '--size-comments-right: 24px;',
      '--size-comments-bottom: 20px;',
      '--size-comments-w: 320px;',
      '--size-comments-panel-max-h: 220px;',
      '--size-comments-mobile-max-h: 254px;',
      '--size-scrim-top-h: 112px;',
      '--size-scrim-bottom-h: 200px;',
      '--size-scrim-top-solid: 60%;',
      '--size-scrim-bottom-solid: 30%;',
      '--size-scrim-top-mask-solid: 45%;',
      '--size-scrim-top-mask-fade: 80%;',
      '--size-scrim-bottom-mask-solid: 62%;',
      '--size-scrim-bottom-mask-fade: 86%;',
      '--size-inactive-slide-scale: 0.93;',
      '--size-inactive-slide-opacity: 0.62;',
      '--size-inactive-slide-hover-scale: 0.95;',
      '--size-inactive-slide-hover-opacity: 0.84;',
      '--size-alt-text-left: 30px;',
      '--size-alt-text-bottom: 36px;',
      '--size-alt-text-box-w: 562px;',
      '--size-alt-text-w: 520px;',
      '--size-alt-eyebrow-gap: 6px;',
      '--size-time-pill-desktop-h: 32px;',
      '--size-time-pill-desktop-w: 92px;',
      '--size-measure: 40rem;',
      '--size-dock-w: min(15.5rem, calc(100vw - 2rem));',
      '--size-dock-h: 4rem;',
      '--size-dock-active-dot: 0.25rem;',
      '--size-composer-w: 350px;',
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
    expect(darkBlock).toContain('--gradient-compose: var(--gradient-compose-dark);');
    expect(darkBlock).toContain('--gradient-compose-from: #9ccfd8;');
    expect(darkBlock).toContain('--elevation-dock: 0 8px 24px rgba(0, 0, 0, 0.35);');
    expect(darkBlock).toContain('--elevation-sheet: 0 -12px 32px rgba(7, 6, 12, 0.5);');
    expect(darkBlock).toContain('--elevation-glow: 0 0 0 6px rgba(235, 188, 186, 0.25);');
    expect(darkBlock).toContain('--elevation-desktop-card: 0 6px 16px rgba(7, 6, 12, 0.28);');
    expect(darkBlock).toContain('--elevation-desktop-send: 0 5px 16px rgba(196, 167, 231, 0.3);');
    expect(darkBlock).toContain('--elevation-login-hero: 0 18px 40px rgba(7, 6, 12, 0.5);');
    expect(darkBlock).toContain('--elevation-login-card: 0 16px 40px rgba(7, 6, 12, 0.45);');
    expect(darkBlock).toContain(
      '--elevation-login-button: 0 8px 22px rgba(196, 167, 231, 0.32);',
    );
    expect(darkBlock).toContain('--elevation-friends-row: 0 12px 30px rgba(7, 6, 12, 0.4);');
    for (const role of Object.keys(tokens.palette.light).filter((key) => !key.startsWith('$'))) {
      expect(darkBlock, `dark --color-${kebab(role)}`).toContain(`--color-${kebab(role)}:`);
    }
  });
});
