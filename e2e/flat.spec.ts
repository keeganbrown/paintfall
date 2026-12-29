import { devices, expect, type Page } from '@playwright/test';
import { countPaintedPixels, countPixels, drive, open, test } from './gamePage.ts';

/** A seed whose first level is one of the quickest for the autopilot to finish. */
const SHORT_SEED = 4;
/** A phone's own pixels are too many to draw where there is no GPU. */
const drawnCheaply = process.env.CI ? { deviceScaleFactor: 0.5 } : {};

/** More coloured pixels than the paint in the gun ever shows. */
const RESTING_COLOUR = 1500;

/** The middle of a 960 by 540 window, clear of the player's hands. */
const STRAIGHT_AHEAD = { x: 350, y: 60, width: 220, height: 280 };

/** Where the player's hands are. */
const BOTTOM_HALF = { x: 0, y: 270, width: 960, height: 270 };

/** Counts pixels straight ahead as pale as falling pieces and their shadows. */
const countPaleGreyAhead = (page: Page): Promise<number> =>
  countPixels(page, (brightest, darkest) => darkest > 170 && brightest < 248, STRAIGHT_AHEAD);

test('a whole level can be played, and the next starts unpainted', async ({ page }) => {
  await open(page, 'flat', SHORT_SEED);
  const state = await drive(page, async (pilot) => {
    pilot.hold({ fire: true, pitch: -30 });
    await pilot.run(1);
    pilot.autopilot();
    let state = pilot.state();
    // Drawing takes far longer than playing, so draw only the start, and the change of level.
    await pilot.run(0.5);
    pilot.draw(false);
    while (state.level === 1 && state.time < 90) state = await pilot.run(2);
    pilot.draw(true);
    return pilot.run(0.2);
  });
  expect(state.inVr).toBe(false);
  expect(state.level).toBe(2);
  expect(state.splats).toBe(0);
  await expect(page.locator('#level')).toHaveText('2');
});

