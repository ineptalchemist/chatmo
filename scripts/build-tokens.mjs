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

const ALLOWED_TYPES = new Set([
  'color',
  'dimension',
  'duration',
  'fontFamily',
  'fontWeight',
  'number',
  'cubicBezier',
  'shadow',
  'string',
]);

const REQUIRED_GROUPS = [
  'palette',
  'glass',
  'gradient',
  'typography',
  'space',
  'radius',
  'border',
  'elevation',
  'motion',
  'size',
];

function fail(message) {
  throw new Error(`tokens: ${message}`);
}

function kebab(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
}

function findAlias(value) {
  if (typeof value === 'string') {
    return /^\{[^{}]+\}$/.test(value.trim()) ? value.trim() : null;
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      const alias = findAlias(entry);
      if (alias) return alias;
    }
  }
  return null;
}

function formatValue(token, tokenPath = '<token>') {
  if (!token || typeof token !== 'object' || Array.isArray(token)) {
    fail(`${tokenPath}: expected a token object with $type and $value`);
  }
  const { $type: type, $value: value } = token;
  if (typeof type !== 'string' || !ALLOWED_TYPES.has(type)) {
    fail(
      `${tokenPath}: unknown $type ${JSON.stringify(type)} (allowed: ${[...ALLOWED_TYPES].join(', ')})`,
    );
  }
  if (value === undefined || value === null) {
    fail(`${tokenPath}: missing $value`);
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    fail(`${tokenPath}: object-valued $value is not supported`);
  }
  const alias = findAlias(value);
  if (alias) {
    fail(`${tokenPath}: unresolved alias ${alias}`);
  }

  switch (type) {
    case 'fontFamily': {
      const families = Array.isArray(value) ? value : [value];
      if (
        families.length === 0 ||
        families.some((family) => typeof family !== 'string' || family.trim() === '')
      ) {
        fail(`${tokenPath}: fontFamily must be a non-empty string or array of strings`);
      }
      return families.map((family) => (/\s/.test(family) ? `"${family}"` : family)).join(', ');
    }
    case 'cubicBezier': {
      if (
        !Array.isArray(value) ||
        value.length !== 4 ||
        value.some((entry) => typeof entry !== 'number' || !Number.isFinite(entry))
      ) {
        fail(`${tokenPath}: cubicBezier must be an array of four finite numbers`);
      }
      return `cubic-bezier(${value.join(', ')})`;
    }
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        fail(`${tokenPath}: number must be finite`);
      }
      return String(value);
    case 'fontWeight':
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 1 || value > 1000) {
        fail(`${tokenPath}: fontWeight must be a number between 1 and 1000`);
      }
      return String(value);
    case 'color':
    case 'dimension':
    case 'duration':
    case 'shadow':
    case 'string':
      if (Array.isArray(value) || typeof value !== 'string' || value.trim() === '') {
        fail(`${tokenPath}: ${type} must be a non-empty string`);
      }
      return value;
    default:
      return fail(`${tokenPath}: unknown $type ${JSON.stringify(type)}`);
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

function leafTokens(group, prefix = [], pathPrefix = '') {
  const out = [];
  for (const [key, value] of tokenEntries(group)) {
    const next = [...prefix, key];
    const nextPath = pathPrefix ? `${pathPrefix}.${key}` : key;
    if (isToken(value)) out.push({ path: next, token: value, tokenPath: nextPath });
    else if (value && typeof value === 'object' && !Array.isArray(value)) {
      out.push(...leafTokens(value, next, nextPath));
    } else {
      fail(`${nextPath}: expected a token or nested group`);
    }
  }
  return out;
}

function requireObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail(`missing token group "${label}"`);
  }
  return value;
}

