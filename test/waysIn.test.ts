import { describe, expect, it } from 'vitest';
import { EITHER, findWaysIn, HERE, VR_ONLY, type WaysIn } from '../src/title/waysIn.ts';

const PATIENCE = 20;

/** Every answer given, in order, by the time the browser has had long enough. */
async function answers(isSessionSupported?: () => Promise<boolean>): Promise<WaysIn[]> {
  const given: WaysIn[] = [];
  const xr = isSessionSupported && { isSessionSupported };
  findWaysIn(xr, (ways) => given.push(ways), PATIENCE);
  await new Promise((resolve) => setTimeout(resolve, PATIENCE * 4));
  return given;
}
const later = (answer: boolean): Promise<boolean> =>
  new Promise((resolve) => setTimeout(() => resolve(answer), PATIENCE * 2));

describe('the ways into the game', () => {
  it('is only VR where there is a headset', async () => {
    expect(await answers(async () => true)).toEqual([VR_ONLY]);
  });

  it('is only the page where there is none', async () => {
    expect(await answers(async () => false)).toEqual([HERE]);
    expect(await answers(() => Promise.reject(new Error('blocked')))).toEqual([HERE]);
  });

  it('is known at once in a browser without WebXR, so that nothing flashes', () => {
    const given: WaysIn[] = [];
    findWaysIn(undefined, (ways) => given.push(ways));
    expect(given).toEqual([HERE]);
  });

  it('is the page if the browser never answers', async () => {
    expect(await answers(() => new Promise(() => {}))).toEqual([HERE]);
  });

  it('adds VR when the answer is late, without taking away what was offered', async () => {
    expect(await answers(() => later(true))).toEqual([HERE, EITHER]);
    expect(await answers(() => later(false))).toEqual([HERE]);
  });
});
