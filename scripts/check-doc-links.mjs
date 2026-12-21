// Checks that relative links in markdown files resolve. Runs in the `docs` CI
// job with zero dependencies (plain `node scripts/check-doc-links.mjs`).
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const SKIP_DIRS = new Set([
  '.git', 'node_modules', '.astro', 'dist', 'test-results', 'data',
  'playwright-report',
]);

async function findMarkdown(dir, out) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.endsWith('.md') && entry.isFile()) {
      out.push(path.join(dir, entry.name));
    } else if (entry.isDirectory() && !SKIP_DIRS.has(entry.name)) {
      await findMarkdown(path.join(dir, entry.name), out);
    }
  }
}

// Inline links/images only: [text](target) and ![alt](target), with an
// optional <...> wrapped target and optional quoted title. Reference-style
// links, HTML tags and bare URLs are not checked.
const LINK = /(!?)\[([^\]\\]*(?:\\.[^\]\\]*)*)\]\(\s*(<[^>]*>|[^()\s]*)(?:\s+"(?:[^"\\]|\\.)*"|\s+'(?:[^'\\]|\\.)*')?\s*\)/g;
const IGNORED = /^(?:https?:|mailto:|tel:)/i;

function targets(line) {
  const found = [];
  for (const m of line.matchAll(LINK)) {
    let target = m[3];
    if (target.startsWith('<') && target.endsWith('>')) {
      target = target.slice(1, -1);
    }
    if (target === '' || IGNORED.test(target) || target.startsWith('#')) continue;
    found.push(target);
  }
  return found;
}

const root = process.argv[2] ?? process.cwd();
const files = [];
await findMarkdown(root, files);

let links = 0;
const broken = [];
for (const file of files) {
  const lines = (await readFile(file, 'utf8')).split('\n');
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) inFence = !inFence;
    if (inFence) continue;
    for (const target of targets(lines[i])) {
      links++;
      const fragment = target.indexOf('#');
      const clean = fragment === -1 ? target : target.slice(0, fragment);
      // A trailing fragment-only target was already skipped above.
      if (clean === '') continue;
      let resolved;
      try {
        resolved = decodeURIComponent(clean);
      } catch {
        resolved = clean; // malformed percent-encoding: check the raw target
      }
      try {
        await stat(path.resolve(path.dirname(file), resolved));
      } catch {
        broken.push(`${path.relative(root, file)}:${i + 1}: ${target}`);
      }
    }
  }
}

if (broken.length > 0) {
  for (const line of broken) console.error(line);
  console.error(
    `${broken.length} broken relative link(s) in ${files.length} markdown files`,
  );
  process.exit(1);
}
console.log(`checked ${files.length} markdown files, ${links} relative links: ok`);