function validateTokens(tokens) {
  requireObject(tokens, 'root');
  for (const group of REQUIRED_GROUPS) {
    requireObject(tokens[group], group);
  }
  for (const theme of ['light', 'dark']) {
    requireObject(tokens.palette[theme], `palette.${theme}`);
    requireObject(tokens.glass[theme], `glass.${theme}`);
  }
  requireObject(tokens.gradient.camera, 'gradient.camera');
  requireObject(tokens.gradient.compose, 'gradient.compose');
  requireObject(tokens.gradient.art, 'gradient.art');
  requireObject(tokens.glass.scrim, 'glass.scrim');
  requireObject(tokens.glass.pill, 'glass.pill');

  const light = tokens.palette.light;
  const dark = tokens.palette.dark;
  const lightRoles = Object.keys(light).filter((key) => !key.startsWith('$'));
  const darkRoles = Object.keys(dark).filter((key) => !key.startsWith('$'));
  for (const role of lightRoles) {
    if (!isToken(light[role])) fail(`palette.light.${role}: expected a token`);
    if (!isToken(dark[role])) {
      fail(`palette.dark.${role}: every light role needs a dark counterpart`);
    }
  }
  for (const role of darkRoles) {
    if (!(role in light)) {
      fail(`palette.light.${role}: dark-only roles are not supported`);
    }
  }

  if (tokens.elevation.dark !== undefined) {
    requireObject(tokens.elevation.dark, 'elevation.dark');
    const lightElevation = Object.keys(tokens.elevation).filter(
      (key) => !key.startsWith('$') && key !== 'dark',
    );
    for (const key of Object.keys(tokens.elevation.dark).filter((key) => !key.startsWith('$'))) {
      if (!lightElevation.includes(key)) {
        fail(`elevation.dark.${key}: no matching light elevation token`);
      }
    }
  }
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
      lines.push(
        declaration(
          `palette-${theme}-${kebab(key)}`,
          formatValue(token, `palette.${theme}.${key}`),
        ),
      );
    }
  }

  section('Themed colour roles (light; dark overrides below)');
  const light = tokens.palette.light;
  const roles = Object.keys(light).filter((key) => !key.startsWith('$'));
  for (const role of roles) {
    lines.push(
      declaration(`color-${kebab(role)}`, formatValue(light[role], `palette.light.${role}`)),
    );
  }
  lines.push(declaration('color-accent', 'var(--color-berry)'));
  lines.push(declaration('color-accent-ink', 'var(--color-surface)'));
  lines.push(declaration('color-border', 'var(--color-hairline)'));
  lines.push(declaration('color-border-strong', 'var(--color-boundary)'));

  section('Glass');
  for (const theme of ['light', 'dark']) {
    for (const [key, token] of tokenEntries(tokens.glass[theme])) {
      lines.push(
        declaration(`glass-${theme}-${kebab(key)}`, formatValue(token, `glass.${theme}.${key}`)),
      );
    }
  }
  for (const [key, token] of tokenEntries(tokens.glass.light)) {
    lines.push(declaration(`glass-${kebab(key)}`, formatValue(token, `glass.light.${key}`)));
  }
  for (const group of ['scrim', 'pill']) {
    for (const [key, token] of tokenEntries(tokens.glass[group])) {
      lines.push(
        declaration(
          `glass-${group}-${kebab(key)}`,
          formatValue(token, `glass.${group}.${key}`),
        ),
      );
    }
  }

  section('Gradients');
  for (const name of ['camera', 'compose']) {
    const recipe = tokens.gradient[name];
    const entries = tokenEntries(recipe);
    const values = Object.fromEntries(
      entries.map(([key, token]) => [
        key,
        formatValue(token, `gradient.${name}.${key}`),
      ]),
    );
    const angle = values.angle;
    lines.push(declaration(`gradient-${name}-angle`, angle));
    for (const [key, token] of entries) {
      if (key === 'angle') continue;
      lines.push(
        declaration(`gradient-${name}-${kebab(key)}`, formatValue(token, `gradient.${name}.${key}`)),
      );
    }
    lines.push(
      declaration(
        `gradient-${name}-light`,
        `linear-gradient(${angle}, ${values.lightFrom}, ${values.lightTo})`,
      ),
    );
    lines.push(
      declaration(
        `gradient-${name}-dark`,
        `linear-gradient(${angle}, ${values.darkFrom}, ${values.darkTo})`,
      ),
    );
    lines.push(declaration(`gradient-${name}-from`, values.lightFrom));
    lines.push(declaration(`gradient-${name}-to`, values.lightTo));
    lines.push(declaration(`gradient-${name}`, `var(--gradient-${name}-light)`));
  }
  for (const [key, token] of tokenEntries(tokens.gradient.art)) {
    if (isToken(token)) {
      lines.push(
        declaration(
          `gradient-art-${kebab(key)}`,
          formatValue(token, `gradient.art.${key}`),
        ),
      );
    }
  }

  section('Typography');
  for (const { path: tokenPath, token, tokenPath: sourcePath } of leafTokens(
    tokens.typography,
    [],
    'typography',
  )) {
    lines.push(
      declaration(
        `typography-${tokenPath.map(kebab).join('-')}`,
        formatValue(token, sourcePath),
      ),
    );
  }

  section('Spacing');
  for (const { path: tokenPath, token, tokenPath: sourcePath } of leafTokens(
    tokens.space,
    [],
    'space',
  )) {
    lines.push(
      declaration(`space-${tokenPath.map(kebab).join('-')}`, formatValue(token, sourcePath)),
    );
  }

  section('Radius');
  for (const { path: tokenPath, token, tokenPath: sourcePath } of leafTokens(
    tokens.radius,
    [],
    'radius',
  )) {
    lines.push(
      declaration(`radius-${tokenPath.map(kebab).join('-')}`, formatValue(token, sourcePath)),
    );
  }

  section('Border widths');
  for (const { path: tokenPath, token, tokenPath: sourcePath } of leafTokens(
    tokens.border,
    [],
    'border',
  )) {
    lines.push(
      declaration(`border-${tokenPath.map(kebab).join('-')}`, formatValue(token, sourcePath)),
    );
  }

  section('Elevation');
  const lightElevation = Object.fromEntries(
    tokenEntries(tokens.elevation).filter(([key]) => key !== 'dark'),
  );
  for (const { path: tokenPath, token, tokenPath: sourcePath } of leafTokens(
    lightElevation,
    [],
    'elevation',
  )) {
    lines.push(
      declaration(
        `elevation-${tokenPath.map(kebab).join('-')}`,
        formatValue(token, sourcePath),
      ),
    );
  }

  section('Motion');
  for (const { path: tokenPath, token, tokenPath: sourcePath } of leafTokens(
    tokens.motion,
    [],
    'motion',
  )) {
    lines.push(
      declaration(`motion-${tokenPath.map(kebab).join('-')}`, formatValue(token, sourcePath)),
    );
  }

  section('Layout sizes');
  for (const { path: tokenPath, token, tokenPath: sourcePath } of leafTokens(
    tokens.size,
    [],
    'size',
  )) {
    lines.push(
      declaration(`size-${tokenPath.map(kebab).join('-')}`, formatValue(token, sourcePath)),
    );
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
    ['measure', 'var(--size-measure)'],
    ['focus-ring', 'var(--border-width-strong) solid var(--focus)'],
    ['focus-offset', 'var(--size-focus-offset)'],
  ];
  for (const [name, value] of aliases) lines.push(declaration(name, value));

  return `:root {\n${lines.join('\n')}\n}\n`;
}

