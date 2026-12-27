// Web session management: two browser contexts can list and revoke sessions,
// while sign-out-everywhere removes both rows and the shared web OAuth grant.
import { test, expect } from '@playwright/test';
import { ORIGIN, signIn } from './helpers';

test('manage another browser session and sign out everywhere', async ({ browser }) => {
  const seed = await browser.newContext({ ignoreHTTPSErrors: true });
  try {
    const seedPage = await seed.newPage();
    await signIn(seedPage, 'alice');
    await seedPage.goto('/settings/sessions');
    await seedPage.getByLabel('I understand this signs out every web session.').check();
    await seedPage.getByRole('button', { name: 'Sign out everywhere' }).click();
    await expect(seedPage).toHaveURL(`${ORIGIN}/?signedout=1`);
  } finally {
    await seed.close();
  }

  const first = await browser.newContext({ ignoreHTTPSErrors: true });
  const second = await browser.newContext({ ignoreHTTPSErrors: true });
  try {
    const current = await first.newPage();
    const other = await second.newPage();
    await signIn(current, 'alice');
    await signIn(other, 'alice');

    await current.goto('/settings/sessions');
    await expect(current.getByRole('heading', { name: 'Sessions', level: 1 })).toBeVisible();
    const rows = current.getByRole('list', { name: 'Active web sessions' }).getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(current.getByText('Current session', { exact: true })).toHaveCount(1);
    await expect(current.getByText('Signed in', { exact: true })).toHaveCount(1);
    await expect(rows.getByText(/^Last used \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/)).toHaveCount(2);

    await current.getByRole('button', { name: 'Sign out this session' }).click();
    await expect(current).toHaveURL(`${ORIGIN}/settings/sessions`);
    await expect(rows).toHaveCount(1);
    await other.goto('/stories');
    await expect(other).toHaveURL(`${ORIGIN}/`);
    await current.reload();
    await expect(current).toHaveURL(`${ORIGIN}/settings/sessions`);

    await current.getByLabel('I understand this signs out every web session.').check();
    await current.getByRole('button', { name: 'Sign out everywhere' }).click();
    await expect(current).toHaveURL(`${ORIGIN}/?signedout=1`);
    expect((await first.cookies(ORIGIN)).find((cookie) => cookie.name === 'sid')).toBeUndefined();
    await current.goto('/stories');
    await expect(current).toHaveURL(`${ORIGIN}/`);
  } finally {
    await first.close();
    await second.close();
  }
});
