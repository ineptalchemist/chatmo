import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const nativeDir = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

function collectTsFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry.startsWith('.')) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) files.push(...collectTsFiles(path));
    else if (path.endsWith('.ts')) files.push(path);
  }
  return files;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

const importPattern = /(?:from\s*|import\s*\(\s*|import\s*)['"]([^'"]+)['"]/g;

function importsOf(source: string): string[] {
  const result: string[] = [];
  for (const match of stripComments(source).matchAll(importPattern)) {
    const specifier = match[1];
    if (specifier) result.push(specifier);
  }
  return result;
}

describe('import boundary (D38)', () => {
  it('native/src never imports src/server or a node: builtin', () => {
    const files = collectTsFiles(join(nativeDir, 'src'));
    expect(files.length).toBeGreaterThan(0);
    const violations: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const specifier of importsOf(source)) {
        const rel = relative(nativeDir, file);
        if (specifier.startsWith('node:')) violations.push(`${rel} -> ${specifier}`);
        if (/(^|\/)src\/server(\/|$)/.test(specifier)) violations.push(`${rel} -> ${specifier}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('shared/ never imports a node: builtin', () => {
    const files = collectTsFiles(join(repoRoot, 'shared'));
    expect(files.length).toBeGreaterThan(0);
    const violations: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const specifier of importsOf(source)) {
        if (specifier.startsWith('node:')) {
          violations.push(`${relative(repoRoot, file)} -> ${specifier}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('web re-export shims point at shared modules', () => {
    for (const name of [
      'payload',
      'mutual-rules',
      'image-type',
      'media-limits',
      'story-submission',
    ]) {
      const shim = readFileSync(join(repoRoot, 'src', 'server', `${name}.ts`), 'utf8');
      expect(shim).toMatch(new RegExp(`export \\* from ['"]\\.\\./\\.\\./shared/${name}(\\.ts)?['"]`));
      const shared = readFileSync(join(repoRoot, 'shared', `${name}.ts`), 'utf8');
      expect(shared.length).toBeGreaterThan(0);
    }
  });
});
