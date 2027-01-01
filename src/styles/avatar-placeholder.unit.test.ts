import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { describe, expect, it } from 'vitest';
import Avatar from '../components/Avatar.astro';
import { avatarTint, type AvatarTint } from '../server/profile-display';
import { avatarToneFor } from '../server/story-cards';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

const INK = '#191724';
const TINTS: readonly AvatarTint[] = ['rose', 'iris', 'foam', 'gold'];
const PALETTES = ['pearl-dark', 'pearl-light', 'sunfade-dark', 'sunfade-light'] as const;

function luminance(hex: string): number {
  const value = hex.replace('#', '');
  const channels = [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

function paletteBlocks(css: string): Map<string, string> {
  const blocks = new Map<string, string>();
  for (const palette of PALETTES) {
    const marker = `html[data-palette="${palette}"]`;
    const start = css.indexOf(marker);
    expect(start, `${palette} block present`).toBeGreaterThanOrEqual(0);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    blocks.set(palette, css.slice(open + 1, close));
  }
  return blocks;
}

function placeholderSection(primitives: string): string {
  const start = primitives.indexOf('/* 4b. Deterministic no-avatar placeholder');
  const end = primitives.indexOf('/* 5. Grainy glass popover menu', start);
  expect(start, 'placeholder section start').toBeGreaterThanOrEqual(0);
  expect(end, 'placeholder section end').toBeGreaterThan(start);
  return primitives.slice(start, end);
}

describe('deterministic avatar placeholder contract', () => {
  it('renders the shared placeholder hook only on the no-avatar branch and keeps aria-hidden', async () => {
    const container = await AstroContainer.create();
    for (const tint of TINTS) {
      const html = await container.renderToString(Avatar, {
        props: {
          hasAvatar: false,
          src: `/avatar/did:plc:${tint}`,
          initial: 'A',
          tint,
          class: 'sample-avatar',
          imageClass: 'sample-avatar--img',
          size: 36,
        },
      });
      expect(html).toContain('avatar-placeholder');
      expect(html).toContain(`data-avatar-tint="${tint}"`);
      expect(html).toContain(`sample-avatar--${tint}`);
      expect(html).toContain('aria-hidden="true"');
      expect(html).not.toContain('<img');
    }

    const withImage = await container.renderToString(Avatar, {
      props: {
        hasAvatar: true,
        src: '/avatar/did:plc:someone',
        initial: 'A',
        tint: 'iris',
        class: 'sample-avatar',
        imageClass: 'sample-avatar--img',
        size: 36,
      },
    });
    expect(withImage).toContain('<img');
    expect(withImage).toContain('alt=""');
    expect(withImage).toContain('sample-avatar--img');
    expect(withImage).not.toContain('avatar-placeholder');
    expect(withImage).not.toContain('data-avatar-tint');
  });

  it('keeps the deterministic tint contract for profile and story/message placeholders', () => {
    const did = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
    expect(TINTS).toContain(avatarTint(did));
    expect(avatarTint(did)).toBe(avatarTint(did));
    for (const repo of ['did:plc:maya', 'did:plc:theo', 'did:plc:ines']) {
      expect(avatarToneFor(repo)).toBe(avatarToneFor(repo));
    }
  });

  it('every direct placeholder consumer opts into the shared primitive', async () => {
    const consumers: [string, string[]][] = [
      ['src/components/Avatar.astro', ['avatar-placeholder', 'data-avatar-tint={tint}']],
      ['src/components/HomePage.astro', ['avatar-placeholder', 'data-avatar-tint={identity.tint}']],
      ['src/components/StoriesComments.astro', ['avatar-placeholder', 'data-avatar-tint={row.tone}']],
      ['src/components/MessageRow.astro', ['avatar-placeholder', 'data-avatar-tint={row.tone}']],
      ['src/components/MessagesInbox.astro', ['avatar-placeholder', 'data-avatar-tint=']],
      ['src/components/MessagesThread.astro', ['avatar-placeholder', 'data-avatar-tint=']],
      ['src/components/StoryCarousel.astro', ['avatar-placeholder', 'data-avatar-tint=']],
      ['src/components/StoryViewerDialog.astro', ['avatar-placeholder', 'data-avatar-tint=']],
      ['src/components/LoginLanding.astro', ['avatar-placeholder', 'data-avatar-tint=']],
      ['src/components/story-carousel.ts', ['avatar-placeholder', 'avatarTint = tone']],
      ['src/components/story-viewer.ts', ['avatar-placeholder', 'avatarTint']],
      ['src/components/story-expanded-carousel.ts', ['avatar-placeholder', 'avatarTint = row.tone']],
      ['src/components/messages-hub.ts', ['avatar-placeholder', 'avatarTint = tone']],
      ['src/components/messages-mutation.ts', ['avatar-placeholder', 'avatarTint = tone']],
    ];
    for (const [file, needles] of consumers) {
      const source = await read(file);
      for (const needle of needles) expect(source, `${file}: ${needle}`).toContain(needle);
    }
  });

  it('surface overrides no longer flatten placeholder fills with flat tint backgrounds', async () => {
    const files = [
      'src/components/SparkledAvatar.astro',
      'src/components/ProfileIdentity.astro',
      'src/components/ProfileFriendsPanel.astro',
      'src/components/ProfileCircleLists.astro',
      'src/components/ComposeRecipientList.astro',
      'src/components/HomePage.astro',
      'src/components/StoryCard.astro',
      'src/components/StoryCarousel.astro',
      'src/components/StoryViewerDialog.astro',
      'src/components/StoriesComments.astro',
      'src/components/MessageRow.astro',
      'src/components/MessagesHub.astro',
      'src/components/LoginLanding.astro',
    ];
    const flatTintRule =
      /\.(?:avatar|comment-avatar|message-avatar|home-avatar|recipient-avatar|friend-avatar|identity__avatar|story-carousel__avatar|story-carousel__chat-avatar|story-viewer__avatar|story-viewer__chat-avatar|chat-msg__avatar|circle-chip|showcase-avatar|sparkled-avatar__avatar)--?[a-z-]*(?:rose|iris|foam|gold)[^{]*\{[^}]*background\s*:/i;
    const flatFill = /background(?:-color)?:\s*var\(--(?:palette-dark-(?:rose|iris|foam|gold)|color-(?:rose|iris|foam|gold)|brand-spark-(?:one|two|three)|chip|accent)\)/;
    for (const file of files) {
      const source = (await read(file)).replace(/\/\*[\s\S]*?\*\//g, '');
      expect(flatTintRule.test(source), `${file}: flattens shared placeholder fill`).toBe(false);
      for (const match of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selector = match[1] ?? '';
        const body = match[2] ?? '';
        if (!/(?:avatar|circle-chip)/i.test(selector)) continue;
        expect(flatFill.test(body), `${file}: ${selector.trim()} flat pastel fill`).toBe(false);
      }
    }
  });
});

describe('avatar placeholder palette contrast and CSS guards', () => {
  it('defines four tint gradient stops per palette with AA ink contrast (documented minima)', async () => {
    const theme = await read('src/styles/theme.css');
    expect(theme).toContain(`--ink-on-accent: ${INK};`);
    const blocks = paletteBlocks(theme);
    const minima: Record<string, number> = {};
    for (const palette of PALETTES) {
      const block = blocks.get(palette) ?? '';
      const values: string[] = [];
      for (const tint of TINTS) {
        for (const stop of ['a', 'b'] as const) {
          const match = new RegExp(`--avatar-tint-${tint}-${stop}:\\s*(#[0-9a-fA-F]{6});`).exec(block);
          expect(match, `${palette} --avatar-tint-${tint}-${stop}`).toBeTruthy();
          const hex = match?.[1] ?? '';
          values.push(hex);
          expect(contrast(INK, hex), `${palette} ${tint}-${stop} ${hex}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      minima[palette] = Math.min(...values.map((hex) => contrast(INK, hex)));
    }
    expect(Number(minima['pearl-light'].toFixed(2))).toBe(5.33);
    expect(Number(minima['sunfade-light'].toFixed(2))).toBe(5.97);
    expect(Number(minima['pearl-dark'].toFixed(2))).toBe(7.23);
    expect(Number(minima['sunfade-dark'].toFixed(2))).toBe(7.51);
  });

  it('paints layered gradients plus a sparkle motif with legible ink and no motion/external assets', async () => {
    const primitives = await read('src/styles/primitives.css');
    const section = placeholderSection(primitives);
    const css = section.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const needle of [
      '.avatar-placeholder',
      'isolation: isolate',
      'overflow: hidden',
      'color: var(--ink-on-accent',
      'radial-gradient(',
      'repeating-linear-gradient(',
      'linear-gradient(',
      'clip-path: polygon(',
      "--avatar-tint-rose",
      "--avatar-tint-iris",
      "--avatar-tint-foam",
      "--avatar-tint-gold",
      "[data-avatar-tint='iris']",
      "[data-avatar-tint='foam']",
      "[data-avatar-tint='gold']",
      "[data-tone='iris']",
      "[data-tone='foam']",
      "[data-tone='gold']",
    ]) {
      expect(section, needle).toContain(needle);
    }
    expect(css).not.toMatch(/\banimation\b|\btransition\b|@keyframes/);
    expect(css).not.toContain('url(');
    expect(section).not.toMatch(/https?:\/\//);
  });
});
