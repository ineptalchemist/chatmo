import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./global.css', import.meta.url), 'utf8');

describe('router pending polish', () => {
  it('uses a delayed opacity-only cue and is disabled for reduced motion', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\)[\s\S]*#main\[aria-busy="true"\]/);
    expect(css).toMatch(/#main\[aria-busy="true"\][\s\S]*opacity:\s*0\.72/);
    expect(css).toMatch(/#main\[aria-busy="true"\][\s\S]*transition-delay:\s*90ms/);
  });
});
