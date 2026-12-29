import { rm } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';
import { buildRelease, FOLDER, OLD_FOLDER, PublishedSite } from './publishedSite.ts';

/** Where the site lives once published. Pages elsewhere can only point at it with this. */
const PUBLIC_ADDRESS = 'https://keeganbrown.github.io/paintfall/';

type Picture = Readonly<{ src: string; sizes: string }>;
type Icon = Picture & Readonly<{ purpose: string }>;

let first: string;
let second: string;
let site: PublishedSite;

test.beforeAll(async () => {
  first = await buildRelease('first');
  second = await buildRelease('second');
});
test.afterAll(async () => {
  for (const release of [first, second]) await rm(release, { recursive: true, force: true });
});
test.beforeEach(async () => {
  site = await PublishedSite.open(first);
});
test.afterEach(async () => {
  await site.close();
});

const releaseOf = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => document.querySelector('script[src]')?.getAttribute('src')?.split('/')[2]);

/** Loads the page and waits until the browser has kept the game. */
async function visit(page: Page): Promise<void> {
  await page.goto(site.url);
  await page.evaluate(() => navigator.serviceWorker.ready);
}

const isReadyToPlay = (page: Page): Promise<void> =>
  expect(page.getByRole('button', { name: 'Play here' })).toBeVisible();

test('everything the page and manifest point to is there, in its folder', async ({ page }) => {
  await page.goto(site.url);
  const links = await page.evaluate(() => {
    const values = (selector: string, attribute: string): string[] =>
      [...document.querySelectorAll(selector)].map((each) => each.getAttribute(attribute) ?? '');
    const local = [...values('link[href]', 'href'), ...values('script[src]', 'src')];
    return [
      ...local.map((link) => new URL(link, document.baseURI).href),
      ...values('meta[property="og:image"]', 'content'),
    ];
  });
  const manifestAt = new URL('manifest.webmanifest', site.url).href;
  const manifest = await (await page.request.get(manifestAt)).json();
  const pictures: readonly Picture[] = [...manifest.icons, ...manifest.screenshots];
  const all = [
    ...links,
    ...pictures.map(({ src }) => new URL(src, manifestAt).href),
    new URL('privacy.html', site.url).href,
  ];
  expect(links).toContain(manifestAt);
  for (const link of all.filter((each) => !each.startsWith('data:'))) {
    const local = link.replace(PUBLIC_ADDRESS, site.url);
    expect(local).toContain(site.url);
    expect((await page.request.get(local)).status(), local).toBe(200);
  }
});

test('the manifest is one that browsers and stores accept', async ({ page }) => {
  await page.goto(site.url);
  const manifestAt = new URL('manifest.webmanifest', site.url).href;
  const manifest = await (await page.request.get(manifestAt)).json();
  expect(new URL(manifest.start_url, manifestAt).pathname).toBe(FOLDER);
  expect(new URL(manifest.scope, manifestAt).pathname).toBe(FOLDER);
  expect(manifest.id).toBe(FOLDER);

  const icons: readonly Icon[] = manifest.icons;
  for (const purpose of ['any', 'maskable']) {
    const sizes = icons.filter((icon) => icon.purpose === purpose).map((icon) => icon.sizes);
    expect(sizes.sort()).toEqual(['192x192', '512x512']);
  }
  for (const { src, sizes } of [...icons, ...(manifest.screenshots as Picture[])]) {
    const real = await page.evaluate(async (url) => {
      const { width, height } = await createImageBitmap(await (await fetch(url)).blob());
      return `${width}x${height}`;
    }, new URL(src, manifestAt).href);
    expect(real, src).toBe(sizes);
  }

  // Chromium's own opinion.
  const browser = await page.context().newCDPSession(page);
  const { errors } = await browser.send('Page.getAppManifest');
  expect(errors).toEqual([]);
  const { installabilityErrors } = await browser.send('Page.getInstallabilityErrors');
  // Private windows, such as those of tests, cannot install anything.
  expect(installabilityErrors.filter(({ errorId }) => errorId !== 'in-incognito')).toEqual([]);
});

test('starts without a connection, once it has been played with one', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await visit(page);
  await site.close();
  await page.goto(`${site.url}?seed=3`);
  await isReadyToPlay(page);
  await page.getByRole('button', { name: 'Play here' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  expect(problems).toEqual([]);
});

test('a new release reaches returning players at once, even in an open tab', async ({ page }) => {
  await visit(page);
  expect(await releaseOf(page)).toMatch(/^first-/);

  site.publish(second);
  await page.goto(`${site.url}?seed=3`);
  expect(await releaseOf(page)).toMatch(/^second-/);
  await isReadyToPlay(page);
});

test('what is kept for offline is one whole release or the other', async ({ page, context }) => {
  await visit(page);
  site.publish(second);
  await page.goto(`${site.url}?seed=3`);
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.update();
    const next = registration.installing;
    if (!next) return;
    await new Promise((resolve) => next.addEventListener('statechange', resolve));
  });

  await site.close();
  await page.goto(`${site.url}?seed=4`);
  await isReadyToPlay(page);

  // Once every tab of the old one has closed, only the new one is left. The browser takes a moment to
  // change over, and a tab opened before that keeps the old one, however often it is loaded again.
  await page.close();
  let later = await context.newPage();
  await expect(async () => {
    await later.close();
    later = await context.newPage();
    await later.goto(`${site.url}?seed=5`);
    expect(await releaseOf(later)).toMatch(/^second-/);
  }).toPass();
  await isReadyToPlay(later);
  expect(await later.evaluate(() => caches.keys())).toHaveLength(1);
});

test('someone who played under the old name keeps their settings, and nothing else', async ({
  page,
}) => {
  await site.close();
  site = await PublishedSite.open(first, OLD_FOLDER);
  const oldAddress = site.url;
  await visit(page);
  // This release has the new name, so it has to be told to leave what the old ones left.
  await page.evaluate(async () => {
    const kept = await caches.open('whiteout-0123456789ab');
    await kept.put(location.href, new Response('The old game'));
    localStorage.setItem('whiteout.comfort', 'strong');
  });

  site.moveTo(FOLDER);
  // Browsers may show again, for ten minutes, exactly what they were shown before.
  expect((await page.goto(`${oldAddress}?seed=2`))?.status()).toBe(404);
  await visit(page);
  await expect(page.locator('[name="comfort"][value="strong"]')).toBeChecked();
  const kept = () => page.evaluate(() => caches.keys());
  await expect.poll(async () => (await kept()).filter((name) => /whiteout/.test(name))).toEqual([]);
  const scopes = () =>
    page.evaluate(async () => {
      const workers = await navigator.serviceWorker.getRegistrations();
      return workers.map(({ scope }) => new URL(scope).pathname);
    });
  await expect.poll(scopes).toEqual([FOLDER]);

  // What was cleared away was only the old: the game still starts without a connection.
  await site.close();
  await page.goto(`${site.url}?seed=3`);
  await isReadyToPlay(page);
});

test('agents always get the site itself', async ({ page }) => {
  await page.goto(`${site.url}?agent=flat`);
  await page.waitForFunction(() => window.pilot !== undefined);
  expect(await page.evaluate(() => navigator.serviceWorker.getRegistrations())).toHaveLength(0);
});
