import { expect, type Page } from '@playwright/test';
import { connectHeadset, countPaintedPixels, countPixels, onHeadset, test } from './gamePage.ts';

test('a game started in a headset faces the door, wherever the player stands and looks', async ({
  page,
}) => {
  await connectHeadset(page, (headset) => {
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
  await connectHeadset(page, () => {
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
    onHeadset(page, async (headset) => {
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

/** The headset blurs a game while it shows its own menu. */
const setVisibility = (page: Page, state: 'visible' | 'visible-blurred') =>
  onHeadset(page, (headset, next) => headset.updateVisibilityState(next), state);

test('a game in a headset waits while the headset shows its own menu', async ({ page }) => {
  await connectHeadset(page);
  /** The words at the start of a level come and go with game time. */
  const inkCount = () => countPixels(page, (brightest) => brightest < 100);

  await page.goto('/?seed=3');
  await page.getByRole('button', { name: 'Enter VR' }).click();
  await expect.poll(inkCount).toBeLessThan(100_000);
  await setVisibility(page, 'visible-blurred');
  await page.waitForTimeout(500);
  const atFirst = await page.screenshot();
  await page.waitForTimeout(3000);
  expect((await page.screenshot()).equals(atFirst)).toBe(true);
  await setVisibility(page, 'visible');
  await expect.poll(async () => (await page.screenshot()).equals(atFirst)).toBe(false);
});

async function enterVrLookingDown(page: Page): Promise<void> {
  await connectHeadset(page, (headset) => {
    headset.quaternion.set(-Math.sin(0.35), 0, 0, Math.cos(0.35));
  });
  await page.goto('/?seed=3');
  await page.getByRole('button', { name: 'Enter VR' }).click();
}

test('hands are put away while the headset shows its own menu', async ({ page }) => {
  await enterVrLookingDown(page);
  await expect.poll(() => countPaintedPixels(page)).toBeGreaterThan(200);
  await setVisibility(page, 'visible-blurred');
  await expect.poll(() => countPaintedPixels(page)).toBe(0);
  await setVisibility(page, 'visible');
  await expect.poll(() => countPaintedPixels(page)).toBeGreaterThan(200);
});

test('a player without controllers is asked for them, and the game waits', async ({ page }) => {
  const setControllers = (connected: boolean) =>
    onHeadset(
      page,
      (headset, next) => {
        for (const controller of Object.values(headset.controllers)) controller.connected = next;
      },
      connected,
    );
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
