import type { BuiltLevel } from './levelsAhead.ts';

/** Builds levels in a worker. If one never comes back, the game will build it on the spot. */
export function createLevelBuilder(): (seed: number, number: number) => Promise<BuiltLevel> {
  const worker = new Worker(new URL('./levelWorker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, (built: BuiltLevel) => void>();
  worker.onmessage = ({ data }: MessageEvent<BuiltLevel>) => {
    const { number } = data.level;
    waiting.get(number)?.(data);
    waiting.delete(number);
  };
  return (seed, number) =>
    new Promise((resolve) => {
      waiting.set(number, resolve);
      worker.postMessage({ seed, number });
    });
}
