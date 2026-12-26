import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkDesignManifest,
  findScreenKeys,
  markdownAnchors,
  parsePreviewRoute,
  slugifyHeading,
} from '../../scripts/check-design-manifest.mjs';
import {
  baselineSrc,
  groupManifestBySurface,
  loadDesignManifest,
  readDesignBaseline,
} from './design-manifest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const VALID_ENTRY = {
  id: 'stories-mobile-rail-light',
  surface: 'stories',
  title: 'Stories · mobile rail (light)',
  route: '/dev/stories?screen=mobile-rail',
  viewport: { width: 390, height: 844 },
  theme: 'light',
  baseline: 'e2e/__screenshots__/stories-mobile-rail-light.png',
  spec: 'docs/design.md#stories-heading',
  test: { file: 'e2e/stories.spec.ts', title: 'stories mobile rail (light)' },
};

const fixtures: string[] = [];

afterEach(async () => {
  while (fixtures.length > 0) {
    const dir = fixtures.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function writeManifest(dir: string, entries: unknown[]) {
  await writeFile(
    path.join(dir, 'design/manifest.json'),
    JSON.stringify({ version: 1, entries }, null, 2),
  );
}

async function makeFixture(mutate?: (dir: string) => Promise<void>): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'chatmo-design-manifest-'));
  fixtures.push(dir);
  await mkdir(path.join(dir, 'design'), { recursive: true });
  await mkdir(path.join(dir, 'e2e/__screenshots__'), { recursive: true });
  await mkdir(path.join(dir, 'src/pages/dev'), { recursive: true });
  await mkdir(path.join(dir, 'src/styles'), { recursive: true });
  await mkdir(path.join(dir, 'docs'), { recursive: true });
  await writeFile(
    path.join(dir, 'design/tokens.json'),
    await readFile(path.join(ROOT, 'design/tokens.json')),
  );
  await writeFile(
    path.join(dir, 'src/styles/tokens.css'),
    await readFile(path.join(ROOT, 'src/styles/tokens.css')),
  );
  await writeManifest(dir, [VALID_ENTRY]);
  await writeFile(
    path.join(dir, 'e2e/__screenshots__/stories-mobile-rail-light.png'),
    Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  );
  await writeFile(
    path.join(dir, 'src/pages/dev/stories.astro'),
    "const SCREENS = [\n  { key: 'mobile-rail', title: 'Mobile · rail' },\n];\n",
  );
  await writeFile(
    path.join(dir, 'e2e/stories.spec.ts'),
    [
      "test('stories mobile rail (light)', async ({ page }) => {",
      "  await expect(page).toHaveScreenshot('stories-mobile-rail-light.png', {});",
      '});',
      '',
    ].join('\n'),
  );
  await writeFile(path.join(dir, 'docs/design.md'), '# Design\n\n## Stories heading\n');
  if (mutate) await mutate(dir);
  return dir;
}

function hasError(errors: string[], fragment: string): boolean {
  return errors.some((line) => line.includes(fragment));
}

