// Validates design/manifest.json, the index of every committed screenshot
// baseline state (one entry per e2e/__screenshots__/*.png). Runs in CI's
// `check` job as `pnpm design:check` (node scripts/check-design-manifest.mjs).
//
// Manifest shape:
//   { version: 1, entries: [{
//     id, surface, title, route: "/dev/<surface>?screen=<key>",
//     viewport: { width, height } (390x844 or 1440x900), theme: "light" | "dark",
//     baseline: "e2e/__screenshots__/<file>.png", spec: "docs/...#<anchor>",
//     test: { file: "e2e/<spec>.ts", title: "<test title>" }, designRef?: string
//   }] }
// Entries are in deterministic surface/screen/theme order.
//
// Exits non-zero when a committed baseline is not in the manifest, a manifest
// baseline is missing, the route's /dev page or `screen` key is missing, the
// spec file lacks toHaveScreenshot('<baseline>') or the test title, a spec
// markdown file or heading anchor does not resolve, ids/baselines duplicate,
// viewport/theme is invalid, or src/styles/tokens.css is stale against
// design/tokens.json (the comparison `node scripts/build-tokens.mjs --check`
// makes). Zero dependencies; unit tests in src/server/design-manifest.unit.test.ts.
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTokensCss } from './build-tokens.mjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCREENSHOT_DIR = 'e2e/__screenshots__';
const ALLOWED_VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
];

