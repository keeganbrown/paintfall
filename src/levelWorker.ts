import { buildLevel } from './levelsAhead.ts';

type Request = Readonly<{ seed: number; number: number }>;

addEventListener('message', ({ data }: MessageEvent<Request>) => {
  const built = buildLevel(data.seed, data.number);
  const { positions, normals, pieces, indices } = built.mesh.data;
  const transfer = [positions, normals, pieces, indices].map(({ buffer }) => buffer);
  postMessage(built, { transfer });
});
