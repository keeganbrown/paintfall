import type { BuiltLevel } from './levelsAhead.ts';

/** Builds levels in a worker, one after another in the order they are asked for. */
export function createLevelBuilder(): (seed: number, number: number) => Promise<BuiltLevel> {
  const worker = new Worker(new URL('./levelWorker.ts', import.meta.url), { type: 'module' });
  const waiting: ((built: BuiltLevel) => void)[] = [];
  worker.onmessage = ({ data }: MessageEvent<BuiltLevel>) => waiting.shift()?.(data);
  return (seed, number) =>
    new Promise((resolve) => {
      waiting.push(resolve);
      worker.postMessage({ seed, number });
    });
}
