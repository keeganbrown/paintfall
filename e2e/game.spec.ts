import { test as base, devices, expect, type Page } from '@playwright/test';
import type { PilotApi, PilotState } from '../src/agent/pilotApi.ts';

/** A seed whose first level is one of the quickest for the autopilot to finish. */
const SHORT_SEED = 4;
/** A seed with a sheer wall about 4 m to the left of the start. */
const WALL_SEED = 68;

/** Fails any test whose page logs an error, which is how shader and WebXR faults show up. */
const test = base.extend<{ failOnPageErrors: undefined }>({
  failOnPageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await use(undefined);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

async function open(page: Page, mode: 'flat' | 'vr', seed: number): Promise<void> {
  await page.goto(`/?agent=${mode}&seed=${seed}`);
  await page.waitForFunction(() => window.pilot !== undefined);
  if (mode === 'vr') await drive(page, (pilot) => pilot.enterVr());
}

function drive<T>(page: Page, script: (pilot: PilotApi) => T | Promise<T>): Promise<T> {
  return page.evaluate(`(${script.toString()})(window.pilot)`) as Promise<T>;
}

/** Counts pixels that are clearly coloured, as opposed to white, grey or ink. */
const countPaintedPixels = (page: Page): Promise<number> =>
  countPixels(page, (brightest, darkest) => brightest - darkest > 60);

/** Counts pixels as pale as falling pieces and their shadows. */
const countPaleGreyPixels = (page: Page): Promise<number> =>
  countPixels(page, (brightest, darkest) => darkest > 170 && brightest < 248);

type PixelTest = (brightest: number, darkest: number) => boolean;

async function countPixels(page: Page, test: PixelTest): Promise<number> {
  const png = (await page.screenshot()).toString('base64');
  const script = async (data: string, matches: PixelTest): Promise<number> => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
    context.drawImage(image, 0, 0);
    const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const [r = 0, g = 0, b = 0] = pixels.subarray(i, i + 3);
      if (matches(Math.max(r, g, b), Math.min(r, g, b))) count++;
    }
    return count;
  };
  return page.evaluate(`(${script.toString()})(${JSON.stringify(png)}, ${test.toString()})`);
}

test.describe('in VR', () => {
  test('painting makes the world visible', async ({ page }) => {
    await open(page, 'vr', 3);
    // Look away from the player's own gun, whose tank is coloured.
    await drive(page, (pilot) => pilot.move({ head: { yaw: 90 } }));
    expect(await countPaintedPixels(page)).toBe(0);
    const state = await drive(page, async (pilot) => {
      await pilot.move({ right: { yaw: 90, trigger: true } }, 1);
      return pilot.move({ right: { trigger: false } }, 0.5);
    });
    expect(state.splats).toBeGreaterThan(0);
    expect(await countPaintedPixels(page)).toBeGreaterThan(500);
  });

  test('climbs a wall hand over hand', async ({ page }) => {
    await open(page, 'vr', WALL_SEED);
    const [atWall, hanging, higher] = await drive(page, async (pilot) => {
      await pilot.move({ head: { yaw: 90 } });
      await pilot.move({ walk: { y: 1 } }, 1.2);
      const atWall = await pilot.move({ walk: { y: 0 } }, 0.1);
      const x = -(pilot.probe() ?? 0);
      await pilot.move({ right: { x, y: 1.8, z: -0.15 } }, 0.2);
      await pilot.move({ right: { grip: true } });
      const hanging = await pilot.move({ right: { y: 1.0 } }, 0.6);
      await pilot.move({ left: { x, y: 1.8, z: 0.15 } }, 0.2);
      await pilot.move({ left: { grip: true } });
      await pilot.move({ right: { grip: false } });
      const higher = await pilot.move({ left: { y: 1.0 } }, 0.6);
      return [atWall, hanging, higher] as PilotState[];
    });
    expect(atWall?.mode).toBe('grounded');
    expect(hanging?.mode).toBe('climbing');
    expect(hanging?.feet.y).toBeCloseTo(0.8, 1);
    expect(higher?.hands.left.gripping).toBe(true);
    expect(higher?.feet.y).toBeCloseTo(1.6, 1);
  });

  test('runs when the stick is clicked, until it is let go', async ({ page }) => {
    await open(page, 'vr', 3);
    const speeds = await drive(page, async (pilot) => {
      const speed = async (command: Parameters<PilotApi['move']>[0]) => {
        const { velocity } = await pilot.move(command, 0.2);
        return Math.hypot(velocity.x, velocity.z);
      };
      return [
        await speed({ walk: { y: 1 } }),
        await speed({ run: true }),
        await speed({ run: false }),
        await speed({ walk: { y: 0 } }),
        await speed({ walk: { y: 1 } }),
      ];
    });
    expect(speeds).toEqual([3.5, 6.5, 6.5, 0, 3.5]);
  });

  test('glides with arms out, and falls with arms down', async ({ page }) => {
    await open(page, 'vr', 3);
    const [gliding, falling] = await drive(page, async (pilot) => {
      // Back off the edge of the first island.
      await pilot.move({ walk: { y: -1 } }, 1.5);
      const gliding = await pilot.spreadArms(0, 0.2).then(() => pilot.run(0.6));
      const falling = await pilot.move(
        { walk: { y: 0 }, left: { x: -0.2, y: 0.9 }, right: { x: 0.2, y: 0.9 } },
        0.6,
      );
      return [gliding, falling] as PilotState[];
    });
    expect(gliding?.mode).toBe('gliding');
    expect(gliding?.velocity.y).toBeCloseTo(-1.8, 1);
    expect(falling?.mode).not.toBe('gliding');
    expect(falling?.velocity.y).toBeLessThan(-4);
  });

  test('a whole level can be played through WebXR', async ({ page }) => {
    await open(page, 'vr', SHORT_SEED);
    const state = await drive(page, async (pilot) => {
      pilot.autopilot();
      let state = pilot.state();
      while (state.level === 1 && state.time < 90) state = await pilot.run(2);
      return state;
    });
    expect(state.inVr).toBe(true);
    expect(state.level).toBe(2);
    expect(state.splats).toBe(0);
  });

  test('falling off the world goes dark, then back to level 1', async ({ page }) => {
    await page.goto('/?agent=vr&seed=3&level=2');
    await page.waitForFunction(() => window.pilot !== undefined);
    const [falling, restarted] = await drive(page, async (pilot) => {
      await pilot.enterVr();
      await pilot.move({ walk: { y: -1 } }, 1.5);
      let falling = await pilot.move({ walk: { y: 0 } });
      let state = falling;
      while (state.level === 2 && state.time < 20) {
        falling = state;
        state = await pilot.run(0.1);
      }
      return [falling, state] as PilotState[];
    });
    expect(falling?.darkness).toBeGreaterThan(0.7);
    expect(restarted?.level).toBe(1);
    expect(restarted?.mode).toBe('grounded');
    expect(restarted?.journey).toMatchObject({ cleared: 0, death: { level: 2, cause: 'fell' } });
  });
});

