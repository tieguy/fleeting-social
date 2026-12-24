// @ts-check
import { expect, test } from '@playwright/test';

import { ACCOUNT, BSKY_ACCOUNT, seedAccounts } from './foryou-fixtures.js';

// The conversation list loads from every merged source. When one source
// fails, its notice says why: a network problem, a refused login, a rate
// limit are different problems for the person reading.

const NOTIFICATIONS = '/api/v1/notifications';
const LIST_NOTIFICATIONS = '/xrpc/app.bsky.notification.listNotifications';

const MASTODON_OK = (route) => {
  const { pathname } = new URL(route.request().url());
  return pathname === NOTIFICATIONS
    ? route.fulfill({ json: [] })
    : route.abort();
};

const BLUESKY_OK = (route) => {
  const { pathname } = new URL(route.request().url());
  return pathname === LIST_NOTIFICATIONS
    ? route.fulfill({ json: { notifications: [], cursor: '' } })
    : route.abort();
};

// The dev service proxy is not running. Answering here keeps the token
// reports and the account sync from waiting on it.
const SERVICE_DOWN = (route) =>
  route.fulfill({ status: 503, json: { error: 'server error' } });

test.beforeEach(async ({ page }) => {
  await page.route('**/fleeting-api/**', SERVICE_DOWN);
});

test('a Mastodon login that the instance refused', async ({ page }) => {
  await seedAccounts(page, [ACCOUNT, BSKY_ACCOUNT], {
    conversationMode: true,
  });
  // Later routes win over earlier ones
  await page.route('https://instance-a.test/**', MASTODON_OK);
  await page.route('https://bsky.social/**', BLUESKY_OK);
  await page.route(`https://instance-a.test${NOTIFICATIONS}*`, (route) =>
    route.fulfill({
      status: 401,
      json: { error: 'The access token was revoked' },
    }),
  );

  await page.goto('/#/conversations');

  const notice = page.locator('.conversations-notice');
  await expect(notice).toContainText('instance-a.test');
  await expect(notice).toContainText('login refused');
  await expect(notice).toContainText('The access token was revoked');
});

for (const [name, answer, cause] of [
  ['cannot be reached', (route) => route.abort('failed'), 'network problem'],
  [
    'is rate limiting',
    (route) =>
      route.fulfill({
        status: 429,
        json: { error: 'RateLimitExceeded', message: 'Rate limit exceeded' },
      }),
    'rate limited',
  ],
]) {
  test(`a Bluesky account whose server ${name}`, async ({ page }) => {
    await seedAccounts(page, [ACCOUNT, BSKY_ACCOUNT], {
      conversationMode: true,
    });
    await page.route('https://instance-a.test/**', MASTODON_OK);
    await page.route('https://bsky.social/**', BLUESKY_OK);
    await page.route(`https://bsky.social${LIST_NOTIFICATIONS}*`, answer);

    await page.goto('/#/conversations');

    const notice = page.locator('.conversations-notice');
    await expect(notice).toContainText('bsky.social');
    await expect(notice).toContainText(cause);
  });
}

test('the current Bluesky account, when the service found its session dead', async ({
  page,
}) => {
  // `authExpired` is what the Fleeting service sets when the PDS refuses
  // the session; the facade then throws before any request
  await seedAccounts(page, [{ ...BSKY_ACCOUNT, authExpired: true }, ACCOUNT], {
    conversationMode: true,
  });
  await page.route('https://instance-a.test/**', MASTODON_OK);

  await page.goto('/#/conversations');

  const notice = page.locator('.conversations-notice');
  await expect(notice).toContainText('bsky.social');
  await expect(notice).toContainText('login refused');
});
