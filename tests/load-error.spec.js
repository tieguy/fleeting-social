// @ts-check
import { expect, test } from '@playwright/test';

import {
  ACCOUNT,
  BSKY_ACCOUNT,
  seedAccounts,
  stubMastodon,
} from './foryou-fixtures.js';

// Every page says why a load failed, with the same sentence (LoadError):
// "Couldn’t load <what> — <why>", so that a network problem, a refused
// login, a rate limit and a server error never read the same.
//
// The stubs answer the Fleeting service's routes too, so token reports and
// the account sync do not wait on the dev proxy, which is not running. The
// full app shows the home deck on every route, and it fails too when
// nothing answers, so each test reads inside its own page's container.

// A dev build registers the service worker, which takes over the page's
// requests after a while; route stubs cannot see those
test.use({ serviceWorkers: 'block' });

const NOTIFICATIONS = '/api/v1/notifications';
const LIST_NOTIFICATIONS = '/xrpc/app.bsky.notification.listNotifications';
const CONVERSATIONS = '/api/v1/conversations';

const NETWORK = '— can’t reach the server, a network problem';
const LOGIN_REFUSED = '— login refused, the session has expired or was revoked';
const REVOKED = `${LOGIN_REFUSED}: The access token was revoked`;

const abort = (route) => route.abort();

// The page's own container
const inPage = (page, container) => page.locator(container);

async function serviceDown(page) {
  await page.route('**/fleeting-api/**', (route) =>
    route.fulfill({ status: 503, json: { error: 'server error' } }),
  );
}

// Nothing on either network answers
async function unreachable(page) {
  await page.route('https://instance-a.test/**', abort);
  await page.route('https://bsky.social/**', abort);
  await page.route('https://api.bsky.chat/**', abort);
}

// The Mastodon server answers each listed path with `[]` and aborts
// everything else. The Bluesky PDS and its chat proxy answer nothing.
// Later routes win over earlier ones.
async function mastodonUp(page, paths = []) {
  await stubMastodon(page);
  await page.route('https://bsky.social/**', abort);
  await page.route('https://api.bsky.chat/**', abort);
  for (const path of paths) {
    await page.route(`https://instance-a.test${path}*`, (route) =>
      route.fulfill({ json: [] }),
    );
  }
}

const mastodonOk = (route) => {
  const { pathname } = new URL(route.request().url());
  return pathname === NOTIFICATIONS
    ? route.fulfill({ json: [] })
    : route.abort();
};

const blueskyOk = (route) => {
  const { pathname } = new URL(route.request().url());
  return pathname === LIST_NOTIFICATIONS
    ? route.fulfill({ json: { notifications: [], cursor: '' } })
    : route.abort();
};

test.beforeEach(async ({ page }) => {
  await serviceDown(page);
});

test.describe('the conversation list', () => {
  const PAGE = '#conversations-page';

  // Both servers answer; `fail` makes one of them fail instead
  async function open(page, accounts, fail) {
    await seedAccounts(page, accounts, { conversationMode: true });
    await page.route('https://instance-a.test/**', mastodonOk);
    await page.route('https://bsky.social/**', blueskyOk);
    if (fail) await fail(page);
    await page.goto('/#/conversations');
  }

  test('a Mastodon login that the instance refused', async ({ page }) => {
    await open(page, [ACCOUNT, BSKY_ACCOUNT], (page) =>
      page.route(`https://instance-a.test${NOTIFICATIONS}*`, (route) =>
        route.fulfill({
          status: 401,
          json: { error: 'The access token was revoked' },
        }),
      ),
    );

    await expect(inPage(page, PAGE)).toContainText(
      `Couldn’t load instance-a.test ${REVOKED}`,
    );
  });

  for (const [name, answer, cause] of [
    ['cannot be reached', abort, NETWORK],
    [
      'is rate limiting',
      (route) =>
        route.fulfill({
          status: 429,
          json: { error: 'RateLimitExceeded', message: 'Rate limit exceeded' },
        }),
      '— rate limited, try again in a little while: Rate limit exceeded',
    ],
  ]) {
    test(`a Bluesky account whose server ${name}`, async ({ page }) => {
      await open(page, [ACCOUNT, BSKY_ACCOUNT], (page) =>
        page.route(`https://bsky.social${LIST_NOTIFICATIONS}*`, answer),
      );

      const text = inPage(page, PAGE);
      await expect(text).toContainText(`Couldn’t load bsky.social ${cause}`);
      await expect(text).not.toContainText('instance-a.test');
    });
  }

  test('the current Bluesky account, when the service found its session dead', async ({
    page,
  }) => {
    // `authExpired` is what the Fleeting service sets when the PDS refuses
    // the session; the facade then throws before any request
    await open(page, [{ ...BSKY_ACCOUNT, authExpired: true }, ACCOUNT]);

    await expect(inPage(page, PAGE)).toContainText(
      `Couldn’t load bsky.social ${LOGIN_REFUSED}`,
    );
  });
});