test('pieces fall from the sky in grey, and cannot be seen once they land', async ({ page }) => {
  await page.goto('/?agent=flat&seed=173');
  await page.waitForFunction(() => window.pilot !== undefined);
  // Wait for the words at the start of the level to go, then for something to come down nearby.
  const drop = await drive(page, async (pilot) => {
    let { sky, eye } = await pilot.run(7);
    for (let i = 0; i < 600; i++) {
      const near = sky.falling.find(
        ({ height, distance }) => height < 14 && distance > 8 && distance < 14,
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
  expect(await countPaleGreyAhead(page)).toBeGreaterThan(1500);
  // Long enough for it to come down, and for its dust to settle.
  const after = await drive(page, (pilot) => pilot.run(2));
  expect(after.sky.landed).toBeGreaterThan(drop.landed);
  expect(after.splats).toBe(0);
  expect(await countPaleGreyAhead(page)).toBeLessThan(100);
});

test('the flock gathers once the sky is empty, and one turns red and comes', async ({ page }) => {
  await open(page, 'flat', 3);
  const before = await drive(page, async (pilot) => {
    // Out from under the shelter, whose roof would hide the sky.
    pilot.hold({ pitch: 30, moveY: 1 });
    await pilot.run(1.2);
    pilot.hold({ moveY: 0 });
    return pilot.run(6);
  });
  expect(before.swarm).toEqual({ isLoose: false, pace: 0, hunters: [] });
  expect(await countPaintedPixels(page)).toBeLessThan(RESTING_COLOUR);
  const during = await drive(page, async (pilot) => {
    let state = await pilot.skipToSwarm();
    while (!state.swarm.hunters.some(({ distance }) => distance < 6)) state = await pilot.run(0.05);
    const { x, y, z } = (state.swarm.hunters[0] as (typeof state.swarm.hunters)[0]).at;
    const [dx, dy, dz] = [x - state.eye.x, y - state.eye.y, z - state.eye.z];
    const degrees = 180 / Math.PI;
    const pitch = Math.atan2(dy, Math.hypot(dx, dz)) * degrees;
    pilot.hold({ yaw: Math.atan2(-dx, -dz) * degrees, pitch });
    return pilot.run(0.07);
  });
  expect(during.level).toBe(1);
  expect(during.sky.stillToCome).toBe(0);
  expect(during.swarm.hunters[0]).toMatchObject({ redness: 1 });
  expect(await countPaintedPixels(page)).toBeGreaterThan(RESTING_COLOUR + 200);
  const after = await drive(page, async (pilot) => {
    let state = pilot.state();
    while (!state.journey.death && state.time < 500) state = await pilot.run(1);
    return pilot.run(3);
  });
  expect(after.journey.death?.cause).toBe('swarmed');
  expect(after.swarm.isLoose).toBe(false);
  expect(await countPaintedPixels(page)).toBeLessThan(RESTING_COLOUR);
});

test('a person can play with mouse and keyboard', async ({ page }) => {
  await page.goto('/?seed=3');
  await expect(page.getByRole('heading', { name: 'Paintfall' })).toBeVisible();
  // The title is white on white until paint lands on it.
  await expect.poll(() => countPaintedPixels(page)).toBeGreaterThan(10_000);

  await page.getByRole('button', { name: 'Play here' }).click();
  await expect(page.locator('#menu')).toBeHidden();
  const before = await countPaintedPixels(page);
  // Look down at the ground: the mouse is held, so only how far it moves from the button counts.
  await page.mouse.move(480, 700, { steps: 5 });
  await page.mouse.down();
  await expect.poll(() => countPaintedPixels(page)).toBeGreaterThan(before + 1000);
  await page.mouse.up();

  await page.evaluate(() => document.exitPointerLock());
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resume' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Paintfall' })).toBeHidden();
});

test('the way in is ink from the title to the game, and never the pause page', async ({
  browser,
  baseURL,
}) => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 15'];
  const context = await browser.newContext({ ...phone, ...drawnCheaply, baseURL });
  const page = await context.newPage();
  await page.goto('/?seed=3');
  await expect(page.getByRole('heading', { name: 'Paintfall' })).toBeVisible();
  // Looks at every frame from the tap until the ink has lifted, as a flash can be over in a few.
  const frames = page.evaluate(
    () =>
      new Promise<{ state: string; paused: boolean; buttons: number }[]>((resolve) => {
        const seen: { state: string; paused: boolean; buttons: number }[] = [];
        const [heading, touch] = [document.querySelector('h2'), document.querySelector('#touch')];
        const menu = document.querySelector('#menu');
        if (!heading || !touch || !menu) throw new Error('The page has changed');
        const look = (): void => {
          const isShown = heading.checkVisibility({ visibilityProperty: true });
          seen.push({
            state: document.body.dataset.state ?? '',
            paused: isShown && Number(getComputedStyle(menu).opacity) > 0,
            buttons: Number(getComputedStyle(touch).opacity),
          });
          const isOver = seen.at(-1)?.state === 'playing' && !('veiled' in document.body.dataset);
          if (isOver) resolve(seen);
          else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      }),
  );
  await page.getByRole('button', { name: 'Play here' }).tap();
  const seen = await frames;
  expect(seen.map(({ state }) => state)).toContain('entering');
  expect(seen.filter(({ paused }) => paused)).toEqual([]);
  // The buttons come with the light, not over the ink.
  expect(seen.find(({ state }) => state === 'playing')?.buttons).toBe(0);
  await expect(page.locator('#touch')).toHaveCSS('opacity', '1');

  // Pausing and going back in still works, and still shows the page it should.
  await page.getByRole('button', { name: 'Pause' }).tap();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await page.getByRole('button', { name: 'Resume' }).tap();
  await expect(page.locator('#menu')).toBeHidden();
  await context.close();
});

test('stays quiet if the browser will not let the player back in', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'warning') warnings.push(message.text());
  });
  await page.addInitScript(() => {
    const Original = window.AudioContext;
    window.AudioContext = class extends Original {
      constructor(options?: AudioContextOptions) {
        super(options);
        Object.assign(window, { soundOutput: this });
      }
    };
  });
  const soundState = () =>
    page.evaluate(() => (window as unknown as { soundOutput: AudioContext }).soundOutput.state);
  await page.goto('/?seed=3');
  await page.getByRole('button', { name: 'Play here' }).click();
  await expect(page.locator('#menu')).toBeHidden();
  await expect.poll(soundState).toBe('running');
  await page.waitForTimeout(500);
  expect(warnings.filter((text) => text.includes('nominal range'))).toEqual([]);

  await page.evaluate(() => {
    document.exitPointerLock();
    HTMLCanvasElement.prototype.requestPointerLock = () => Promise.reject(new Error('Too soon'));
  });
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.locator('#problem')).toHaveText(/try again/);
  await expect.poll(soundState).toBe('suspended');
});

