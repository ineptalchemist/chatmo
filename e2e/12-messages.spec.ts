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
  // D43: the inbox centre is compose message; with no mutuals its recipient
  // popover shows the same empty-circle copy + invite link.
  const daveDock = page.getByRole('navigation', { name: 'Main menu' });
  const daveComposeButton = daveDock.getByRole('button', { name: 'New message' });
  await expect(daveComposeButton).toHaveAttribute('popovertarget', 'compose-chooser');
  await daveComposeButton.click();
  const daveCompose = page.locator('#compose-chooser');
  await expect(daveCompose).toBeVisible();
  await expect(daveCompose.getByText('your circle is empty')).toBeVisible();
  await expect(daveCompose.getByText('invite a friend to start messaging.')).toBeVisible();
  await expect(daveCompose.getByRole('link', { name: 'invite friends' })).toHaveAttribute(
    'href',
    '/profile',
  );
  await page.keyboard.press('Escape');
  await expect(daveCompose).toBeHidden();
  await expect(daveComposeButton).toBeFocused();
  // Non-mutual/invalid peers ignore the compose handoff: error card, no
  // message text, no composer autofocus, URL marker untouched.
  await page.goto(`/messages/${aliceDid}?compose=1`);
  await expect(page).toHaveURL(`${ORIGIN}/messages/${aliceDid}?compose=1`);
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

  // Carol has mutuals but no messages yet: the empty inbox links to the circle
  // and its `new message` CTA opens the compose recipient popover.
  await signIn(page, 'carol');
  await page.goto('/messages');
  await expect(page.locator('[data-messages-stage="empty"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'no messages yet' })).toBeVisible();
  await expect(
    page.getByText('start a chat with someone in your circle.'),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'go to your circle' })).toHaveAttribute(
    'href',
    '/profile',
  );
  const carolNewMessage = page.getByRole('button', { name: 'new message', exact: true });
  await expect(carolNewMessage).toHaveAttribute('popovertarget', 'compose-chooser');
  // D40/D43: the empty inbox still carries the main-menu dock.
  const carolDock = page.getByRole('navigation', { name: 'Main menu' });
  await expect(carolDock).toBeVisible();
  await expect(carolDock.getByRole('button', { name: 'New message' })).toHaveAttribute(
    'popovertarget',
    'compose-chooser',
  );
  await carolNewMessage.click();
  const carolCompose = page.locator('#compose-chooser');
  await expect(carolCompose).toBeVisible();
  const carolRecipients = carolCompose.locator('a.recipient-row');
  await expect(carolRecipients).toHaveCount(2);
  await expect(carolRecipients).toHaveText([/Alice/, /Bob/]);
  await expect(
    carolCompose.locator(`a.recipient-row[href="/messages/${bobDid}?compose=1"]`),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(carolCompose).toBeHidden();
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
  // D43: the inbox centre is New message and opens the recipient popover;
  // choosing Bob lands in the thread with the composer focused and the
  // compose marker stripped from the URL.
  const inboxComposeButton = inboxDock.getByRole('button', { name: 'New message' });
  await expect(inboxComposeButton).toHaveAttribute('popovertarget', 'compose-chooser');
  await expect(
    inboxDock.getByRole('button', { name: 'Share a story' }),
  ).toHaveCount(0);
  await inboxComposeButton.click();
  const inboxCompose = page.locator('#compose-chooser');
  await expect(inboxCompose).toBeVisible();
  await inboxCompose
    .locator(`a.recipient-row[href="/messages/${bobDid}?compose=1"]`)
    .click();
  await expect(page).toHaveURL(`${ORIGIN}/messages/${bobDid}`);
  await expect(page.locator('[data-thread-stage="thread"]')).toBeVisible();
  await expect(page.locator('#message-text')).toBeFocused();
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
  await page.goto(`/messages/${bobDid}?compose=1`);
  await expect(page).toHaveURL(`${ORIGIN}/messages/${bobDid}?compose=1`);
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
  await page.goto(`/messages/${aliceDid}?compose=1`);
  await expect(page).toHaveURL(`${ORIGIN}/messages/${aliceDid}?compose=1`);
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

  // D43 previews: the compose recipient popover (threads first then remaining
  // mutuals), the empty inbox card CTA and the no-mutuals popover.
  await page.goto('/dev/messages?screen=mobile-compose', { waitUntil: 'networkidle' });
  const composeFrame = page.locator('.frame');
  await expect(composeFrame).toHaveAttribute('data-frame', 'mobile');
  const composePopover = page.locator('#mobile-compose-compose-chooser');
  await expect(composePopover).toBeVisible();
  await expect(composePopover.locator('a.recipient-row .recipient-name')).toHaveText([
    'Bob',
    'Carol',
    'Ari',
  ]);
  await expect(composePopover.locator('a.recipient-row').first()).toHaveAttribute(
    'href',
    '/messages/did:plc:bobbobbobbobbobbobbobbobb?compose=1',
  );
  await expect(page.getByRole('button', { name: 'New message' })).toHaveCount(1);

  await page.goto('/dev/messages?screen=mobile-inbox-empty', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'no messages yet' })).toBeVisible();
  await expect(page.getByText('start a chat with someone in your circle.')).toBeVisible();
  const emptyCta = page.getByRole('button', { name: 'new message', exact: true });
  await expect(emptyCta).toHaveAttribute('popovertarget', 'mobile-inbox-empty-compose-chooser');
  await expect(page.getByRole('link', { name: 'go to your circle' })).toHaveAttribute(
    'href',
    '/profile',
  );

  await page.goto('/dev/messages?screen=mobile-compose-no-mutuals', {
    waitUntil: 'networkidle',
  });
  const noMutualsPopover = page.locator('#mobile-compose-no-mutuals-compose-chooser');
  await expect(noMutualsPopover).toBeVisible();
  await expect(noMutualsPopover.getByText('your circle is empty')).toBeVisible();
  await expect(noMutualsPopover.getByRole('link', { name: 'invite friends' })).toHaveAttribute(
    'href',
    '/profile',
  );

  await page.goto('/dev/messages?screen=desktop-compose', { waitUntil: 'networkidle' });
  await expect(page.locator('.frame')).toHaveAttribute('data-frame', 'desktop');
  const desktopPopover = page.locator('#desktop-compose-compose-chooser');
  await expect(desktopPopover).toBeVisible();
  await expect(desktopPopover.locator('a.recipient-row .recipient-name')).toHaveText([
    'Bob',
    'Carol',
    'Ari',
  ]);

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
