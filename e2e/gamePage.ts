/** What the tests that look at the game share: opening it, driving it, and judging the picture. */
import { test as base, expect, type Page } from '@playwright/test';
import type { XRDevice } from 'iwer';
import type { PilotApi } from '../src/agent/pilotApi.ts';

/** Fails any test whose page logs an error, which is how shader and WebXR faults show up. */
export const test = base.extend<{ failOnPageErrors: undefined }>({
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

export async function open(page: Page, mode: 'flat' | 'vr', seed: number): Promise<void> {
  await page.goto(`/?agent=${mode}&seed=${seed}`);
  await page.waitForFunction(() => window.pilot !== undefined);
  if (mode === 'vr') await drive(page, (pilot) => pilot.enterVr());
}

export function drive<T>(page: Page, script: (pilot: PilotApi) => T | Promise<T>): Promise<T> {
  return page.evaluate(`(${script.toString()})(window.pilot)`) as Promise<T>;
}

/** Counts pixels that are clearly coloured, as opposed to white, grey or ink. */
export const countPaintedPixels = (page: Page): Promise<number> =>
  countPixels(page, (brightest, darkest) => brightest - darkest > 60);

type Clip = Readonly<{ x: number; y: number; width: number; height: number }>;
type PixelTest = (brightest: number, darkest: number) => boolean;

export async function countPixels(page: Page, test: PixelTest, clip?: Clip): Promise<number> {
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

/** Runs in the page, so it can use only what it is given. */
type OnHeadset<T, R> = (headset: XRDevice, argument: T) => R | Promise<R>;

/** Gives the page an emulated Quest 3 from the start, and has `prepare` set it up. */
export async function connectHeadset<T = undefined>(
  page: Page,
  prepare: OnHeadset<T, void> = () => {},
  argument?: T,
): Promise<void> {
  await page.addInitScript({ path: 'node_modules/iwer/build/iwer.js' });
  await page.addInitScript(`
    window.headset = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true });
    window.headset.installRuntime({ forceInstall: true });
    (${prepare})(window.headset, ${JSON.stringify(argument)});
  `);
}

/** Does something with the headset that was connected. */
export const onHeadset = <T = undefined, R = void>(
  page: Page,
  act: OnHeadset<T, R>,
  argument?: T,
): Promise<R> =>
  page.evaluate(`(${act})(window.headset, ${JSON.stringify(argument)})`) as Promise<R>;