test('a person can play with a touchscreen', async ({ browser, baseURL }) => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 15 landscape'];
  const context = await browser.newContext({ ...phone, ...drawnCheaply, baseURL });
  const page = await context.newPage();
  await page.goto('/?seed=3');
  await page.getByRole('button', { name: 'Play here' }).tap();
  await expect(page.locator('#menu')).toBeHidden();
  const before = await countPaintedPixels(page);

  // Playwright has no multi-touch, so speak to the browser directly: paint while aiming down.
  const box = await page.getByRole('button', { name: 'Paint' }).boundingBox();
  if (!box) throw new Error('The paint button is not on screen');
  const x = box.x + box.width / 2;
  const y = box.y + 10;
  const browserTouch = await context.newCDPSession(page);
  const touch = (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    points: { x: number; y: number }[],
  ) => browserTouch.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  await touch('touchStart', [{ x, y }]);
  await touch('touchMove', [{ x, y: y + 80 }]);
  await expect.poll(() => countPaintedPixels(page)).toBeGreaterThan(before + 5000);
  await touch('touchEnd', []);

  await page.getByRole('button', { name: 'Pause' }).tap();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await page.getByRole('button', { name: 'Resume' }).tap();
  await expect(page.locator('#menu')).toBeHidden();
  await context.close();
});

const paintGround = (page: Page): Promise<unknown> =>
  drive(page, async (pilot) => {
    await pilot.run(1.5);
    pilot.hold({ pitch: -25, fire: true });
    for (const yaw of [-30, -15, 0, 15, 30]) {
      pilot.hold({ yaw });
      await pilot.run(0.3);
    }
    pilot.hold({ fire: false, yaw: 0 });
    return pilot.run(2);
  });

test('paint shows even if the worker that prepares its shapes cannot be loaded', async ({
  page,
}) => {
  await page.route('**/splatAtlasWorker*', (route) => route.abort());
  await page.goto('/?agent=flat&seed=4');
  await page.waitForFunction(() => window.pilot !== undefined);
  await paintGround(page);
  expect(await countPaintedPixels(page)).toBeGreaterThan(20_000);
});

test('hands and gun show even if the worker that sculpts them cannot be loaded', async ({
  page,
}) => {
  await page.route('**/bodyModelsWorker*', (route) => route.abort());
  await page.goto('/?agent=flat&seed=4');
  await page.waitForFunction(() => window.pilot !== undefined);
  await drive(page, (pilot) => pilot.run(1));
  const isInk = (brightest: number): boolean => brightest < 90;
  expect(await countPixels(page, isInk, BOTTOM_HALF)).toBeGreaterThan(10_000);
});

test('paint outlives the graphics card forgetting everything', async ({ page }) => {
  await page.goto('/?agent=flat&seed=4');
  await page.waitForFunction(() => window.pilot !== undefined);
  await paintGround(page);
  const before = await countPaintedPixels(page);
  await page.evaluate(() => {
    const context = document.querySelector<HTMLCanvasElement>('#view')?.getContext('webgl2');
    const loser = context?.getExtension('WEBGL_lose_context');
    Object.assign(window, { loser });
    loser?.loseContext();
  });
  // Whatever lands in the meantime must not be all that comes back.
  await drive(page, async (pilot) => {
    pilot.hold({ fire: true });
    await pilot.run(0.6);
    pilot.hold({ fire: false });
    return pilot.run(2);
  });
  await page.evaluate(() =>
    (window as unknown as { loser: WEBGL_lose_context }).loser.restoreContext(),
  );
  await expect
    .poll(async () => {
      await drive(page, (pilot) => pilot.run(0.1));
      return countPaintedPixels(page);
    })
    .toBeGreaterThan(before * 0.8);
});

/** Enters VR by emulated headset, looking down at the hands. The gun's paint is all the colour. */
