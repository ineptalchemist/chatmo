// Direct messages (D39): inbox and thread reading, send/reply, delete own
// message, non-mutual denied, and unfriend hiding the thread on both sides.
// Runs after the friend handshake; tears down the seeded Alice-Bob edge last.
import { test, expect } from '@playwright/test';
import { ORIGIN, fixtureMembers, signIn, signOut } from './helpers';

const SEED_TEXTS = [
  'Are you going to the Saturday market?',
  'Yes - bringing a pot of soup as usual.',
  'Save me a loaf from the corner stall?',
  'Already on the list. I will drop it by around ten.',
  'Perfect, thank you!',
];

test('direct messages: safe send/reply/delete, non-mutual denial and unfriend hide', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const members = fixtureMembers();
  const aliceDid = members.alice.did;
  const bobDid = members.bob.did;

  // Signed-out visits redirect to the sign-in landing page.
  await page.goto('/messages');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'come on in' })).toBeVisible();
  await page.goto(`/messages/${aliceDid}`);
  await expect(page).toHaveURL(`${ORIGIN}/`);

  // Dave has no mutuals: the no-mutuals inbox and a peer thread error state,
  // with no message text or composer, and a direct POST is refused.
  await signIn(page, 'dave');
  await page.goto('/messages');
  await expect(page.locator('[data-messages-stage="no-mutuals"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'your circle is empty' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'invite friends' })).toHaveAttribute(
    'href',
    '/profile',
  );
  await page.goto(`/messages/${aliceDid}`);
  await expect(page.locator('[data-thread-stage="error"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'conversation unavailable' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('that person is no longer in your circle.');
  await expect(page.locator('.message-row')).toHaveCount(0);
  await expect(page.locator('#message-text')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(SEED_TEXTS[0]);
  const davePost = await page.evaluate(
    async ({ url, text }) => {
      const body = new URLSearchParams();
      body.set('intent', 'send');
      body.set('text', text);
      const response = await fetch(url, { method: 'POST', body, redirect: 'follow' });
      return {
        status: response.status,
        redirected: response.redirected,
        html: await response.text(),
      };
    },
    { url: `/messages/${aliceDid}`, text: 'dave should not be able to send this' },
  );
  expect(davePost.status).toBe(200);
  expect(davePost.redirected).toBe(false);
  expect(davePost.html).toContain('that person is no longer in your circle.');
  expect(davePost.html).not.toContain('dave should not be able to send this');
  expect(davePost.html).not.toContain(SEED_TEXTS[0]);
  await signOut(page);

  // Alice enters her thread with Bob from the profile hub Message link. The
  // seeded two-outbox thread is merged oldest-first; only Alice's own rows
  // carry the delete form.
  await signIn(page, 'alice');
  await page.goto('/profile');
  const aliceBobRow = page
    .locator('.person-row--mutual')
    .filter({ has: page.locator(`.person__handle[title="${bobDid}"]`) });
  await expect(aliceBobRow).toBeVisible();
  const messageLink = aliceBobRow.getByRole('link', { name: 'Message Bob' });
  await expect(messageLink).toHaveAttribute('href', `/messages/${bobDid}`);
  await messageLink.click();
  await expect(page).toHaveURL(`${ORIGIN}/messages/${bobDid}`);
  await expect(page.locator('[data-thread-stage="thread"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Bob', level: 1 })).toBeVisible();
  await expect(page.locator('.message-text')).toHaveText(SEED_TEXTS);
  await expect(page.locator('.message-row--own')).toHaveCount(3);
  await expect(page.locator('.message-delete__button')).toHaveCount(3);
  await expect(page.locator('#message-text')).toHaveAttribute('maxlength', '1000');
  await expect(page.locator('#message-text')).toHaveAttribute('placeholder', 'write a message…');

  // Alice sends a message, then reads Bob's reply below it.
  const aliceText = `alice e2e dm ${Date.now()}`;
  await page.locator('#message-text').fill(aliceText);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.locator('.message-row').filter({ hasText: aliceText })).toBeVisible();
  await expect(page).toHaveURL(`${ORIGIN}/messages/${bobDid}`);
  await signOut(page);

  await signIn(page, 'bob');
  await page.goto('/messages');
  await expect(page.locator('[data-messages-stage="ready"]')).toBeVisible();
  await expect(page.locator('a.thread-row')).toHaveCount(1);
  const bobAliceRow = page.locator(`a.thread-row[href="/messages/${aliceDid}"]`);
  await expect(bobAliceRow).toBeVisible();
  await expect(bobAliceRow).toContainText('Alice');
  await expect(bobAliceRow).toContainText(aliceText);
  await bobAliceRow.click();
  await expect(page).toHaveURL(`${ORIGIN}/messages/${aliceDid}`);
  await expect(page.locator('[data-thread-stage="thread"]')).toBeVisible();
  await expect(page.locator('.message-row').filter({ hasText: aliceText })).toBeVisible();
  const bobReply = `bob reply e2e ${Date.now()}`;
  await page.locator('#message-text').fill(bobReply);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.locator('.message-row').filter({ hasText: bobReply })).toBeVisible();
  await expect(page.locator('.message-row').filter({ hasText: bobReply })).toHaveClass(
    /message-row--own/,
  );
  await signOut(page);

  // Carol has mutuals but no messages yet: the empty inbox links to the circle.
  await signIn(page, 'carol');
  await page.goto('/messages');
  await expect(page.locator('[data-messages-stage="empty"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'no messages yet' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'go to your circle' })).toHaveAttribute(
    'href',
    '/profile',
  );
  // D40: the empty inbox still carries the main-menu dock.
  await expect(page.getByRole('navigation', { name: 'Main menu' })).toBeVisible();
  await signOut(page);

  // Alice sees the reply, her inbox preview updates, and deleting her own
  // message removes it from the merged thread without touching Bob's reply.
  await signIn(page, 'alice');
  await page.goto('/messages');
  await expect(page.locator('[data-messages-stage="ready"]')).toBeVisible();
  const aliceBobThreadRow = page.locator(`a.thread-row[href="/messages/${bobDid}"]`);
  await expect(aliceBobThreadRow).toBeVisible();
  await expect(aliceBobThreadRow).toContainText('Bob');
  await expect(aliceBobThreadRow).toContainText(bobReply);
  await expect(page.locator('a.thread-row')).toHaveCount(1);
  // D40: the inbox carries the shared main-menu dock with messages active.
  const inboxDock = page.getByRole('navigation', { name: 'Main menu' });
  await expect(inboxDock).toBeVisible();
  await expect(inboxDock.getByRole('link', { name: 'messages' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(inboxDock.getByRole('link', { name: 'messages' })).toHaveAttribute(
    'href',
    '/messages',
  );
  await expect(inboxDock.getByRole('link', { name: 'stories' })).toHaveAttribute(
    'href',
    '/stories',
  );
  await expect(inboxDock.getByRole('link', { name: 'stories' })).not.toHaveAttribute(
    'aria-current',
    /.*/,
  );
  await expect(inboxDock.getByRole('button', { name: 'Share a story' })).toHaveAttribute(
    'popovertarget',
    'story-chooser',
  );
  await aliceBobThreadRow.click();
  await expect(page.locator('[data-thread-stage="thread"]')).toBeVisible();
  // D40: a /messages/<peer> thread renders no dock (it keeps its composer).
  await expect(page.getByRole('navigation', { name: 'Main menu' })).toHaveCount(0);
  await expect(page.locator('.story-composer')).toHaveCount(0);
  await expect(page.locator('.message-row').filter({ hasText: bobReply })).toBeVisible();
  const ownRow = page.locator('.message-row').filter({ hasText: aliceText });
  await ownRow.getByRole('button', { name: /^Delete message:/ }).click();
  await expect(page.locator('.message-row').filter({ hasText: aliceText })).toHaveCount(0);
  await expect(page).toHaveURL(`${ORIGIN}/messages/${bobDid}`);
  await expect(page.locator('.message-row').filter({ hasText: bobReply })).toBeVisible();
  await signOut(page);

  // The deleted record is gone on Bob's side too (his reply remains).
  await signIn(page, 'bob');
  await page.goto(`/messages/${aliceDid}`);
  await expect(page.locator('[data-thread-stage="thread"]')).toBeVisible();
  await expect(page.locator('.message-row').filter({ hasText: aliceText })).toHaveCount(0);
  await expect(page.locator('.message-row').filter({ hasText: bobReply })).toBeVisible();
  await signOut(page);

  // Alice unfriends Bob: the thread disappears immediately from her inbox and
  // direct URL, and Bob's next visit hides Alice under the mutual check.
  await signIn(page, 'alice');
  await page.goto('/profile');
  const daveFreeBobRow = page
    .locator('.person-row--mutual')
    .filter({ has: page.locator(`.person__handle[title="${bobDid}"]`) });
  await expect(daveFreeBobRow).toBeVisible();
  await daveFreeBobRow.getByRole('button', { name: 'remove' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(
    page.locator('.person-row--mutual').filter({ has: page.locator(`.person__handle[title="${bobDid}"]`) }),
  ).toHaveCount(0);
  await page.goto('/messages');
  await expect(page.locator('[data-messages-stage="empty"]')).toBeVisible();
  await expect(page.locator(`a.thread-row[href="/messages/${bobDid}"]`)).toHaveCount(0);
  await page.goto(`/messages/${bobDid}`);
  await expect(page.locator('[data-thread-stage="error"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'conversation unavailable' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('that person is no longer in your circle.');
  await expect(page.locator('.message-row')).toHaveCount(0);
  await expect(page.locator('#message-text')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(SEED_TEXTS[0]);
  await expect(page.locator('main')).not.toContainText(bobReply);
  await signOut(page);

  await signIn(page, 'bob');
  await page.goto('/profile');
  await expect(
    page.locator('.person-row--mutual').filter({ has: page.locator(`.person__handle[title="${aliceDid}"]`) }),
  ).toHaveCount(0);
  await expect(
    page.locator('.person-row--mutual').filter({ has: page.locator(`.person__handle[title="${members.carol.did}"]`) }),
  ).toBeVisible();
  await page.goto('/messages');
  await expect(page.locator('[data-messages-stage="empty"]')).toBeVisible();
  await expect(page.locator(`a.thread-row[href="/messages/${aliceDid}"]`)).toHaveCount(0);
  await page.goto(`/messages/${aliceDid}`);
  await expect(page.locator('[data-thread-stage="error"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'conversation unavailable' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('that person is no longer in your circle.');
  await expect(page.locator('.message-row')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(bobReply);
  await signOut(page);
});

test('D39 /dev/messages previews render deterministic inbox and thread frames', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/messages?screen=mobile-inbox', { waitUntil: 'networkidle' });
  const inboxFrame = page.locator('.frame');
  await expect(inboxFrame).toBeVisible();
  await expect(inboxFrame).toHaveAttribute('data-frame', 'mobile');
  let box = await inboxFrame.boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.width)).toBe(390);
    expect(Math.round(box.height)).toBe(844);
  }
  await expect(page.getByRole('heading', { name: 'direct messages', level: 1 })).toBeVisible();
  await expect(page.locator('.inbox-count')).toHaveText('2 conversations');
  await expect(page.locator('a.thread-row .thread-name')).toHaveText(['Bob', 'Carol']);
  await expect(page.locator('.messages-topbar .profile-button')).toBeVisible();
  await expect(page.locator('.frame img')).toHaveCount(0);
  expect(await page.locator('body').innerText()).not.toMatch(/private|encrypted/i);

  await page.goto('/dev/messages?screen=desktop-thread', { waitUntil: 'networkidle' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload({ waitUntil: 'networkidle' });
  const threadFrame = page.locator('.frame');
  await expect(threadFrame).toBeVisible();
  await expect(threadFrame).toHaveAttribute('data-frame', 'desktop');
  box = await threadFrame.boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.width)).toBe(1440);
    expect(Math.round(box.height)).toBe(900);
  }
  await expect(page.getByRole('heading', { name: 'Bob', level: 1 })).toBeVisible();
  await expect(page.locator('.message-row')).toHaveCount(5);
  await expect(page.locator('.message-row--own')).toHaveCount(3);
  await expect(page.locator('.message-delete__button')).toHaveCount(3);
  await expect(page.locator('.message-text').first()).toHaveText(
    'Are you going to the Saturday market?',
  );
  await expect(page.locator('.messages-topbar .profile-button')).toBeVisible();
  await expect(page.locator('.frame img')).toHaveCount(0);
  expect(await page.locator('body').innerText()).not.toMatch(/private|encrypted/i);
});