describe('design manifest checker', () => {
  it('passes on the real tree with every committed baseline listed', async () => {
    const result = await checkDesignManifest({ root: ROOT });
    expect(result.errors).toEqual([]);
    expect(result.entryCount).toBe(58);
    expect(result.baselineCount).toBe(58);
  });

  it('exits zero from the CLI on the real tree', () => {
    const run = spawnSync(process.execPath, ['scripts/check-design-manifest.mjs'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('checked 58 manifest entries, 58 baselines: ok');
  });

  it('parses GitHub-style heading slugs and anchors', () => {
    expect(slugifyHeading('8. Sign-in / landing')).toBe('8-sign-in--landing');
    expect(slugifyHeading('Design: Stories Screen')).toBe('design-stories-screen');
    expect(slugifyHeading('Mobile (390×844) — D18')).toBe('mobile-390844--d18');
    expect(
      markdownAnchors('# Title\n\n## Heading\n\n```md\n## Not a heading\n```\n\n## Heading\n'),
    ).toEqual(['title', 'heading', 'heading-1']);
  });

  it('extracts only SCREENS keys from a /dev page', () => {
    expect(
      findScreenKeys(
        "const X = 1;\nconst SCREENS: Screen[] = [\n  { key: 'mobile-rail', title: 'A' },\n  { key: \"desktop-expanded\", title: 'B' },\n];\nconst other = { key: 'not-a-screen' };",
      ),
    ).toEqual(['mobile-rail', 'desktop-expanded']);
    expect(findScreenKeys('const OTHER = [];')).toEqual([]);
  });

  it('parses /dev preview routes with a screen key', () => {
    expect(parsePreviewRoute('/dev/stories?screen=mobile-rail')).toEqual({
      surface: 'stories',
      screen: 'mobile-rail',
      pageFile: 'src/pages/dev/stories.astro',
    });
    expect(parsePreviewRoute('/stories?screen=mobile-rail')).toBeNull();
    expect(parsePreviewRoute('/dev/stories')).toBeNull();
  });
});

describe('design manifest checker failure classes', () => {
  it('passes on a valid minimal fixture', async () => {
    const dir = await makeFixture();
    const result = await checkDesignManifest({ root: dir });
    expect(result.errors).toEqual([]);
    expect(result.entryCount).toBe(1);
  });

  it('fails when a committed baseline is not in the manifest', async () => {
    const dir = await makeFixture(async (d) => {
      await writeFile(
        path.join(d, 'e2e/__screenshots__/stories-mobile-extra-light.png'),
        Buffer.from([0x89]),
      );
    });
    const { errors } = await checkDesignManifest({ root: dir });
    expect(
      hasError(errors, 'unlisted baseline: e2e/__screenshots__/stories-mobile-extra-light.png'),
    ).toBe(true);
  });

  it('fails when a manifest baseline file is missing', async () => {
    const dir = await makeFixture(async (d) => {
      await rm(path.join(d, 'e2e/__screenshots__/stories-mobile-rail-light.png'));
    });
    const { errors } = await checkDesignManifest({ root: dir });
    expect(
      hasError(errors, 'baseline file e2e/__screenshots__/stories-mobile-rail-light.png is missing'),
    ).toBe(true);
  });

  it('fails when the route /dev page file is missing', async () => {
    const dir = await makeFixture(async (d) => {
      await rm(path.join(d, 'src/pages/dev/stories.astro'));
    });
    const { errors } = await checkDesignManifest({ root: dir });
    expect(hasError(errors, 'route page src/pages/dev/stories.astro is missing')).toBe(true);
  });

  it('fails when the route screen key is not defined in the page', async () => {
    const dir = await makeFixture(async (d) => {
      await writeFile(
        path.join(d, 'src/pages/dev/stories.astro'),
        "const SCREENS = [{ key: 'desktop-carousel', title: 'Desktop' }];\n",
      );
    });
    const { errors } = await checkDesignManifest({ root: dir });
    expect(
      hasError(errors, 'route screen "mobile-rail" is not defined in src/pages/dev/stories.astro'),
    ).toBe(true);
  });

  it('fails when the test spec lacks toHaveScreenshot for the baseline', async () => {
    const dir = await makeFixture(async (d) => {
      await writeFile(
        path.join(d, 'e2e/stories.spec.ts'),
        "test('stories mobile rail (light)', async () => {});\n",
      );
    });
    const { errors } = await checkDesignManifest({ root: dir });
    expect(
      hasError(
        errors,
        "e2e/stories.spec.ts has no toHaveScreenshot('stories-mobile-rail-light.png') assertion",
      ),
    ).toBe(true);
  });

  it('fails when the test spec file is missing', async () => {
    const dir = await makeFixture(async (d) => {
      await rm(path.join(d, 'e2e/stories.spec.ts'));
    });
    const { errors } = await checkDesignManifest({ root: dir });
    expect(hasError(errors, 'test spec e2e/stories.spec.ts is missing')).toBe(true);
  });

  it('fails when the spec markdown file is missing', async () => {
    const dir = await makeFixture(async (d) => {
      await writeManifest(d, [{ ...VALID_ENTRY, spec: 'docs/missing.md#stories-heading' }]);
    });
    const { errors } = await checkDesignManifest({ root: dir });
    expect(hasError(errors, 'spec file docs/missing.md is missing')).toBe(true);
  });

  it('fails when the spec markdown anchor does not resolve', async () => {
    const dir = await makeFixture(async (d) => {
      await writeManifest(d, [{ ...VALID_ENTRY, spec: 'docs/design.md#missing-heading' }]);
    });
    const { errors } = await checkDesignManifest({ root: dir });
    expect(
      hasError(errors, 'spec anchor "#missing-heading" not found in docs/design.md'),
    ).toBe(true);
  });

  it('fails on duplicate ids and baselines', async () => {
    const dir = await makeFixture(async (d) => {
      await writeManifest(d, [VALID_ENTRY, { ...VALID_ENTRY }]);
    });
    const { errors } = await checkDesignManifest({ root: dir });
    expect(hasError(errors, 'duplicate id "stories-mobile-rail-light"')).toBe(true);
    expect(
      hasError(errors, 'duplicate baseline "e2e/__screenshots__/stories-mobile-rail-light.png"'),
    ).toBe(true);
  });

  it('fails on a bad viewport or theme', async () => {
    const dir = await makeFixture(async (d) => {
      await writeManifest(d, [
        { ...VALID_ENTRY, viewport: { width: 800, height: 600 }, theme: 'sepia' },
      ]);
    });
    const { errors } = await checkDesignManifest({ root: dir });
    expect(hasError(errors, 'viewport must be 390x844 or 1440x900')).toBe(true);
    expect(hasError(errors, 'theme must be "light" or "dark"')).toBe(true);
  });

  it('fails when tokens.css is stale against design/tokens.json', async () => {
    const dir = await makeFixture(async (d) => {
      await writeFile(path.join(d, 'src/styles/tokens.css'), ':root { --stale: 1; }\n');
    });
    const { errors } = await checkDesignManifest({ root: dir });
    expect(hasError(errors, 'src/styles/tokens.css is out of date with design/tokens.json')).toBe(
      true,
    );
  });

  it('fails when design/manifest.json is missing or unreadable', async () => {
    const dir = await makeFixture(async (d) => {
      await rm(path.join(d, 'design/manifest.json'));
    });
    const { errors } = await checkDesignManifest({ root: dir });
    expect(hasError(errors, 'design/manifest.json:')).toBe(true);
  });
});

describe('dev design-manifest reader', () => {
  it('loads the real manifest and groups entries deterministically by surface', async () => {
    const manifest = await loadDesignManifest();
    expect(manifest.version).toBe(1);
    expect(manifest.entries).toHaveLength(58);
    const groups = groupManifestBySurface(manifest.entries);
    expect(groups.map((group) => [group.surface, group.entries.length])).toEqual([
      ['stories', 20],
      ['messages', 8],
      ['profile', 8],
      ['home', 10],
      ['landing', 4],
      ['errors', 8],
    ]);
    expect(baselineSrc(groups[0].entries[0])).toBe(
      '/dev/design-baseline/stories-mobile-rail-light.png',
    );
  });

  it('reads allowlisted baseline PNGs at request time and refuses anything else', async () => {
    const bytes = await readDesignBaseline('stories-mobile-rail-light.png');
    expect(bytes).not.toBeNull();
    expect(Array.from(bytes?.subarray(0, PNG_SIGNATURE.length) ?? [])).toEqual(PNG_SIGNATURE);
    expect(await readDesignBaseline('missing.png')).toBeNull();
    expect(await readDesignBaseline('../design/manifest.json')).toBeNull();
    expect(await readDesignBaseline('README.md')).toBeNull();
  });

  it('refuses a baseline filename that is not listed in the manifest', async () => {
    expect(await readDesignBaseline('stories-mobile-other.png')).toBeNull();
  });
});
