import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * What each part of the core is allowed to know about, besides itself and the tools below. If a change
 * needs a new entry here, first ask whether the code belongs somewhere else.
 */
const CORE_LAYERS: Readonly<Record<string, readonly string[]>> = {
  terrain: [],
  level: ['terrain'],
  player: ['terrain'],
  paint: ['terrain', 'player'],
  sky: ['terrain', 'level', 'player', 'paint'],
  swarm: ['terrain', 'level', 'player'],
  pilot: ['terrain', 'level', 'player', 'paint', 'sky', 'swarm'],
  // Only for looks, so none of the above may use it.
  show: ['terrain', 'player', 'sky', 'swarm'],
};
/** Files at the root of the core that everything in it may use. The rest of them may use everything. */
const TOOLS = ['math.ts', 'rng.ts', 'spring.ts'];

/** Parts of the shell round the core. Only the files at the root of `src` join them up. */
const SHELL_LAYERS: Readonly<Record<string, readonly string[]>> = {
  audio: ['core'],
  input: ['core'],
  render: ['core'],
  title: ['core', 'render'],
  levels: ['core', 'render'],
};

const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .map((path) => join('src', path))
  .filter((path) => path.endsWith('.ts') && !path.endsWith('.d.ts'));
const textOf = new Map(files.map((file) => [file, readFileSync(file, 'utf8')]));

const importsOf = (file: string): string[] =>
  [...(textOf.get(file) ?? '').matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)]
    .map(([, path]) => normalize(join(dirname(file), path as string)))
    .filter((path) => textOf.has(path));

/** Every import from `inside` that its layers do not allow. */
function trespasses(inside: string, layers: typeof CORE_LAYERS): string[] {
  const partOf = (file: string): string => file.slice(inside.length + 1).split('/')[0] as string;
  return Object.entries(layers).flatMap(([part, allowed]) =>
    files
      .filter((file) => file.startsWith(`${inside}/${part}/`))
      .flatMap((file) =>
        importsOf(file)
          .filter((path) => ![part, ...allowed, ...TOOLS].includes(partOf(path)))
          .map((path) => `${file} uses ${path}`),
      ),
  );
}

/** A way round from a file back to itself, by way of what it imports. */
function findCircle(): string[] | null {
  const done = new Set<string>();
  const visit = (file: string, trail: readonly string[]): string[] | null => {
    if (trail.includes(file)) return [...trail.slice(trail.indexOf(file)), file];
    if (done.has(file)) return null;
    for (const next of importsOf(file)) {
      const circle = visit(next, [...trail, file]);
      if (circle) return circle;
    }
    done.add(file);
    return null;
  };
  for (const file of files) {
    const circle = visit(file, []);
    if (circle) return circle;
  }
  return null;
}

describe('how the code is arranged', () => {
  it('keeps the browser, the graphics and real time and chance out of the core', () => {
    const foreign =
      /from 'three|\b(document|window|navigator|localStorage)\.|\bperformance\.|\bDate\b|Math\.random/;
    const core = files.filter((file) => file.startsWith('src/core/'));
    expect(core.length).toBeGreaterThan(40);
    expect(core.filter((file) => foreign.test(textOf.get(file) ?? ''))).toEqual([]);
    expect(core.flatMap(importsOf).filter((path) => !path.startsWith('src/core/'))).toEqual([]);
  });

  it('has every part of the core use only those beneath it', () => {
    expect(trespasses('src/core', CORE_LAYERS)).toEqual([]);
  });

  it('has parts of the shell know nothing of each other', () => {
    expect(trespasses('src', SHELL_LAYERS)).toEqual([]);
  });

  it('gives every folder a place in all this', () => {
    const foldersIn = (inside: string): string[] =>
      readdirSync(inside, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map(({ name }) => name);
    expect(foldersIn('src/core').sort()).toEqual(Object.keys(CORE_LAYERS).sort());
    expect(foldersIn('src').sort()).toEqual([...Object.keys(SHELL_LAYERS), 'agent', 'core'].sort());
  });

  it('never has files that need each other', () => {
    expect(findCircle()).toBeNull();
  });
});
