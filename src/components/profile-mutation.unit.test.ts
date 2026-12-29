// D44 profile progressive mutation contract and window-guarded lifecycle.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PROFILE_MUTATION_TIMEOUT_MS, createInviteLinkResult } from './profile-mutation';

const source = readFileSync(new URL('./profile-mutation.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../pages/profile.astro', import.meta.url), 'utf8');
const lists = readFileSync(new URL('./ProfileFriendsPanel.astro', import.meta.url), 'utf8');

describe('profile progressive mutations', () => {
  it('uses bounded same-origin JSON mutation requests and rollback affordances', () => {
    expect(PROFILE_MUTATION_TIMEOUT_MS).toBe(12_000);
    expect(source).toContain("import { submitMutation } from './mutation-client';");
    expect(source).toContain('await submitMutation({');
    expect(source).toContain('fallbackError: FAILED_COPY');
    expect(source).toContain('rollback(snapshot, root)');
    expect(source).toContain("button.disabled = busy");
  });

  it('binds once across initial loads and Astro swaps without JS globals on the server', () => {
    expect(source).toContain("typeof window === 'undefined'");
    expect(source).toContain("import { registerPageRuntime } from '../layouts/page-runtime';");
    expect(source).toContain("registerPageRuntime('profile-mutation'");
    expect(source).toContain("doc.addEventListener('astro:page-load'");
    expect(lists).toContain('initProfileMutations()');
  });

  it('marks native fallback forms while preserving method and action', () => {
    expect(lists).toContain('method="post" action="/profile" data-profile-mutation');
    for (const intent of ['accept', 'decline', 'cancel', 'unfriend']) {
      expect(lists).toContain(`value="${intent}"`);
    }
    expect(page).toContain("return Astro.redirect('/profile?tab=friends');");
    expect(lists).toContain('data-profile-friend-actions');
    expect(lists.indexOf('data-profile-friend-actions')).toBeLessThan(lists.indexOf('<form class="invite-form'));
  });
});


describe('capability invite links', () => {
  it('renders open outgoing invites as a link row with id-only cancellation', () => {
    expect(lists).toContain('invite.isOpenLink ?');
    expect(lists).toContain('<span class="friend-avatar friend-avatar--link"');
    expect(lists).toContain('<p class="friend-name">{invite.name}</p>');
    expect(lists).toContain('{!invite.isOpenLink && <span title={invite.did}>{invite.meta}</span>}');
    expect(lists).toContain('{invite.isOpenLink && <span>open link</span>}');
  });

  it('assembles the capability URL and returns fixed copy for 429', () => {
    expect(createInviteLinkResult(200, true, { invite: { id: 'abcdefghijklmnop' }, secret: 'a'.repeat(32) }, 'https://chatmo.test')).toEqual({
      ok: true,
      url: `https://chatmo.test/invite/abcdefghijklmnop#${'a'.repeat(32)}`,
    });
    expect(createInviteLinkResult(429, false, { error: 'RateLimited' }, 'https://chatmo.test')).toEqual({
      ok: false,
      message: 'You have five open invite links. Cancel one before creating another.',
    });
  });

  it('creates outside the invite form, exposes the one-time URL, and handles rate limits', () => {
    const closeForm = lists.indexOf('</form>');
    const createButton = lists.indexOf('data-create-invite-link');
    expect(createButton).toBeGreaterThan(closeForm);
    expect(source).toContain("fetch('/api/invites/create'");
    expect(source).toContain("body: '{}'");
  });
});