function buildDark(tokens) {
  const light = tokens.palette.light;
  const dark = tokens.palette.dark;
  const lines = [];

  const roles = Object.keys(light).filter((key) => !key.startsWith('$'));
  for (const role of roles) {
    const token = dark[role];
    if (!isToken(token)) {
      fail(`palette.dark.${role}: every light role needs a dark counterpart`);
    }
    lines.push(
      declaration(
        `color-${kebab(role)}`,
        formatValue(token, `palette.dark.${role}`),
        '    ',
      ),
    );
  }

  lines.push('');
  lines.push('    /* Themed glass fills and gradient */');
  for (const [key, token] of tokenEntries(tokens.glass.dark)) {
    lines.push(
      declaration(
        `glass-${kebab(key)}`,
        formatValue(token, `glass.dark.${key}`),
        '    ',
      ),
    );
  }
  for (const name of ['camera', 'compose']) {
    const recipe = tokens.gradient[name];
    lines.push(
      declaration(
        `gradient-${name}-from`,
        formatValue(recipe.darkFrom, `gradient.${name}.darkFrom`),
        '    ',
      ),
    );
    lines.push(
      declaration(
        `gradient-${name}-to`,
        formatValue(recipe.darkTo, `gradient.${name}.darkTo`),
        '    ',
      ),
    );
    lines.push(declaration(`gradient-${name}`, `var(--gradient-${name}-dark)`, '    '));
  }

  if (tokens.elevation.dark) {
    lines.push('');
    lines.push('    /* Themed elevation */');
    for (const { path: tokenPath, token, tokenPath: sourcePath } of leafTokens(
      tokens.elevation.dark,
      [],
      'elevation.dark',
    )) {
      lines.push(
        declaration(
          `elevation-${tokenPath.map(kebab).join('-')}`,
          formatValue(token, sourcePath),
          '    ',
        ),
      );
    }
  }

  return `@media (prefers-color-scheme: dark) {\n  :root {\n${lines.join('\n')}\n  }\n}\n`;
}

export function buildTokensCss(tokens) {
  validateTokens(tokens);
  return `${HEADER}\n\n${buildRoot(tokens)}\n${buildDark(tokens)}`;
}

async function main() {
  try {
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
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