test.describe('a page with one source', () => {
  // [path, the page's container, what the page could not load]
  const PAGES = [
    ['/b', '#bookmarks-page', 'bookmarks'],
    ['/f', '#favourites-page', 'likes'],
    ['/mentions', '#mentions-page', 'mentions'],
    ['/_following2', '#following2-page', 'posts'],
    ['/ft', '#filters-page', 'filters'],
    ['/fh', '#followed-hashtags-page', 'followed hashtags'],
    ['/t/test', '#hashtag-page', 'posts with this tag'],
    ['/p', '#public-page', 'posts'],
    ['/instance-a.test/trending', '#trending-page', 'posts'],
    ['/instance-a.test/c/123', '#collection-page', 'collection'],
    ['/instance-a.test/a/a1/c', '#account-collections-page', 'collections'],
  ];

  for (const [path, container, subject] of PAGES) {
    test(`${path} says it cannot reach the server`, async ({ page }) => {
      await seedAccounts(page, [ACCOUNT]);
      await unreachable(page);

      await page.goto(`/#${path}`);

      await expect(inPage(page, container)).toContainText(
        `Couldn’t load ${subject} ${NETWORK}`,
        { timeout: 15_000 },
      );
    });
  }

  test('a status page', async ({ page }) => {
    await seedAccounts(page, [ACCOUNT]);
    await unreachable(page);

    await page.goto('/#/instance-a.test/s/123');

    // The post is fetched again a few times before the page gives up
    await expect(page.locator('.status-deck')).toContainText(
      `Couldn’t load post ${NETWORK}`,
      { timeout: 30_000 },
    );
  });

  test('an account page names both its failures', async ({ page }) => {
    await seedAccounts(page, [ACCOUNT]);
    await unreachable(page);

    await page.goto('/#/instance-a.test/a/a1');

    const page_ = inPage(page, '#account-statuses-page');
    await expect(page_).toContainText(`Couldn’t load posts ${NETWORK}`, {
      timeout: 15_000,
    });
    await expect(page_).toContainText(`Couldn’t load account ${NETWORK}`);
  });

  test('a conversation thread in conversation mode', async ({ page }) => {
    await seedAccounts(page, [ACCOUNT], { conversationMode: true });
    await unreachable(page);

    await page.goto('/#/conversations/instance-a.test/123');

    await expect(inPage(page, '#conversation-thread-page')).toContainText(
      `Couldn’t load this conversation ${NETWORK}`,
      { timeout: 15_000 },
    );
  });

  test('Try again reloads', async ({ page }) => {
    const PAGE = '#bookmarks-page';
    await seedAccounts(page, [ACCOUNT]);
    await page.route('https://instance-a.test/**', abort);
    await page.route('https://instance-a.test/api/v1/bookmarks*', (route) =>
      route.fulfill({
        status: 401,
        json: { error: 'The access token was revoked' },
      }),
    );

    await page.goto('/#/b');

    await expect(inPage(page, PAGE)).toContainText(
      `Couldn’t load bookmarks ${REVOKED}`,
      { timeout: 15_000 },
    );

    // An empty list of bookmarks, as a recovered server would answer
    await page.route('https://instance-a.test/api/v1/bookmarks*', (route) =>
      route.fulfill({ json: [] }),
    );
    await inPage(page, PAGE).getByRole('button', { name: 'Try again' }).click();

    await expect(inPage(page, PAGE)).not.toContainText('Couldn’t load');
  });

  test('a post’s edit history, in its sheet', async ({ page }) => {
    await seedAccounts(page, [ACCOUNT]);
    await unreachable(page);
    // Later routes win: the post answers, its history does not
    await page.route('https://instance-a.test/api/v1/statuses/123', (route) =>
      route.fulfill({
        json: {
          id: '123',
          created_at: '2026-10-21T12:00:00.000Z',
          edited_at: '2026-10-22T12:00:00.000Z',
          account: {
            id: 'b1',
            username: 'bob',
            display_name: 'Bob',
            acct: 'bob@instance-a.test',
            url: 'https://instance-a.test/@bob',
            avatar: '',
            avatar_static: '',
          },
          content: '<p>Edited later</p>',
          visibility: 'public',
          media_attachments: [],
          mentions: [],
          tags: [],
          emojis: [],
        },
      }),
    );
    await page.route(
      'https://instance-a.test/api/v1/statuses/123/context',
      (route) => route.fulfill({ json: { ancestors: [], descendants: [] } }),
    );

    await page.goto('/#/instance-a.test/s/123');
    await page.locator('.status .more-button').first().click();
    await page.getByRole('menuitem', { name: /Show Edit History/ }).click();

    await expect(page.locator('#edit-history')).toContainText(
      `Couldn’t load edit history ${NETWORK}`,
      { timeout: 15_000 },
    );
  });
});

test.describe('Messages', () => {
  const PAGE = '#messages-page';

  test('names a source that could not load, with the reason', async ({
    page,
  }) => {
    await seedAccounts(page, [ACCOUNT, BSKY_ACCOUNT]);
    await mastodonUp(page, [CONVERSATIONS]);

    await page.goto('/#/messages');

    const page_ = inPage(page, PAGE);
    await expect(page_).toContainText(`Couldn’t load bsky.social ${NETWORK}`, {
      timeout: 15_000,
    });
    // It used to blame a missing Bluesky login whatever the failure
    await expect(page_).not.toContainText('grant direct-message access');
  });

  test('names the server when nothing could load', async ({ page }) => {
    await seedAccounts(page, [ACCOUNT]);
    await unreachable(page);

    await page.goto('/#/messages');

    await expect(inPage(page, PAGE)).toContainText(
      `Couldn’t load instance-a.test ${NETWORK}`,
      { timeout: 15_000 },
    );
  });
});
