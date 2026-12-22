import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

const ICONS = [
  ['/icons/favicon.svg', 'image/svg+xml'],
  ['/icons/favicon-32.png', 'image/png'],
  ['/icons/favicon-16.png', 'image/png'],
] as const;

describe('app icons and favicon', () => {
  it('links the icon set in the Base head for every page', async () => {
    const base = await read('src/layouts/Base.astro');
    const head = base.slice(0, base.indexOf('</head>'));
    for (const [href, type] of ICONS) {
      expect(head).toContain(`<link rel="icon" href="${href}" type="${type}"`);
    }
    expect(head).toContain(
      '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" sizes="180x180" />',
    );
  });

  it('ships the PNG icons at the expected dimensions', async () => {
    const pngs: Array<[string, number]> = [
      ['public/icons/favicon-16.png', 16],
      ['public/icons/favicon-32.png', 32],
      ['public/icons/apple-touch-icon.png', 180],
      ['public/icons/icon-512.png', 512],
    ];
    for (const [file, size] of pngs) {
      const png = await readFile(path.join(ROOT, file));
      expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
      expect(png.readUInt32BE(16)).toBe(size);
      expect(png.readUInt32BE(20)).toBe(size);
    }
  });

  it('draws the mark from existing palette tokens and keeps the SVG pair identical', async () => {
    const source = await read('public/icons/icon.svg');
    expect(source).toBe(await read('public/icons/favicon.svg'));
    // palette.light.ink on gradient.camera.lightFrom -> lightTo (design/tokens.json).
    expect(source).toContain('fill="#191724"');
    expect(source).toContain('stop-color="#D7827E"');
    expect(source).toContain('stop-color="#907AA9"');
  });
});
