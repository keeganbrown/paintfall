import { test as base, devices, expect, type Locator, type Page } from '@playwright/test';
import type { PilotApi, PilotState } from '../src/agent/pilotApi.ts';

/** A seed whose first level is one of the quickest for the autopilot to finish. */
const SHORT_SEED = 4;
/** A seed with a sheer wall about 4 m to the left of the start. */
const WALL_SEED = 2931;
/** For tests that never look at the picture: without a GPU, pixels are what takes the time. */
const SMALL_VIEW = { width: 320, height: 180 };
/** A phone's own pixels are too many to draw where there is no GPU. */
const drawnCheaply = process.env.CI ? { deviceScaleFactor: 0.5 } : {};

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

/** More coloured pixels than the paint in the gun ever shows. */
const RESTING_COLOUR = 1500;

/** The middle of a 960 by 540 window, clear of the player's hands. */
const STRAIGHT_AHEAD = { x: 350, y: 60, width: 220, height: 280 };

/** Where the player's hands are. */
const BOTTOM_HALF = { x: 0, y: 270, width: 960, height: 270 };

/** Counts pixels straight ahead as pale as falling pieces and their shadows. */
const countPaleGreyAhead = (page: Page): Promise<number> =>
  countPixels(page, (brightest, darkest) => darkest > 170 && brightest < 248, STRAIGHT_AHEAD);

type Clip = Readonly<{ x: number; y: number; width: number; height: number }>;
type PixelTest = (brightest: number, darkest: number) => boolean;