// GitHub-style heading slug: lowercase, drop punctuation (keep letters, digits,
// spaces, `_` and `-`), turn each space into a hyphen.
export function slugifyHeading(text) {
  return String(text)
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

// Heading anchors in a markdown file (fenced code blocks ignored), matching
// the anchors used across docs/ (e.g. `#8-sign-in--landing`).
export function markdownAnchors(markdown) {
  const anchors = [];
  const seen = new Map();
  let inFence = false;
  for (const line of markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const base = slugifyHeading(match[1]);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.push(count === 0 ? base : `${base}-${count}`);
  }
  return anchors;
}

// `screen` keys declared in a /dev page's `const SCREENS = [...]` array.
export function findScreenKeys(pageSource) {
  const block = /const\s+SCREENS[^=]*=\s*\[([\s\S]*?)\];/.exec(pageSource);
  if (!block) return [];
  const keys = [];
  for (const match of block[1].matchAll(/\bkey:\s*(['"])([^'"]+)\1/g)) {
    keys.push(match[2]);
  }
  return keys;
}

export function parsePreviewRoute(route) {
  if (typeof route !== 'string') return null;
  const match = /^\/dev\/([a-z0-9-]+)\?screen=([a-z0-9-]+)$/.exec(route);
  if (!match) return null;
  return {
    surface: match[1],
    screen: match[2],
    pageFile: `src/pages/dev/${match[1]}.astro`,
  };
}

async function fileExists(file) {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

async function readText(file) {
  try {
    return await readFile(file, 'utf8');
  } catch {
    return null;
  }
}

function isAllowedViewport(viewport) {
  return (
    viewport !== null &&
    typeof viewport === 'object' &&
    !Array.isArray(viewport) &&
    ALLOWED_VIEWPORTS.some(
      (allowed) => viewport.width === allowed.width && viewport.height === allowed.height,
    )
  );
}

export async function checkDesignManifest({ root = DEFAULT_ROOT } = {}) {
  const errors = [];
  const manifestPath = path.join(root, 'design', 'manifest.json');
  let manifest;
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { errors: [`design/manifest.json: ${message}`], entryCount: 0, baselineCount: 0 };
  }
  if (!manifest || typeof manifest !== 'object' || manifest.version !== 1) {
    errors.push('design/manifest.json: version must be 1');
  }
  if (!Array.isArray(manifest?.entries)) {
    errors.push('design/manifest.json: entries must be an array');
    return { errors, entryCount: 0, baselineCount: 0 };
  }
  const entries = manifest.entries;

  const ids = new Set();
  const baselines = new Set();
  const pageCache = new Map();
  const testCache = new Map();
  const docCache = new Map();

  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    const label = `entries[${index}]`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`${label}: expected an object`);
      continue;
    }
    const id = typeof entry.id === 'string' && entry.id.trim() !== '' ? entry.id : null;
    if (!id) {
      errors.push(`${label}: id must be a non-empty string`);
    } else if (ids.has(id)) {
      errors.push(`${label}: duplicate id "${id}"`);
    } else {
      ids.add(id);
    }
    const ref = id ? `"${id}"` : label;

    if (typeof entry.title !== 'string' || entry.title.trim() === '') {
      errors.push(`${ref}: title must be a non-empty string`);
    }
    const surface =
      typeof entry.surface === 'string' && /^[a-z][a-z0-9-]*$/.test(entry.surface)
        ? entry.surface
        : null;
    if (!surface) errors.push(`${ref}: surface must be a lowercase slug`);

    if (entry.theme !== 'light' && entry.theme !== 'dark') {
      errors.push(`${ref}: theme must be "light" or "dark"`);
    }
    if (!isAllowedViewport(entry.viewport)) {
      errors.push(`${ref}: viewport must be 390x844 or 1440x900`);
    }

    // Route -> /dev page file and its SCREENS key.
    const parsed = parsePreviewRoute(entry.route);
    if (!parsed) {
      errors.push(`${ref}: route must look like /dev/<surface>?screen=<key>`);
    } else {
      if (surface && parsed.surface !== surface) {
        errors.push(`${ref}: route surface "${parsed.surface}" does not match surface "${surface}"`);
      }
      if (!pageCache.has(parsed.pageFile)) {
        const source = await readText(path.join(root, parsed.pageFile));
        pageCache.set(parsed.pageFile, source === null ? null : findScreenKeys(source));
      }
      const keys = pageCache.get(parsed.pageFile);
      if (keys === null) {
        errors.push(`${ref}: route page ${parsed.pageFile} is missing`);
      } else if (!keys.includes(parsed.screen)) {
        errors.push(`${ref}: route screen "${parsed.screen}" is not defined in ${parsed.pageFile}`);
      }
    }

    // Baseline file.
    let filename = null;
    if (
      typeof entry.baseline !== 'string' ||
      !/^e2e\/__screenshots__\/[a-z0-9-]+\.png$/.test(entry.baseline)
    ) {
      errors.push(`${ref}: baseline must be e2e/__screenshots__/<file>.png`);
    } else {
      filename = path.posix.basename(entry.baseline);
      if (baselines.has(entry.baseline)) {
        errors.push(`${ref}: duplicate baseline "${entry.baseline}"`);
      } else {
        baselines.add(entry.baseline);
      }
      if (!(await fileExists(path.join(root, entry.baseline)))) {
        errors.push(`${ref}: baseline file ${entry.baseline} is missing`);
      }
    }

    // Test spec: file exists, has the screenshot assertion and the test title.
    const test = entry.test;
    if (
      !test ||
      typeof test !== 'object' ||
      typeof test.file !== 'string' ||
      test.file.trim() === '' ||
      typeof test.title !== 'string' ||
      test.title.trim() === ''
    ) {
      errors.push(`${ref}: test must be { file, title }`);
    } else if (!test.file.startsWith('e2e/') || !test.file.endsWith('.ts')) {
      errors.push(`${ref}: test.file must be an e2e/*.ts spec`);
    } else {
      if (!testCache.has(test.file)) {
        testCache.set(test.file, await readText(path.join(root, test.file)));
      }
      const source = testCache.get(test.file);
      if (source === null) {
        errors.push(`${ref}: test spec ${test.file} is missing`);
      } else {
        if (filename && !source.includes(`toHaveScreenshot('${filename}'`)) {
          errors.push(`${ref}: ${test.file} has no toHaveScreenshot('${filename}') assertion`);
        }
        if (!source.includes(`test('${test.title}'`)) {
          errors.push(`${ref}: test "${test.title}" is not defined in ${test.file}`);
        }
      }
    }

    // Spec markdown file and heading anchor.
    if (typeof entry.spec !== 'string' || !entry.spec.startsWith('docs/')) {
      errors.push(`${ref}: spec must be a docs/ markdown path with #anchor`);
    } else {
      const hash = entry.spec.indexOf('#');
      const file = hash === -1 ? entry.spec : entry.spec.slice(0, hash);
      const anchor = hash === -1 ? '' : entry.spec.slice(hash + 1);
      if (!anchor) {
        errors.push(`${ref}: spec must include a #heading-anchor`);
      }
      if (!docCache.has(file)) {
        const markdown = await readText(path.join(root, file));
        docCache.set(file, markdown === null ? null : markdownAnchors(markdown));
      }
      const anchors = docCache.get(file);
      if (anchors === null) {
        errors.push(`${ref}: spec file ${file} is missing`);
      } else if (anchor && !anchors.includes(anchor)) {
        errors.push(`${ref}: spec anchor "#${anchor}" not found in ${file}`);
      }
    }

    if (entry.designRef !== undefined) {
      if (typeof entry.designRef !== 'string' || entry.designRef.trim() === '') {
        errors.push(`${ref}: designRef must be a non-empty string when present`);
      }
    }
  }

  // Every committed baseline must be listed.
  try {
    const dir = path.join(root, SCREENSHOT_DIR);
    const names = (await readdir(dir, { withFileTypes: true }))
      .filter((item) => item.isFile() && item.name.endsWith('.png'))
      .map((item) => item.name)
      .sort();
    for (const name of names) {
      const relative = `${SCREENSHOT_DIR}/${name}`;
      if (!baselines.has(relative)) {
        errors.push(`unlisted baseline: ${relative} (add it to design/manifest.json)`);
      }
    }
  } catch {
    errors.push(`screenshot directory ${SCREENSHOT_DIR} is missing`);
  }

  // Generated tokens must match design/tokens.json (build-tokens.mjs --check).
  try {
    const tokens = JSON.parse(await readFile(path.join(root, 'design', 'tokens.json'), 'utf8'));
    const expected = buildTokensCss(tokens);
    const current = await readText(path.join(root, 'src/styles/tokens.css'));
    if (current !== expected) {
      errors.push(
        'src/styles/tokens.css is out of date with design/tokens.json: run pnpm tokens:build',
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    errors.push(`tokens: ${message}`);
  }

  return { errors, entryCount: entries.length, baselineCount: baselines.size };
}

async function main() {
  const { errors, entryCount, baselineCount } = await checkDesignManifest({ root: DEFAULT_ROOT });
  if (errors.length > 0) {
    for (const line of errors) console.error(line);
    console.error(`${errors.length} design manifest error(s)`);
    process.exitCode = 1;
    return;
  }
  console.log(`checked ${entryCount} manifest entries, ${baselineCount} baselines: ok`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
