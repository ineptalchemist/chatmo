// Design-token CSS for the native shell (D38): reads design/tokens.json
// directly and emits the :root and prefers-color-scheme dark custom
// properties consumed by style.css (light/dark palette, glass, typography,
// space, radius, border, elevation, motion and layout sizes). Pure except for
// applyDesignTokens(document). Tests: native/test/tokens.test.ts.
import rawTokens from '../../design/tokens.json';

export interface TokenLeaf {
  $type?: string;
  $value?: unknown;
  $description?: string;
}

export type TokenGroup = { [key: string]: TokenLeaf | TokenGroup | string | undefined };

export interface DesignTokens {
  palette: {
    light: Record<string, TokenLeaf>;
    dark: Record<string, TokenLeaf>;
  };
  glass: {
    light: Record<string, TokenLeaf>;
    dark: Record<string, TokenLeaf>;
    scrim: Record<string, TokenLeaf>;
    pill: Record<string, TokenLeaf>;
  };
  gradient: {
    camera: Record<string, TokenLeaf>;
  };
  typography: TokenGroup;
  space: TokenGroup;
  radius: TokenGroup;
  border: TokenGroup;
  elevation: TokenGroup;
  motion: TokenGroup;
  size: TokenGroup;
}

export const designTokens = rawTokens as unknown as DesignTokens;

export const DESIGN_TOKENS_STYLE_ID = 'chatmo-design-tokens';

export function kebabTokenName(name: string): string {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
}

function isTokenLeaf(value: unknown): value is TokenLeaf {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    '$value' in (value as Record<string, unknown>)
  );
}

export function formatTokenValue(token: TokenLeaf): string {
  const value = token.$value;
  const type = token.$type;
  if (Array.isArray(value)) {
    if (type === 'cubicBezier') return `cubic-bezier(${value.join(', ')})`;
    if (type === 'fontFamily') {
      return value
        .map((family) => {
          const text = String(family);
          return /\s/.test(text) ? `"${text}"` : text;
        })
        .join(', ');
    }
    return value.join(', ');
  }
  return String(value ?? '');
}

interface LeafEntry {
  path: string[];
  token: TokenLeaf;
}

function collectLeaves(group: TokenGroup, prefix: string[] = []): LeafEntry[] {
  const leaves: LeafEntry[] = [];
  for (const [key, value] of Object.entries(group)) {
    if (key.startsWith('$')) continue;
    if (isTokenLeaf(value)) leaves.push({ path: [...prefix, key], token: value });
    else if (value && typeof value === 'object') {
      leaves.push(...collectLeaves(value as TokenGroup, [...prefix, key]));
    }
  }
  return leaves;
}

function varName(prefix: string, path: string[]): string {
  return [prefix, ...path.map(kebabTokenName)].join('-');
}

function declaration(name: string, value: string, indent = '  '): string {
  return `${indent}--${name}: ${value};`;
}

export function buildTokenCss(tokens: DesignTokens = designTokens): string {
  const root: string[] = ['  color-scheme: light dark;'];
  for (const [role, token] of Object.entries(tokens.palette.light)) {
    if (!isTokenLeaf(token)) continue;
    root.push(declaration(`palette-light-${kebabTokenName(role)}`, formatTokenValue(token)));
    root.push(declaration(`color-${kebabTokenName(role)}`, formatTokenValue(token)));
  }
  root.push(declaration('color-accent', 'var(--color-berry)'));
  root.push(declaration('color-accent-ink', 'var(--color-surface)'));
  root.push(declaration('color-border', 'var(--color-hairline)'));
  root.push(declaration('color-border-strong', 'var(--color-boundary)'));

  for (const [key, token] of Object.entries(tokens.glass.light)) {
    if (isTokenLeaf(token)) root.push(declaration(`glass-${kebabTokenName(key)}`, formatTokenValue(token)));
  }
  for (const [key, token] of Object.entries(tokens.glass.scrim)) {
    if (isTokenLeaf(token)) {
      root.push(declaration(`glass-scrim-${kebabTokenName(key)}`, formatTokenValue(token)));
    }
  }
  for (const [key, token] of Object.entries(tokens.glass.pill)) {
    if (isTokenLeaf(token)) {
      root.push(declaration(`glass-pill-${kebabTokenName(key)}`, formatTokenValue(token)));
    }
  }

  const camera = tokens.gradient?.camera ?? {};
  const cameraAngle = camera.angle && isTokenLeaf(camera.angle) ? formatTokenValue(camera.angle) : '135deg';
  const lightFrom = camera.lightFrom && isTokenLeaf(camera.lightFrom) ? formatTokenValue(camera.lightFrom) : '';
  const lightTo = camera.lightTo && isTokenLeaf(camera.lightTo) ? formatTokenValue(camera.lightTo) : '';
  if (lightFrom && lightTo) {
    root.push(declaration('gradient-camera-angle', cameraAngle));
    root.push(declaration('gradient-camera', `linear-gradient(${cameraAngle}, ${lightFrom}, ${lightTo})`));
  }

  const groups: Array<[string, TokenGroup]> = [
    ['typography', tokens.typography],
    ['space', tokens.space],
    ['radius', tokens.radius],
    ['border', tokens.border],
    ['elevation', tokens.elevation],
    ['motion', tokens.motion],
    ['size', tokens.size],
  ];
  for (const [prefix, group] of groups) {
    if (!group || typeof group !== 'object') continue;
    for (const leaf of collectLeaves(group)) {
      if (prefix === 'elevation' && leaf.path[0] === 'dark') continue;
      root.push(declaration(varName(prefix, leaf.path), formatTokenValue(leaf.token)));
    }
  }

  const dark: string[] = [];
  for (const [role, token] of Object.entries(tokens.palette.dark)) {
    if (!isTokenLeaf(token)) continue;
    dark.push(declaration(`palette-dark-${kebabTokenName(role)}`, formatTokenValue(token), '    '));
    dark.push(declaration(`color-${kebabTokenName(role)}`, formatTokenValue(token), '    '));
  }
  for (const [key, token] of Object.entries(tokens.glass.dark)) {
    if (isTokenLeaf(token)) dark.push(declaration(`glass-${kebabTokenName(key)}`, formatTokenValue(token), '    '));
  }
  const darkFrom = camera.darkFrom && isTokenLeaf(camera.darkFrom) ? formatTokenValue(camera.darkFrom) : '';
  const darkTo = camera.darkTo && isTokenLeaf(camera.darkTo) ? formatTokenValue(camera.darkTo) : '';
  if (darkFrom && darkTo) {
    dark.push(declaration('gradient-camera', `linear-gradient(${cameraAngle}, ${darkFrom}, ${darkTo})`, '    '));
  }
  const darkElevation = tokens.elevation?.dark;
  if (darkElevation && typeof darkElevation === 'object') {
    for (const leaf of collectLeaves(darkElevation as TokenGroup)) {
      dark.push(declaration(varName('elevation', leaf.path), formatTokenValue(leaf.token), '    '));
    }
  }

  return `${':root {\n' + root.join('\n') + '\n}\n\n@media (prefers-color-scheme: dark) {\n  :root {\n' + dark.join('\n') + '\n  }\n}\n'}`;
}

export function applyDesignTokens(doc: Document = document, tokens: DesignTokens = designTokens): HTMLStyleElement {
  let style = doc.getElementById(DESIGN_TOKENS_STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = doc.createElement('style');
    style.id = DESIGN_TOKENS_STYLE_ID;
    doc.head.appendChild(style);
  }
  style.textContent = buildTokenCss(tokens);
  return style;
}
