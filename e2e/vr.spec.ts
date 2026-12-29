import { expect } from '@playwright/test';
import type { PilotApi, PilotState } from '../src/agent/pilotApi.ts';
import { countPaintedPixels, drive, open, test } from './gamePage.ts';

/** A seed whose first level is one of the quickest for the autopilot to finish. */
const SHORT_SEED = 4;
/** A seed with a sheer wall about 4 m to the left of the start. */
const WALL_SEED = 2931;
/** For tests that never look at the picture: without a GPU, pixels are what takes the time. */
const SMALL_VIEW = { width: 320, height: 180 };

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

test('the view narrows while the player is moved, if they have asked for it', async ({ page }) => {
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
