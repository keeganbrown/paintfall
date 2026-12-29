import { expect, type Locator } from '@playwright/test';
import { connectHeadset, test } from './gamePage.ts';

test('a headset on an insecure page is told why it cannot enter VR', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) ' +
      'OculusBrowser/40.0 Chrome/138.0.0.0 VR Safari/537.36',
  });
  const page = await context.newPage();
  // Browsers trust localhost even over HTTP, so serve the game from a name they do not trust.
  const insecureOrigin = 'http://headset.test';
  await page.route(`${insecureOrigin}/**`, async (route) => {
    const { pathname, search } = new URL(route.request().url());
    const response = await context.request.get(`${baseURL}${pathname}${search}`);
    await route.fulfill({ response });
  });
  await page.goto(`${insecureOrigin}/?seed=3`);
  await expect(page.getByRole('alert')).toContainText('https://');
  await expect(page.getByRole('button', { name: 'Enter VR' })).toBeHidden();
  // The next levels may still be loading in the background.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await context.close();
});

test('the title page leads to the privacy page', async ({ page }) => {
  await page.goto('/?seed=3');
  await page.getByRole('link', { name: 'Privacy' }).click();
  await expect(page.getByRole('heading', { name: 'Privacy policy' })).toBeVisible();
});

for (const isAllowed of [true, false]) {
  const outcome = isAllowed ? 'opens straight into VR' : 'shows the title page if VR is refused';
  test(`an app from the store ${outcome}`, async ({ page }) => {
    await connectHeadset(
      page,
      (_headset, isAllowed) => {
        const xr = navigator.xr as XRSystem;
        const requestSession = xr.requestSession.bind(xr);
        let requests = 0;
        xr.requestSession = (...request) => {
          document.documentElement.dataset.requests = `${++requests}`;
          return isAllowed ? requestSession(...request) : Promise.reject(new Error('Not now'));
        };
        Object.assign(window, { getDigitalGoodsService: () => Promise.reject(new Error('stub')) });
      },
      isAllowed,
    );
    await page.goto('/?seed=3');
    await expect(page.locator('html')).toHaveAttribute('data-requests', '1');
    const state = isAllowed ? 'immersed' : 'title';
    await expect(page.locator('body')).toHaveAttribute('data-state', state);
    if (isAllowed) return;
    await expect(page.getByRole('button', { name: 'Enter VR' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play here' })).toBeHidden();
    await expect(page.getByRole('alert')).toBeHidden();
  });
}

test('where there is a headset, VR is the only way in, unless it will not start', async ({
  page,
}) => {
  await connectHeadset(page, () => {
    const xr = navigator.xr as XRSystem;
    xr.requestSession = () => Promise.reject(new Error('The headset is busy'));
  });
  const [enter, play] = ['Enter VR', 'Play here'].map((name) =>
    page.getByRole('button', { name }),
  ) as [Locator, Locator];
  await page.goto('/?seed=3');
  await expect(enter).toBeVisible();
  await expect(play).toBeHidden();
  await expect(page.getByText('Best in VR')).toBeHidden();
  // In a browser, nothing opens by itself.
  await expect(page.locator('body')).toHaveAttribute('data-state', 'title');
  await enter.click();
  await expect(page.getByRole('alert')).toContainText('VR did not start');
  await play.click();
  await expect(page.locator('#menu')).toBeHidden();
});

test('a browser that never says whether there is a headset still lets people play', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const isSessionSupported = () => new Promise<boolean>(() => {});
    Object.defineProperty(navigator, 'xr', {
      value: Object.assign(new EventTarget(), { isSessionSupported }),
    });
  });
  await page.goto('/?seed=3');
  await expect(page.getByRole('button', { name: 'Play here' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Comfort' })).toBeHidden();
});

test('those without a headset are told that the game is best in one', async ({ page }) => {
  const advice = page.getByText('Best in VR');
  await page.goto('/?seed=3');
  await expect(advice).toBeVisible();
  await page.getByRole('button', { name: 'Play here' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  await expect(advice).toBeHidden();
});

test('comfort is offered with VR, works from the keyboard, and is remembered', async ({ page }) => {
  await connectHeadset(page);
  const choice = (name: string) => page.getByRole('radio', { name });
  await page.goto('/?seed=3');
  await expect(choice('Off')).toBeChecked();
  await choice('Off').focus();
  await page.keyboard.press('ArrowRight');
  await expect(choice('Light')).toBeChecked();
  await page.getByText('Strong').click();
  await page.reload();
  await expect(choice('Strong')).toBeChecked();
});

test('agent controls are not exposed to ordinary players', async ({ page }) => {
  await page.goto('/?seed=3');
  await expect(page.locator('#menu')).toBeVisible();
  expect(await page.evaluate(() => window.pilot)).toBeUndefined();
});
