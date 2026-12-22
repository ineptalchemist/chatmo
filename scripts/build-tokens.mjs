// Generates src/styles/tokens.css from the W3C DTCG source design/tokens.json.
// Dependency-free Node ESM. Usage:
//   node scripts/build-tokens.mjs           write src/styles/tokens.css
//   node scripts/build-tokens.mjs --check   fail if tokens.css is stale
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(ROOT, 'design', 'tokens.json');
const OUTPUT = path.join(ROOT, 'src', 'styles', 'tokens.css');

const HEADER = '/* Generated from design/tokens.json by scripts/build-tokens.mjs; do not edit. */';

function kebab(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
}

function formatValue(token) {
  const { $type: type, $value: value } = token;
  switch (type) {
    case 'fontFamily':
      return (Array.isArray(value) ? value : [value])
        .map((family) => (/\s/.test(family) ? `"${family}"` : family))
        .join(', ');
    case 'cubicBezier':
      return `cubic-bezier(${value.join(', ')})`;
    case 'number':
    case 'fontWeight':
      return String(value);
    default:
      return String(value);
  }
}

function declaration(name, value, indent = '  ') {
  return `${indent}--${name}: ${value};`;
}

function isToken(node) {
  return node !== null && typeof node === 'object' && '$value' in node;
}

function tokenEntries(group) {
  return Object.entries(group).filter(([key]) => !key.startsWith('$'));
}

function leafTokens(group, prefix = []) {
  const out = [];
  for (const [key, value] of tokenEntries(group)) {
    const next = [...prefix, key];
    if (isToken(value)) out.push({ path: next, token: value });
    else if (value && typeof value === 'object') out.push(...leafTokens(value, next));
  }
  return out;
}

function buildRoot(tokens) {
  const lines = [];
  const section = (title) => {
    if (lines.length > 0) lines.push('');
    lines.push(`  /* ${title} */`);
  };

  lines.push('  color-scheme: light dark;');

  section('Raw palette (light / dark)');
  for (const theme of ['light', 'dark']) {
    for (const [key, token] of tokenEntries(tokens.palette[theme])) {
      lines.push(declaration(`palette-${theme}-${kebab(key)}`, formatValue(token)));
    }
  }

  section('Themed colour roles (light; dark overrides below)');
  const light = tokens.palette.light;
  const dark = tokens.palette.dark;
  const roles = [
    ...Object.keys(light).filter((key) => !key.startsWith('$')),
    ...Object.keys(dark).filter((key) => !key.startsWith('$') && !(key in light)),
  ];
  for (const role of roles) {
    if (isToken(light[role])) {
      lines.push(declaration(`color-${kebab(role)}`, formatValue(light[role])));
    }
  }
  lines.push(declaration('color-accent', 'var(--color-berry)'));
  lines.push(declaration('color-accent-ink', 'var(--color-surface)'));
  lines.push(declaration('color-border', 'var(--color-hairline)'));
  lines.push(declaration('color-border-strong', 'var(--color-boundary)'));

  section('Glass');
  for (const theme of ['light', 'dark']) {
    for (const [key, token] of tokenEntries(tokens.glass[theme])) {
      lines.push(declaration(`glass-${theme}-${kebab(key)}`, formatValue(token)));
    }
  }
  for (const [key, token] of tokenEntries(tokens.glass.light)) {
    lines.push(declaration(`glass-${kebab(key)}`, formatValue(token)));
  }
  for (const [key, token] of tokenEntries(tokens.glass.scrim)) {
    lines.push(declaration(`glass-scrim-${kebab(key)}`, formatValue(token)));
  }

  section('Gradients');
  const camera = tokens.gradient.camera;
  const cameraEntries = tokenEntries(camera);
  const cameraValues = Object.fromEntries(cameraEntries.map(([key, token]) => [key, formatValue(token)]));
  const angle = cameraValues.angle;
  lines.push(declaration('gradient-camera-angle', angle));
  for (const [key, token] of cameraEntries) {
    if (key === 'angle') continue;
    lines.push(declaration(`gradient-camera-${kebab(key)}`, formatValue(token)));
  }
  lines.push(
    declaration(
      'gradient-camera-light',
      `linear-gradient(${angle}, ${cameraValues.lightFrom}, ${cameraValues.lightTo})`,
    ),
  );
  lines.push(
    declaration(
      'gradient-camera-dark',
      `linear-gradient(${angle}, ${cameraValues.darkFrom}, ${cameraValues.darkTo})`,
    ),
  );
  lines.push(declaration('gradient-camera-from', cameraValues.lightFrom));
  lines.push(declaration('gradient-camera-to', cameraValues.lightTo));
  lines.push(declaration('gradient-camera', 'var(--gradient-camera-light)'));
  for (const [key, token] of tokenEntries(tokens.gradient.art)) {
    if (isToken(token)) {
      lines.push(declaration(`gradient-art-${kebab(key)}`, formatValue(token)));
    }
  }

  section('Typography');
  for (const { path: tokenPath, token } of leafTokens(tokens.typography)) {
    lines.push(declaration(`typography-${tokenPath.map(kebab).join('-')}`, formatValue(token)));
  }

  section('Spacing');
  for (const { path: tokenPath, token } of leafTokens(tokens.space)) {
    lines.push(declaration(`space-${tokenPath.map(kebab).join('-')}`, formatValue(token)));
  }

  section('Radius');
  for (const { path: tokenPath, token } of leafTokens(tokens.radius)) {
    lines.push(declaration(`radius-${tokenPath.map(kebab).join('-')}`, formatValue(token)));
  }

  section('Border widths');
  for (const { path: tokenPath, token } of leafTokens(tokens.border)) {
    lines.push(declaration(`border-${tokenPath.map(kebab).join('-')}`, formatValue(token)));
  }

  section('Elevation');
  for (const { path: tokenPath, token } of leafTokens(tokens.elevation)) {
    lines.push(declaration(`elevation-${tokenPath.map(kebab).join('-')}`, formatValue(token)));
  }

  section('Motion');
  for (const { path: tokenPath, token } of leafTokens(tokens.motion)) {
    lines.push(declaration(`motion-${tokenPath.map(kebab).join('-')}`, formatValue(token)));
  }

  section('Layout sizes');
  for (const { path: tokenPath, token } of leafTokens(tokens.size)) {
    lines.push(declaration(`size-${tokenPath.map(kebab).join('-')}`, formatValue(token)));
  }

  section('Compatibility aliases for pre-J3 surfaces (prefer the semantic tokens)');
  const aliases = [
    ['bg', 'var(--color-bg)'],
    ['surface', 'var(--color-surface)'],
    ['text', 'var(--color-text)'],
    ['muted', 'var(--color-muted)'],
    ['accent', 'var(--color-berry)'],
    ['accent-ink', 'var(--color-surface)'],
    ['border', 'var(--color-hairline)'],
    ['border-strong', 'var(--color-boundary)'],
    ['danger', 'var(--color-danger)'],
    ['danger-bg', 'var(--color-danger-bg)'],
    ['focus', 'var(--color-focus)'],
    ['font-sans', 'var(--typography-family-ui)'],
    ['font-mono', 'var(--typography-family-ui)'],
    ['text-xl', 'var(--typography-size-wordmark)'],
    ['text-lg', 'var(--typography-size-author)'],
    ['text-base', 'var(--typography-size-body)'],
    ['text-sm', 'var(--typography-size-body)'],
    ['text-xs', 'var(--typography-size-meta)'],
    ['radius-sm', 'var(--radius-control)'],
    ['radius-md', 'var(--radius-card)'],
    ['radius-full', 'var(--radius-pill)'],
    ['shadow-overlay', 'var(--elevation-dock)'],
    ['measure', '40rem'],
    ['focus-ring', 'var(--border-width-strong) solid var(--focus)'],
    ['focus-offset', '2px'],
  ];
  for (const [name, value] of aliases) lines.push(declaration(name, value));

  return `:root {\n${lines.join('\n')}\n}\n`;
}

