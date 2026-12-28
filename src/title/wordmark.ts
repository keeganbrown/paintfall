/**
 * The word PAINTFALL, drawn here so that it is the same on every device. Its I is not a letter: it is
 * the door. Units are cap heights, measured from the top left.
 */

type Draw = (path: Path2D) => void;
type Glyph = Readonly<{ width: number; draw: Draw }>;

export type PlacedLetter = Readonly<{ x: number; y: number; width: number; draw: Draw }>;
export type Box = Readonly<{ x: number; y: number; width: number; height: number }>;

export type DripPlace = Readonly<{
  letter: number;
  x: number;
  y: number;
  length: number;
  /** Whether it lets a drop go now and then. */
  sheds: boolean;
}>;

export type WordLayout = Readonly<{
  /** In pixels: the space the word was given, and how large a cap height that makes. */
  width: number;
  capHeight: number;
  lines: number;
  letters: readonly PlacedLetter[];
  door: Box;
  /** Where paint drips off the bottom of a letter, given by its place in `letters`. */
  drips: readonly DripPlace[];
}>;

const STEM = 0.27;
const BAR = 0.225;
const GAP = 0.115;
export const LINE_HEIGHT = 1.2;
const DOOR_WIDTH = 0.52;
/** Below this many pixels across, the word breaks in two: PAINT, FALL. */
const ONE_LINE_WIDTH = 560;

const DOOR = 'I';

const polygon = (path: Path2D, ...points: readonly (readonly [number, number])[]): void => {
  points.forEach(([x, y], i) => {
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  });
  path.closePath();
};

/** Counters are wound the other way from what surrounds them, which makes them holes. */
const GLYPHS: Readonly<Record<string, Glyph>> = {
  P: {
    width: 0.82,
    draw: (path) => {
      const [turn, middle] = [0.47, 0.325];
      path.moveTo(0, 0);
      path.lineTo(turn, 0);
      path.ellipse(turn, middle, 0.35, middle, 0, -Math.PI / 2, Math.PI / 2);
      path.lineTo(STEM, 2 * middle);
      path.lineTo(STEM, 1);
      path.lineTo(0, 1);
      path.closePath();
      path.moveTo(STEM, BAR - 0.01);
      path.lineTo(STEM, 2 * middle - BAR + 0.01);
      path.lineTo(turn, 2 * middle - BAR + 0.01);
      path.ellipse(turn, middle, 0.09, middle - BAR + 0.01, 0, Math.PI / 2, -Math.PI / 2, true);
      path.closePath();
    },
  },
  A: {
    width: 1.04,
    draw: (path) => {
      polygon(
        path,
        [0.345, 0],
        [0.695, 0],
        [1.04, 1],
        [0.755, 1],
        [0.689, 0.81],
        [0.351, 0.81],
        [0.285, 1],
        [0, 1],
      );
      polygon(path, [0.52, 0.32], [0.423, 0.6], [0.617, 0.6]);
    },
  },
  N: {
    width: 0.92,
    draw: (path) =>
      polygon(
        path,
        [0, 0],
        [0.29, 0],
        [0.65, 0.55],
        [0.65, 0],
        [0.92, 0],
        [0.92, 1],
        [0.63, 1],
        [STEM, 0.45],
        [STEM, 1],
        [0, 1],
      ),
  },
  T: {
    width: 0.8,
    draw: (path) => {
      path.rect(0, 0, 0.8, BAR);
      path.rect(0.4 - STEM / 2, BAR, STEM, 1 - BAR);
    },
  },
  F: {
    width: 0.68,
    draw: (path) => {
      path.rect(0, 0, STEM, 1);
      path.rect(STEM, 0, 0.68 - STEM, BAR);
      path.rect(STEM, 0.42, 0.61 - STEM, BAR);
    },
  },
  L: {
    width: 0.66,
    draw: (path) => {
      path.rect(0, 0, STEM, 1);
      path.rect(STEM, 1 - BAR, 0.66 - STEM, BAR);
    },
  },
};

/** Pairs whose shapes leave a hole between them, and how much closer they go to fill it. */
const KERNING: Readonly<Record<string, number>> = { PA: 0.15, FA: 0.17, TF: 0.02 };

/** Where paint comes over the bottom of the last word: which of its letters, and how far along. */
const DRIPS = [
  { letter: 0, at: 0.13, length: 0.27, sheds: true },
  { letter: 1, at: 0.88, length: 0.12, sheds: false },
  { letter: 2, at: 0.4, length: 0.17, sheds: false },
] as const;
const [FIRST, LAST] = ['PAINT', 'FALL'] as const;

export function layOutWord(width: number): WordLayout {
  const lines = width < ONE_LINE_WIDTH ? [FIRST, LAST] : [FIRST + LAST];
  const letters: PlacedLetter[] = [];
  let door: Box = { x: 0, y: 0, width: DOOR_WIDTH, height: 1 };
  let widest = 0;
  lines.forEach((line, row) => {
    const y = row * LINE_HEIGHT;
    let x = 0;
    [...line].forEach((name, i) => {
      const glyph = GLYPHS[name];
      x -= KERNING[`${line[i - 1]}${name}`] ?? 0;
      if (name === DOOR) door = { ...door, x, y };
      else if (glyph) letters.push({ ...glyph, x, y });
      x += (glyph?.width ?? DOOR_WIDTH) + GAP;
    });
    widest = Math.max(widest, x - GAP);
  });
  const drips = DRIPS.map(({ letter, at, length, sheds }) => {
    const index = letters.length - LAST.length + letter;
    const { x, y } = letters[index] as PlacedLetter;
    return { letter: index, x: x + at, y: y + 1, length, sheds };
  });
  const capHeight = width / widest;
  return { width, capHeight, lines: lines.length, letters, door, drips };
}

/** Every letter but the door, as one path in pixels from the top left of the word. */
export function traceLetters({ letters, capHeight }: WordLayout): Path2D {
  const all = new Path2D();
  for (const { x, y, draw } of letters) {
    const letter = new Path2D();
    draw(letter);
    all.addPath(letter, new DOMMatrix().scale(capHeight).translate(x, y));
  }
  return all;
}
