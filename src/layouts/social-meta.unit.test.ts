import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('social link preview metadata and OG image (2026-12-24)', () => {
  it('emits absolute Open Graph and Twitter card tags from the configured origin', async () => {
    const base = await read('src/layouts/Base.astro');
    const head = base.slice(0, base.indexOf('</head>'));

    expect(base).toContain("import { loadConfig } from '../server/config';");
    expect(base).toContain('const { origin } = loadConfig();');
    expect(base).toContain("const canonicalUrl = new URL(Astro.url.pathname, origin).href;");
    expect(base).toContain("const socialImage = new URL('/og.png', origin).href;");

    for (const tag of [
      '<meta name="description" content={socialDescription} />',
      '<link rel="canonical" href={canonicalUrl} />',
      '<meta property="og:type" content="website" />',
      '<meta property="og:site_name" content="chatmo" />',
      '<meta property="og:title" content={socialTitle} />',
      '<meta property="og:description" content={socialDescription} />',
      '<meta property="og:url" content={canonicalUrl} />',
      '<meta property="og:image" content={socialImage} />',
      '<meta property="og:image:type" content="image/png" />',
      '<meta property="og:image:width" content="1200" />',
      '<meta property="og:image:height" content="630" />',
      '<meta property="og:image:alt" content={socialImageAlt} />',
      '<meta name="twitter:card" content="summary_large_image" />',
      '<meta name="twitter:title" content={socialTitle} />',
      '<meta name="twitter:description" content={socialDescription} />',
      '<meta name="twitter:image" content={socialImage} />',
      '<meta name="twitter:image:alt" content={socialImageAlt} />',
    ]) {
      expect(head, tag).toContain(tag);
    }
  });

  it('ships a 1200x630 PNG social card', async () => {
    const png = await readFile(path.join(ROOT, 'public/og.png'));
    expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  });
});