async function countPixels(page: Page, test: PixelTest, clip?: Clip): Promise<number> {
  const png = (await page.screenshot({ ...(clip && { clip }), scale: 'css' })).toString('base64');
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
    await open(page, 'vr', WALL_SEED);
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

  test('the view narrows while the player is moved, if they have asked for it', async ({
    page,
  }) => {
    await page.setViewportSize(SMALL_VIEW);
    await page.goto('/?agent=vr&seed=3&comfort=strong');
    await page.waitForFunction(() => window.pilot !== undefined);
    const narrowed = await drive(page, async (pilot) => {
      await pilot.enterVr();
      const states = [
        await pilot.move({ head: { yaw: 40, x: 0.3 } }, 0.3),
        await pilot.move({ walk: { y: 1 } }, 0.4),
        await pilot.move({ walk: { y: 0 } }, 1.5),
      ];
      return states.map((state) => state.narrowed);
    });
    expect(narrowed[0]).toBe(0);
    expect(narrowed[1]).toBeGreaterThan(0.3);
    expect(narrowed[2]).toBe(0);
  });

  test('climbs a wall hand over hand', async ({ page }) => {
    await page.setViewportSize(SMALL_VIEW);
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

  test('a hand feels a wall come within reach, once, and then the grip', async ({ page }) => {
    await page.setViewportSize(SMALL_VIEW);
    await page.goto(`/?agent=vr&seed=${WALL_SEED}`);
    await page.waitForFunction(() => window.pilot !== undefined);
    const felt = await drive(page, async (pilot) => {
      const { xr } = navigator;
      if (!xr) throw new Error('No emulated headset');
      const requestSession = xr.requestSession.bind(xr);
      let session: XRSession | undefined;
      xr.requestSession = async (mode, options) => {
        session = await requestSession(mode, options);
        return session;
      };
      await pilot.enterVr();
      const pulses: number[] = [];
      for (const { handedness, gamepad } of session?.inputSources ?? []) {
        const motor = gamepad?.hapticActuators?.[0];
        if (!motor || handedness !== 'right') continue;
        motor.pulse = async (strength) => pulses.push(strength) > 0;
      }
      await pilot.move({ head: { yaw: 90 } });
      await pilot.move({ walk: { y: 1 } }, 1.2);
      await pilot.move({ walk: { y: 0 } }, 0.1);
      pulses.length = 0;
      const x = -(pilot.probe() ?? 0);
      await pilot.move({ right: { x, y: 1.8, z: -0.15 } }, 0.2);
      await pilot.run(0.5);
      const reaching = [...pulses];
      await pilot.move({ right: { grip: true } }, 0.1);
      return { reaching, gripping: pulses.slice(reaching.length) };
    });
    expect(felt.reaching).toHaveLength(1);
    expect(felt.gripping).toHaveLength(1);
    expect(felt.gripping[0]).toBeGreaterThan(2 * (felt.reaching[0] ?? 1));
  });

  test('runs when the stick is clicked, until it is let go', async ({ page }) => {
    await page.setViewportSize(SMALL_VIEW);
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
    expect(speeds.map((speed) => Math.round(10 * speed) / 10)).toEqual([3.5, 6.5, 6.5, 0, 3.5]);
  });

  test('glides with arms out, and falls with arms down', async ({ page }) => {
    await page.setViewportSize(SMALL_VIEW);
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
      // Drawing takes far longer than playing, so draw only the start, and the change of level.
      await pilot.run(0.5);
      pilot.draw(false);
      while (state.level === 1 && state.time < 90) state = await pilot.run(2);
      pilot.draw(true);
      return pilot.run(0.2);
    });
    expect(state.inVr).toBe(true);
    expect(state.level).toBe(2);
    expect(state.splats).toBe(0);
  });

  test('falling off the world goes dark, then back to the level asked for', async ({ page }) => {
    await page.setViewportSize(SMALL_VIEW);
    await page.goto('/?agent=vr&seed=3&level=2');
    await page.waitForFunction(() => window.pilot !== undefined);
    const [falling, restarted] = await drive(page, async (pilot) => {
      await pilot.enterVr();
      await pilot.move({ walk: { y: -1 } }, 1.5);
      let falling = await pilot.move({ walk: { y: 0 } });
      let state = falling;
      pilot.draw(false);
      while (!state.journey.death && state.time < 20) {
        falling = state;
        state = await pilot.run(0.1);
      }
      pilot.draw(true);
      return [falling, state] as PilotState[];
    });
    expect(falling?.darkness).toBeGreaterThan(0.7);
    expect(restarted?.level).toBe(2);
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
      while (!state.swarm.hunters.some(({ distance }) => distance < 6))
        state = await pilot.run(0.05);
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

  test('falling pieces are louder the closer they are, and land with a thump', async ({ page }) => {
    await page.goto('/e2e/quiet.html');
    /** Loudness of the fall and of the landing, for a listener this many metres away. */
    const listen = (metres: number): Promise<{ falling: number; landing: number }> =>
      page.evaluate(async (metres) => {
        const [stagePath, skyPath] = ['/src/audio/stage.ts', '/src/audio/skySound.ts'];
        const { Stage } = (await import(stagePath)) as typeof import('../src/audio/stage.ts');
        const { SkySound } = (await import(skyPath)) as typeof import('../src/audio/skySound.ts');
        const [fallTime, seconds, rate] = [3, 5, 24000];
        const context = new OfflineAudioContext(2, seconds * rate, rate);
        const stage = new Stage(context);
        const sound = new SkySound(stage);
        const half = { x: 1, y: 2, z: 1 };
        const drop = {
          ...{ number: 1, shape: 0, at: { x: 0, y: 0, z: 0 }, startedAt: 0, fallTime },
          solids: [{ kind: 'box', center: { x: 0, y: 2, z: 0 }, half, yaw: 0 }] as const,
        };
        const sky = { falling: [drop] };
        const head = { x: metres, y: 1.6, z: 0 };
        const facing = { x: 0, y: 0, z: 0, w: 1 };
        const update = (time: number) => {
          if (time >= fallTime) sky.falling = [];
          stage.listenFrom(head, facing);
          sound.update(sky, time);
        };
        update(0);
        for (let time = 0.05; time < seconds; time += 0.05) {
          void context.suspend(time).then(() => {
            update(time);
            void context.resume();
          });
        }
        const samples = (await context.startRendering()).getChannelData(0);
        const loudness = (from: number, to: number): number => {
          const part = samples.subarray(from * rate, to * rate);
          return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length);
        };
        return { falling: loudness(2, 2.9), landing: loudness(3.05, 3.5) };
      }, metres);
    const [near, middle, far] = [await listen(3), await listen(15), await listen(60)];
    expect(near.falling).toBeGreaterThan(middle.falling * 1.3);
    expect(middle.falling).toBeGreaterThan(far.falling * 1.3);
    expect(near.landing).toBeGreaterThan(middle.landing * 1.5);
    expect(middle.landing).toBeGreaterThan(far.landing * 1.5);
    expect(near.landing).toBeGreaterThan(near.falling);
    expect(near.landing).toBeLessThan(0.7);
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

  test('a game started in a headset faces the door, wherever the player stands and looks', async ({
    page,
  }) => {
    await page.addInitScript({ path: 'node_modules/iwer/build/iwer.js' });
    await page.addInitScript(() => {
      const { XRDevice, metaQuest3 } = (window as unknown as { IWER: typeof import('iwer') }).IWER;
      const headset = new XRDevice(metaQuest3, { stereoEnabled: true });
      headset.installRuntime({ forceInstall: true });
      headset.position.set(0.7, 1.6, 0.4);
      // Turned a third of the way round.
      headset.quaternion.set(0, Math.sin(Math.PI / 3), 0, Math.cos(Math.PI / 3));
    });
    await page.goto('/?seed=3');
    await page.getByRole('button', { name: 'Enter VR' }).click();
    // Once the darkness lifts, a small patch of ink is left straight ahead of the left eye: the door.
    const ahead = { x: 225, y: 180, width: 50, height: 70 };
    const inkAhead = () => countPixels(page, (brightest) => brightest < 60, ahead);
    await expect.poll(inkAhead).toBeLessThan(500);
    expect(await inkAhead()).toBeGreaterThan(10);
  });

  test('the pause page is for those who have left the headset, not for those going in', async ({
    page,
  }) => {
    await page.addInitScript({ path: 'node_modules/iwer/build/iwer.js' });
    await page.addInitScript(() => {
      const { XRDevice, metaQuest3 } = (window as unknown as { IWER: typeof import('iwer') }).IWER;
      const headset = new XRDevice(metaQuest3, { stereoEnabled: true });
      headset.installRuntime({ forceInstall: true });
      Object.assign(window, { headset });
      // Every page the player is shown, in order.
      const screens: string[] = [];
      Object.assign(window, { screens });
      document.addEventListener('DOMContentLoaded', () => {
        const note = () => screens.push(document.body.dataset.state ?? '');
        note();
        const watch = { attributes: true, attributeFilter: ['data-state'] };
        new MutationObserver(note).observe(document.body, watch);
      });
    });
    const leaveVr = () =>
      page.evaluate(async () => {
        const { headset } = window as unknown as { headset: import('iwer').XRDevice };
        await headset.activeSession?.end();
      });
    const screens = () =>
      page.evaluate(() => {
        const { screens } = window as unknown as { screens: string[] };
        return screens.filter((name, i) => name !== screens[i - 1]);
      });
    const paused = page.getByRole('heading', { name: 'Paused' });

    await page.goto('/?seed=3');
    await page.getByRole('button', { name: 'Enter VR' }).click();
    await expect.poll(screens).toEqual(['title', 'immersed']);
    await expect(page.locator('#menu')).toBeHidden();
    await leaveVr();
    await expect(paused).toBeVisible();
    await expect(page.getByRole('button', { name: 'Resume' })).toBeHidden();
    await page.getByRole('button', { name: 'Return to VR' }).click();
    await expect(paused).toBeHidden();
    await leaveVr();
    await expect(paused).toBeVisible();
    expect(await screens()).toEqual(['title', 'immersed', 'paused', 'immersed', 'paused']);
  });

  test('the title page leads to the privacy page', async ({ page }) => {
    await page.goto('/?seed=3');
    await page.getByRole('link', { name: 'Privacy' }).click();
    await expect(page.getByRole('heading', { name: 'Privacy policy' })).toBeVisible();
  });

  for (const isAllowed of [true, false]) {
    const outcome = isAllowed ? 'opens straight into VR' : 'shows the title page if VR is refused';
    test(`an app from the store ${outcome}`, async ({ page }) => {
      await page.addInitScript({ path: 'node_modules/iwer/build/iwer.js' });
      await page.addInitScript((isAllowed) => {
        const { XRDevice, metaQuest3 } = (window as unknown as { IWER: typeof import('iwer') })
          .IWER;
        new XRDevice(metaQuest3, { stereoEnabled: true }).installRuntime({ forceInstall: true });
        const xr = navigator.xr as XRSystem;
        const requestSession = xr.requestSession.bind(xr);
        let requests = 0;
        xr.requestSession = (...request) => {
          document.documentElement.dataset.requests = `${++requests}`;
          return isAllowed ? requestSession(...request) : Promise.reject(new Error('Not now'));
        };
        Object.assign(window, { getDigitalGoodsService: () => Promise.reject(new Error('stub')) });
      }, isAllowed);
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
    await page.addInitScript({ path: 'node_modules/iwer/build/iwer.js' });
    await page.addInitScript(() => {
      const { XRDevice, metaQuest3 } = (window as unknown as { IWER: typeof import('iwer') }).IWER;
      new XRDevice(metaQuest3, { stereoEnabled: true }).installRuntime({ forceInstall: true });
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

  test('comfort is offered with VR, works from the keyboard, and is remembered', async ({
    page,
  }) => {
    await page.addInitScript({ path: 'node_modules/iwer/build/iwer.js' });
    await page.addInitScript(() => {
      const { XRDevice, metaQuest3 } = (window as unknown as { IWER: typeof import('iwer') }).IWER;
      new XRDevice(metaQuest3, { stereoEnabled: true }).installRuntime({ forceInstall: true });
    });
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

  test('a game in a headset waits while the headset shows its own menu', async ({ page }) => {
    await page.addInitScript({ path: 'node_modules/iwer/build/iwer.js' });
    await page.addInitScript(() => {
      const { XRDevice, metaQuest3 } = (window as unknown as { IWER: typeof import('iwer') }).IWER;
      const headset = new XRDevice(metaQuest3, { stereoEnabled: true });
      headset.installRuntime({ forceInstall: true });
      Object.assign(window, { headset });
    });
    const setVisibility = (state: 'visible' | 'visible-blurred') =>
      page.evaluate((next) => {
        const { headset } = window as unknown as { headset: import('iwer').XRDevice };
        headset.updateVisibilityState(next);
      }, state);
    /** The words at the start of a level come and go with game time. */
    const inkCount = () => countPixels(page, (brightest) => brightest < 100);

    await page.goto('/?seed=3');
    await page.getByRole('button', { name: 'Enter VR' }).click();
    await expect.poll(inkCount).toBeLessThan(100_000);
    await setVisibility('visible-blurred');
    await page.waitForTimeout(500);
    const atFirst = await page.screenshot();
    await page.waitForTimeout(3000);
    expect((await page.screenshot()).equals(atFirst)).toBe(true);
    await setVisibility('visible');
    await expect.poll(async () => (await page.screenshot()).equals(atFirst)).toBe(false);
  });

  /** Enters VR by emulated headset, looking down at the hands. The gun's paint is all the colour. */
  async function enterVrLookingDown(page: Page): Promise<void> {
    await page.addInitScript({ path: 'node_modules/iwer/build/iwer.js' });
    await page.addInitScript(() => {
      const { XRDevice, metaQuest3 } = (window as unknown as { IWER: typeof import('iwer') }).IWER;
      const headset = new XRDevice(metaQuest3, { stereoEnabled: true });
      headset.installRuntime({ forceInstall: true });
      headset.quaternion.set(-Math.sin(0.35), 0, 0, Math.cos(0.35));
      Object.assign(window, { headset });
    });
    await page.goto('/?seed=3');
    await page.getByRole('button', { name: 'Enter VR' }).click();
  }

  test('hands are put away while the headset shows its own menu', async ({ page }) => {
    const setVisibility = (state: 'visible' | 'visible-blurred') =>
      page.evaluate((next) => {
        const { headset } = window as unknown as { headset: import('iwer').XRDevice };
        headset.updateVisibilityState(next);
      }, state);
    await enterVrLookingDown(page);
    await expect.poll(() => countPaintedPixels(page)).toBeGreaterThan(200);
    await setVisibility('visible-blurred');
    await expect.poll(() => countPaintedPixels(page)).toBe(0);
    await setVisibility('visible');
    await expect.poll(() => countPaintedPixels(page)).toBeGreaterThan(200);
  });

  test('a player without controllers is asked for them, and the game waits', async ({ page }) => {
    const setControllers = (connected: boolean) =>
      page.evaluate((next) => {
        const { headset } = window as unknown as { headset: import('iwer').XRDevice };
        for (const controller of Object.values(headset.controllers)) controller.connected = next;
      }, connected);
    /** Words and hands are the only ink where the player is looking. */
    const inkCount = () => countPixels(page, (brightest) => brightest < 100);
    await enterVrLookingDown(page);
    await expect.poll(() => countPaintedPixels(page)).toBeGreaterThan(200);
    await setControllers(false);
    await expect.poll(() => countPaintedPixels(page)).toBe(0);
    await page.waitForTimeout(3000);
    expect(await inkCount()).toBeGreaterThan(100);
    const atFirst = await page.screenshot();
    await page.waitForTimeout(2000);
    expect((await page.screenshot()).equals(atFirst)).toBe(true);
    await setControllers(true);
    await expect.poll(() => countPaintedPixels(page)).toBeGreaterThan(200);
  });

  test('agent controls are not exposed to ordinary players', async ({ page }) => {
    await page.goto('/?seed=3');
    await expect(page.locator('#menu')).toBeVisible();
    expect(await page.evaluate(() => window.pilot)).toBeUndefined();
  });
});