test.describe('on a flat screen', () => {
  test('a whole level can be played, and the next starts unpainted', async ({ page }) => {
    await open(page, 'flat', SHORT_SEED);
    const state = await drive(page, async (pilot) => {
      pilot.hold({ fire: true, pitch: -30 });
      await pilot.run(1);
      pilot.autopilot();
      let state = pilot.state();
      while (state.level === 1 && state.time < 90) state = await pilot.run(2);
      return state;
    });
    expect(state.inVr).toBe(false);
    expect(state.level).toBe(2);
    expect(state.splats).toBe(0);
    await expect(page.locator('#level')).toHaveText('2');
  });

  test('pieces fall from the sky in grey, and cannot be seen once they land', async ({ page }) => {
    await page.goto('/?agent=flat&seed=21&level=7');
    await page.waitForFunction(() => window.pilot !== undefined);
    // Wait for the words at the start of the level to go, then for something to come down nearby.
    const drop = await drive(page, async (pilot) => {
      let { sky, eye } = await pilot.run(7);
      for (let i = 0; i < 600; i++) {
        const near = sky.falling.find(
          ({ height, distance }) => height < 14 && distance > 8 && distance < 20,
        );
        if (near) {
          const { x, z } = near.landsAt;
          const yaw = (Math.atan2(eye.x - x, eye.z - z) * 180) / Math.PI;
          pilot.hold({ yaw, pitch: 5 });
          await pilot.run(near.secondsLeft / 2);
          return { yaw, landed: sky.landed };
        }
        ({ sky, eye } = await pilot.run(0.05));
      }
      throw new Error('Nothing fell nearby');
    });
    expect(await countPaleGreyPixels(page)).toBeGreaterThan(1500);
    const after = await drive(page, (pilot) => pilot.run(0.5));
    expect(after.sky.landed).toBeGreaterThan(drop.landed);
    expect(after.splats).toBe(0);
    expect(await countPaleGreyPixels(page)).toBeLessThan(1500);
  });

  test('a person can play with mouse and keyboard', async ({ page }) => {
    await page.goto('/?seed=3');
    await expect(page.getByRole('heading', { name: 'Whiteout' })).toBeVisible();
    expect(await countPaintedPixels(page)).toBe(0);

    await page.getByRole('button', { name: 'Play here' }).click();
    await expect(page.locator('#menu')).toBeHidden();
    const before = await countPaintedPixels(page);
    await page.mouse.move(480, 500, { steps: 5 });
    await page.mouse.down();
    await page.waitForTimeout(1000);
    await page.mouse.up();
    expect(await countPaintedPixels(page)).toBeGreaterThan(before + 1000);
  });

  test('a person can play with a touchscreen', async ({ browser, baseURL }) => {
    const { defaultBrowserType: _, ...phone } = devices['iPhone 15 landscape'];
    const context = await browser.newContext({ ...phone, baseURL });
    const page = await context.newPage();
    await page.goto('/?seed=3');
    await page.getByRole('button', { name: 'Play here' }).tap();
    await expect(page.locator('#menu')).toBeHidden();
    const before = await countPaintedPixels(page);

    // Playwright has no multi-touch, so speak to the browser directly: paint while aiming down.
    const box = await page.getByRole('button', { name: 'Paint' }).boundingBox();
    if (!box) throw new Error('The paint button is not on screen');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const browserTouch = await context.newCDPSession(page);
    const touch = (
      type: 'touchStart' | 'touchMove' | 'touchEnd',
      points: { x: number; y: number }[],
    ) => browserTouch.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    await touch('touchStart', [{ x, y }]);
    await touch('touchMove', [{ x, y: y + 40 }]);
    await page.waitForTimeout(1000);
    await touch('touchEnd', []);
    expect(await countPaintedPixels(page)).toBeGreaterThan(before + 5000);

    await page.getByRole('button', { name: 'Pause' }).tap();
    await expect(page.locator('#menu')).toBeVisible();
    await context.close();
  });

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
    await context.close();
  });

  test('agent controls are not exposed to ordinary players', async ({ page }) => {
    await page.goto('/?seed=3');
    await expect(page.locator('#menu')).toBeVisible();
    expect(await page.evaluate(() => window.pilot)).toBeUndefined();
  });
});
