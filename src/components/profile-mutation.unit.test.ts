// D44 profile progressive mutation contract and window-guarded lifecycle.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PROFILE_MUTATION_TIMEOUT_MS } from './profile-mutation';

const source = readFileSync(new URL('./profile-mutation.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../pages/profile.astro', import.meta.url), 'utf8');
const lists = readFileSync(new URL('./ProfileCircleLists.astro', import.meta.url), 'utf8');

describe('profile progressive mutations', () => {
  it('uses bounded same-origin JSON mutation requests and rollback affordances', () => {
    expect(PROFILE_MUTATION_TIMEOUT_MS).toBe(12_000);
    expect(source).toContain("credentials: 'same-origin'");
    expect(source).toContain("accept: 'application/json'");
    expect(source).toContain("'x-chatmo-mutation': '1'");
    expect(source).toContain('rollback(snapshot, root)');
    expect(source).toContain("button.disabled = busy");
  });

  it('binds once across initial loads and Astro swaps without JS globals on the server', () => {
    expect(source).toContain("typeof window === 'undefined'");
    expect(source).toContain("document.addEventListener('astro:after-swap'");
    expect(source).toContain("document.addEventListener('astro:page-load'");
    expect(lists).toContain('initProfileMutations()');
  });

  it('marks native fallback forms while preserving method and action', () => {
    expect(lists).toContain('method="post" action="/profile" data-profile-mutation');
    for (const intent of ['accept', 'decline', 'cancel', 'unfriend']) {
      expect(lists).toContain(`value="${intent}"`);
    }
    expect(page).toContain("return Astro.redirect('/profile');");
    expect(page.indexOf('data-profile-friend-actions')).toBeLessThan(page.indexOf('<ProfileFriendsIntro')); 
  });
});
