// Direct messages (D39): inbox and thread reading, send/reply, delete own
// message, non-mutual denied, and unfriend hiding the thread on both sides.
// Runs after the friend handshake; tears down the seeded Alice-Bob edge last.
import { test, expect } from '@playwright/test';
import {
  ORIGIN,
  fixtureMembers,
  openProfileFriends,
  profileFriendRow,
  signIn,
  signOut,
} from './helpers';

const SEED_TEXTS = [
  'Are you going to the Saturday market?',
  'Yes - bringing a pot of soup as usual.',
  'Save me a loaf from the corner stall?',
  'Already on the list. I will drop it by around ten.',
  'Perfect, thank you!',
];

test.describe('D44 progressive direct-message mutations', () => {
  test('optimistic send is immediate, scrolls to bottom and reconciles to the canonical row', async ({
    page,
  }) => {
    const bobDid = fixtureMembers().bob.did;
    await signIn(page, 'alice');
    await page.goto(`/messages/${bobDid}`);
    await expect(page.locator('[data-thread-stage="thread"]')).toBeVisible();
    await page.evaluate(() => {
      document.querySelector<HTMLElement>('.thread-scroll')!.scrollTop = 0;
    });

    const form = page.locator('[data-message-composer]');
    const submissionInput = form.locator('input[name="submissionId"]');
    const submissionId = await submissionInput.inputValue();
    const text = `d44 pending dm ${Date.now()}`;
    const endpoint = `${ORIGIN}/messages/${bobDid}`;
    let requestCount = 0;
    let release!: () => void;
    const responseGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(endpoint, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      requestCount += 1;
      await responseGate;
      return route.continue();
    });

    const responsePromise = page.waitForResponse(
      (response) => response.url() === endpoint && response.request().method() === 'POST',
    );
    await form.locator('#message-text').fill(text);
    await form.getByRole('button', { name: 'Send message' }).click();
    const pending = page.locator(`[data-pending-submission-id="${submissionId}"]`);
    await expect(pending).toBeVisible();
    await expect(pending).toHaveAttribute('aria-busy', 'true');
    await expect(pending.locator('.message-text')).toHaveText(text);
    expect(requestCount).toBe(1);
    expect(
      await page.locator('.thread-scroll').evaluate((element) => ({
        scrollTop: element.scrollTop,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
      })),
    ).toEqual(expect.objectContaining({ scrollTop: expect.any(Number) }));
    await expect
      .poll(() =>
        page.locator('.thread-scroll').evaluate((element) =>
          element.scrollHeight - element.clientHeight - element.scrollTop,
        ),
      )
      .toBeLessThanOrEqual(1);

    release();
    const response = await responsePromise;
    expect(response.status()).toBe(201);
    const payload = (await response.json()) as {
      replayed: boolean;
      item: { rkey: string; text: string };
      nextSubmissionId: string;
    };
    expect(payload.replayed).toBe(false);
    expect(payload.item.text).toBe(text);
    const canonical = page.locator(`[data-message-rkey="${payload.item.rkey}"]`);
    await expect(canonical).toBeVisible();
    await expect(canonical).not.toHaveClass(/message-row--pending/);
    await expect(canonical).not.toHaveAttribute('data-pending-submission-id');
    await expect(page.locator('[data-message-rkey]').filter({ hasText: text })).toHaveCount(1);
    await expect(form.locator('#message-text')).toHaveValue('');
    await expect(submissionInput).toHaveValue(payload.nextSubmissionId);
    expect(payload.nextSubmissionId).not.toBe(submissionId);
    await page.unroute(endpoint);

    // Keep the seeded thread shape stable for the destructive flow below.
    await canonical.getByRole('button', { name: /^Delete message:/ }).click();
    await expect(canonical).toHaveCount(0);
  });

  test('rapid double-submit sends exactly one POST', async ({ page }) => {
    const bobDid = fixtureMembers().bob.did;
    await signIn(page, 'alice');
    await page.goto(`/messages/${bobDid}`);
    const form = page.locator('[data-message-composer]');
    const endpoint = `${ORIGIN}/messages/${bobDid}`;
    const text = `d44 double submit ${Date.now()}`;
    let requestCount = 0;
    let release!: () => void;
    const responseGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(endpoint, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      requestCount += 1;
      await responseGate;
      return route.continue();
    });
    await form.locator('#message-text').fill(text);
    const responsePromise = page.waitForResponse(
      (response) => response.url() === endpoint && response.request().method() === 'POST',
    );
    await form.evaluate((element) => {
      const target = element as HTMLFormElement;
      target.requestSubmit();
      target.requestSubmit();
    });
    await expect(page.locator('.message-row').filter({ hasText: text })).toHaveCount(1);
    expect(requestCount).toBe(1);
    release();
    const response = await responsePromise;
    expect(response.status()).toBe(201);
    await expect(page.locator('.message-row').filter({ hasText: text })).not.toHaveClass(
      /message-row--pending/,
    );
    await page.unroute(endpoint);
    await page
      .locator('.message-row')
      .filter({ hasText: text })
      .getByRole('button', { name: /^Delete message:/ })
      .click();
    await expect(page.locator('.message-row').filter({ hasText: text })).toHaveCount(0);
  });

  test('400 and 500 send errors roll back while preserving the draft and submission id', async ({
    page,
  }) => {
    const bobDid = fixtureMembers().bob.did;
    await signIn(page, 'alice');
    await page.goto(`/messages/${bobDid}`);
    const form = page.locator('[data-message-composer]');
    const input = form.locator('#message-text');
    const submissionInput = form.locator('input[name="submissionId"]');
    const submissionId = await submissionInput.inputValue();
    const endpoint = `${ORIGIN}/messages/${bobDid}`;

    for (const failure of [
      { status: 400, message: 'invalid request' },
      { status: 500, message: 'request failed' },
    ]) {
      const draft = `d44 failed send ${failure.status} ${Date.now()}`;
      await page.route(endpoint, (route) =>
        route.fulfill({
          status: failure.status,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'MutationError', message: failure.message }),
        }),
      );
      await input.fill(draft);
      const beforeRows = await page.locator('.message-row').count();
      await form.getByRole('button', { name: 'Send message' }).click();
      await expect(input).toHaveValue(draft);
      await expect(submissionInput).toHaveValue(submissionId);
      await expect(page.locator('.message-row')).toHaveCount(beforeRows);
      await expect(page.locator('.message-row').filter({ hasText: draft })).toHaveCount(0);
      await expect(page.getByRole('alert')).toHaveText(failure.message);
      await page.unroute(endpoint);
    }
  });

  test('network loss after a committed send replays the original canonical message', async ({
    page,
  }) => {
    const bobDid = fixtureMembers().bob.did;
    await signIn(page, 'alice');
    await page.goto(`/messages/${bobDid}`);
    const form = page.locator('[data-message-composer]');
    const input = form.locator('#message-text');
    const submissionInput = form.locator('input[name="submissionId"]');
    const endpoint = `${ORIGIN}/messages/${bobDid}`;
    const submissionId = await submissionInput.inputValue();
    const text = `d44 committed then offline ${Date.now()}`;
    let committed = false;
    await page.route(endpoint, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      await route.fetch();
      committed = true;
      return route.abort('timedout');
    });
    await input.fill(text);
    await form.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('alert')).toContainText(/Couldn't send your message|Failed to fetch/);
    expect(committed).toBe(true);
    await expect(input).toHaveValue(text);
    await expect(submissionInput).toHaveValue(submissionId);
    await expect(page.locator('.message-row').filter({ hasText: text })).toHaveCount(0);
    await page.unroute(endpoint);

    const replayResponsePromise = page.waitForResponse(
      (response) => response.url() === endpoint && response.request().method() === 'POST',
    );
    await form.getByRole('button', { name: 'Send message' }).click();
    const replayResponse = await replayResponsePromise;
    expect(replayResponse.status()).toBe(200);
    const replay = (await replayResponse.json()) as {
      replayed: boolean;
      item: { rkey: string; text: string };
    };
    expect(replay.replayed).toBe(true);
    expect(replay.item.text).toBe(text);
    await expect(page.locator('.message-row').filter({ hasText: text })).toHaveCount(1);
    await expect(submissionInput).not.toHaveValue(submissionId);
    await page
      .locator('.message-row')
      .filter({ hasText: text })
      .getByRole('button', { name: /^Delete message:/ })
      .click();
    await expect(page.locator('.message-row').filter({ hasText: text })).toHaveCount(0);
  });

  test('optimistic delete restores its exact position on failure and remains idempotent', async ({
    page,
  }) => {
    const bobDid = fixtureMembers().bob.did;
    await signIn(page, 'alice');
    await page.goto(`/messages/${bobDid}`);
    const form = page.locator('[data-message-composer]');
    const endpoint = `${ORIGIN}/messages/${bobDid}`;
    const text = `d44 delete retry ${Date.now()}`;
    await form.locator('#message-text').fill(text);
    await form.getByRole('button', { name: 'Send message' }).click();
    const target = page.locator('.message-row').filter({ hasText: text });
    await expect(target).toBeVisible();
    const rkey = await target.getAttribute('data-message-rkey');
    expect(rkey).toBeTruthy();
    const before = await page.locator('.message-row .message-text').allTextContents();
    let deleteCount = 0;
    let release!: () => void;
    const responseGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(endpoint, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      deleteCount += 1;
      await responseGate;
      return route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'InternalError', message: 'request failed' }),
      });
    });
    const deleteForm = target.locator('form.message-delete');
    await deleteForm.evaluate((element) => {
      const node = element as HTMLFormElement;
      node.requestSubmit();
      node.requestSubmit();
    });
    await expect(target).toHaveCount(0);
    await expect.poll(() => deleteCount).toBe(1);
    release();
    await expect(page.getByRole('alert')).toHaveText('request failed');
    await expect(page.locator('.message-row .message-text')).toHaveText(before);
    await expect(target).toHaveAttribute('data-message-rkey', rkey ?? '');
    await page.unroute(endpoint);

    const deleted = page.waitForResponse(
      (response) => response.url() === endpoint && response.request().method() === 'POST',
    );
    await target.getByRole('button', { name: /^Delete message:/ }).click();
    const deleteResponse = await deleted;
    expect(deleteResponse.status()).toBe(200);
    await expect(target).toHaveCount(0);
    const repeated = await page.request.post(endpoint, {
      form: { intent: 'delete', rkey: rkey ?? '' },
      headers: { accept: 'application/json', 'x-chatmo-mutation': '1' },
    });
    expect(repeated.status()).toBe(200);
    expect(await repeated.json()).toMatchObject({ kind: 'message-delete', deleted: true });
    await page.reload();
    await expect(page.locator('.message-row').filter({ hasText: text })).toHaveCount(0);
  });

  test('no-JS send and delete stay native 302 form posts', async ({ page, browser }) => {
    const bobDid = fixtureMembers().bob.did;
    await signIn(page, 'alice');
    const storageState = await page.context().storageState();
    const context = await browser.newContext({
      storageState,
      javaScriptEnabled: false,
      ignoreHTTPSErrors: true,
      baseURL: ORIGIN,
      viewport: { width: 390, height: 844 },
    });
    try {
      const noJs = await context.newPage();
      await noJs.goto(`/messages/${bobDid}`);
      const text = `d44 no-js message ${Date.now()}`;
      const sendResponse = noJs.waitForResponse(
        (response) =>
          response.url() === `${ORIGIN}/messages/${bobDid}` &&
          response.request().method() === 'POST',
      );
      await noJs.locator('#message-text').fill(text);
      await noJs.getByRole('button', { name: 'Send message' }).click();
      expect((await sendResponse).status()).toBe(302);
      await expect(noJs).toHaveURL(`${ORIGIN}/messages/${bobDid}`);
      const row = noJs.locator('.message-row').filter({ hasText: text });
      await expect(row).toBeVisible();
      const deleteResponse = noJs.waitForResponse(
        (response) =>
          response.url() === `${ORIGIN}/messages/${bobDid}` &&
          response.request().method() === 'POST',
      );
      await row.getByRole('button', { name: /^Delete message:/ }).click();
      expect((await deleteResponse).status()).toBe(302);
      await expect(noJs).toHaveURL(`${ORIGIN}/messages/${bobDid}`);
      await expect(noJs.locator('.message-row').filter({ hasText: text })).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});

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
  await openProfileFriends(page);
  const aliceBobRow = profileFriendRow(page, 'mutual', bobDid);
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
  await expect(page.locator('a[data-card-open]')).toHaveCount(1);
  const bobAliceRow = page.locator(`a[data-card-open][href="/messages/${aliceDid}"]`);
  await expect(bobAliceRow).toBeVisible();
  await expect(bobAliceRow.locator('xpath=ancestor::article[1]')).toContainText('Alice');
  await expect(bobAliceRow.locator('xpath=ancestor::article[1]')).toContainText(aliceText);
  await bobAliceRow.click();
  // D46: the card expands in place; the dock morphs into the composer.
  await expect(page).toHaveURL(`${ORIGIN}/messages`);
  await expect(page.locator('.messages-hub[data-state="expanded"]')).toBeVisible();
  await expect(page.locator('.friend-item[data-active="true"]')).toContainText('Alice');
  await expect(
    page.locator('.friend-item[data-active="true"] .chat-msg').filter({ hasText: aliceText }),
  ).toBeVisible();
  const bobReply = `bob reply e2e ${Date.now()}`;
  const morphInput = page.locator('#morph-message');
  await morphInput.fill(bobReply);
  await page.getByRole('button', { name: 'Send message' }).click();
  const bobReplyRow = page.locator('.chat-msg').filter({ hasText: bobReply });
  await expect(bobReplyRow).toBeVisible();
  await expect(bobReplyRow).toHaveClass(/chat-msg--own/);
  await expect(morphInput).toHaveValue('');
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
  const aliceBobThreadRow = page.locator(`a[data-card-open][href="/messages/${bobDid}"]`);
  await expect(aliceBobThreadRow).toBeVisible();
  const aliceBobCard = aliceBobThreadRow.locator('xpath=ancestor::article[1]');
  await expect(aliceBobCard).toContainText('Bob');
  await expect(aliceBobCard).toContainText(bobReply);
  await expect(page.locator('a[data-card-open]')).toHaveCount(1);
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
  // D43/D46: the inbox centre is New message and opens the searchable
  // recipient popover; choosing Bob for an existing thread expands that card
  // in place, focuses the morph composer and stays on /messages.
  const inboxComposeButton = inboxDock.getByRole('button', { name: 'New message' });
  await expect(inboxComposeButton).toHaveAttribute('popovertarget', 'compose-chooser');
  await expect(
    inboxDock.getByRole('button', { name: 'Share a story' }),
  ).toHaveCount(0);
  await inboxComposeButton.click();
  const inboxCompose = page.locator('#compose-chooser');
  await expect(inboxCompose).toBeVisible();
  await inboxCompose.locator('[data-recipient-search-input]').fill('bob');
  await inboxCompose
    .locator(`a.recipient-row[href="/messages/${bobDid}?compose=1"]`)
    .click();
  await expect(page).toHaveURL(`${ORIGIN}/messages`);
  await expect(page.locator('.messages-hub[data-state="expanded"]')).toBeVisible();
  await expect(page.locator('.friend-item[data-active="true"]')).toContainText('Bob');
  await expect(page.locator('#morph-message')).toBeFocused();
  await expect(page.locator('.story-composer')).toHaveCount(0);
  const activeChat = page.locator('.friend-item[data-active="true"]');
  await expect(activeChat.locator('.chat-msg').filter({ hasText: bobReply })).toBeVisible();
  const ownRow = activeChat.locator('.chat-msg').filter({ hasText: aliceText });
  await ownRow.getByRole('button', { name: /^Delete message:/ }).click();
  await expect(activeChat.locator('.chat-msg').filter({ hasText: aliceText })).toHaveCount(0);
  await expect(page).toHaveURL(`${ORIGIN}/messages`);
  await expect(activeChat.locator('.chat-msg').filter({ hasText: bobReply })).toBeVisible();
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
  await openProfileFriends(page);
  const daveFreeBobRow = profileFriendRow(page, 'mutual', bobDid);
  await expect(daveFreeBobRow).toBeVisible();
  await daveFreeBobRow.getByRole('button', { name: 'Remove Bob' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile?tab=friends`);
  await expect(profileFriendRow(page, 'mutual', bobDid)).toHaveCount(0);
  await page.goto('/messages');
  await expect(page.locator('[data-messages-stage="empty"]')).toBeVisible();
  await expect(page.locator(`a[data-card-open][href="/messages/${bobDid}"]`)).toHaveCount(0);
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
  await openProfileFriends(page);
  await expect(profileFriendRow(page, 'mutual', aliceDid)).toHaveCount(0);
  await expect(profileFriendRow(page, 'mutual', members.carol.did)).toBeVisible();
  await page.goto('/messages');
  await expect(page.locator('[data-messages-stage="empty"]')).toBeVisible();
  await expect(page.locator(`a[data-card-open][href="/messages/${aliceDid}"]`)).toHaveCount(0);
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
  await expect(page.getByRole('heading', { name: 'messages', level: 1 })).toBeVisible();
  await expect(page.locator('.messages-status')).toContainText('2 conversations');
  await expect(page.locator('.friend-rail .friend-identity strong')).toHaveText(['Bob', 'Carol']);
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
