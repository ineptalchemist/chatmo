// Drives the whole OAuth + space flow in a headless browser against the local PDS.
// Usage: node scripts/e2e-signin.mjs <did> <password>
import { chromium } from 'playwright';

const [did, password] = process.argv.slice(2);
const origin = process.env.YAPCHAT_ORIGIN ?? 'https://yapchat.localtest.me';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN, args: ['--ignore-certificate-errors'] });
const page = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
const log = (...a) => console.log('[e2e]', ...a);
const text = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 500);

await page.goto(origin + '/');
await page.waitForLoadState('networkidle');
if (await page.locator('input[name=handle]').count()) {
  await page.fill('input[name=handle]', did);
  await page.click('button[type=submit]');
  await page.waitForLoadState('networkidle');
}
const identifier = page.locator('input[name=identifier]');
await identifier.waitFor({ state: 'visible', timeout: 15000 });
if (await identifier.isEditable()) await identifier.fill(did);
await page.fill('input[name=password]', password);
await page.getByRole('button', { name: /^sign in$/i }).click();
await page.waitForLoadState('networkidle');
const trust = page.locator('input[type=checkbox]');
if (await trust.count()) await trust.first().check();
const authorize = page.getByRole('button', { name: /authorize/i });
await authorize.waitFor({ state: 'visible', timeout: 15000 });
for (let i = 0; i < 20 && (await authorize.isDisabled()); i++) await page.waitForTimeout(500);
await authorize.click();
await page.waitForURL(origin + '/**', { timeout: 30000 });
log('signed in:', (await text()).slice(0, 200));

await page.goto(origin + '/dev/create-space');
await page.waitForLoadState('networkidle');
log('create-space:', (await text()).slice(0, 300));

await page.goto(origin + '/post');
await page.fill('textarea[name=text]', 'first yap from the e2e');
await page.getByRole('button', { name: /^post$/i }).click();
await page.waitForLoadState('networkidle');
log('after post:', page.url(), '::', (await text()).slice(0, 300));

await page.goto(origin + '/feed');
await page.waitForLoadState('networkidle');
log('feed:', (await text()).slice(0, 500));

await page.goto(origin + '/stories');
await page.setInputFiles('input[name=image]', { name: 'story.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
await page.fill('input[name=text]', 'my first story');
await page.getByRole('button', { name: /post story/i }).click();
await page.waitForLoadState('networkidle');
log('stories:', (await text()).slice(0, 500));

await browser.close();