function buildDark(tokens) {
  const light = tokens.palette.light;
  const dark = tokens.palette.dark;
  const lines = [];

  const roles = [
    ...Object.keys(light).filter((key) => !key.startsWith('$')),
    ...Object.keys(dark).filter((key) => !key.startsWith('$') && !(key in light)),
  ];
  for (const role of roles) {
    if (isToken(dark[role])) {
      lines.push(declaration(`color-${kebab(role)}`, formatValue(dark[role]), '    '));
    } else if (role === 'mutedSoft') {
      // tokens.json has no dark mutedSoft; follow dark muted for the decorative hint.
      lines.push(declaration('color-muted-soft', 'var(--color-muted)', '    '));
    }
  }

  lines.push('');
  lines.push('    /* Themed glass fills and gradient */');
  for (const [key, token] of tokenEntries(tokens.glass.dark)) {
    lines.push(declaration(`glass-${kebab(key)}`, formatValue(token), '    '));
  }
  const camera = tokens.gradient.camera;
  lines.push(declaration('gradient-camera-from', formatValue(camera.darkFrom), '    '));
  lines.push(declaration('gradient-camera-to', formatValue(camera.darkTo), '    '));
  lines.push(declaration('gradient-camera', 'var(--gradient-camera-dark)', '    '));

  return `@media (prefers-color-scheme: dark) {\n  :root {\n${lines.join('\n')}\n  }\n}\n`;
}

export function buildTokensCss(tokens) {
  return `${HEADER}\n\n${buildRoot(tokens)}\n${buildDark(tokens)}`;
}

async function main() {
  const tokens = JSON.parse(await readFile(SOURCE, 'utf8'));
  const css = buildTokensCss(tokens);
  const relative = path.relative(ROOT, OUTPUT);

  if (process.argv.includes('--check')) {
    let current = null;
    try {
      current = await readFile(OUTPUT, 'utf8');
    } catch {
      // handled as stale below
    }
    if (current !== css) {
      console.error(`${relative} is out of date: run pnpm tokens:build`);
      process.exitCode = 1;
      return;
    }
    console.log(`${relative} matches design/tokens.json`);
    return;
  }

  await writeFile(OUTPUT, css);
  console.log(`wrote ${relative} from design/tokens.json`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
