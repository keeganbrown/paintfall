/**
 * The word WHITEOUT, drawn here so that it is the same on every device. Its I is not a letter: it is
 * the door. Units are cap heights, measured from the top left.
 */

type Draw = (path: Path2D) => void;
type Glyph = Readonly<{ width: number; draw: Draw }>;

export type PlacedLetter = Readonly<{ x: number; y: number; width: number; draw: Draw }>;
export type Box = Readonly<{ x: number; y: number; width: number; height: number }>;

export type WordLayout = Readonly<{
  /** In pixels: the space the word was given, and how large a cap height that makes. */
  width: number;
  capHeight: number;
  lines: number;
  letters: readonly PlacedLetter[];
  door: Box;
}>;

const STEM = 0.27;
const BAR = 0.225;
const GAP = 0.115;
export const LINE_HEIGHT = 1.2;
const DOOR_WIDTH = 0.52;
/** Below this many pixels across, the word breaks in two: WHITE, OUT. */
const ONE_LINE_WIDTH = 560;

const DOOR = 'I';

const polygon = (path: Path2D, ...points: readonly (readonly [number, number])[]): void => {
  points.forEach(([x, y], i) => {
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  });
  path.closePath();
};

const GLYPHS: Readonly<Record<string, Glyph>> = {
  W: {
    width: 1.46,
    draw: (path) =>
      polygon(
        path,
        ...([
          [0, 0],
          [0.29, 0],
          [0.445, 0.63],
          [0.59, 0],
          [0.87, 0],
          [1.015, 0.63],
          [1.17, 0],
          [1.46, 0],
          [1.18, 1],
          [0.87, 1],
          [0.73, 0.43],
          [0.59, 1],
          [0.28, 1],
        ] as const),
      ),
  },
  H: {
    width: 0.86,
    draw: (path) => {
      path.rect(0, 0, STEM, 1);
      path.rect(0.86 - STEM, 0, STEM, 1);
      path.rect(STEM, 0.5 - BAR / 2, 0.86 - 2 * STEM, BAR);
    },
  },
  T: {
    width: 0.8,
    draw: (path) => {
      path.rect(0, 0, 0.8, BAR);
      path.rect(0.4 - STEM / 2, BAR, STEM, 1 - BAR);
    },
  },
  E: {
    width: 0.69,
    draw: (path) => {
      path.rect(0, 0, STEM, 1);
      path.rect(STEM, 0, 0.69 - STEM, BAR);
      path.rect(STEM, 0.5 - BAR / 2, 0.64 - STEM, BAR);
      path.rect(STEM, 1 - BAR, 0.69 - STEM, BAR);
    },
  },
  O: {
    width: 1.04,
    draw: (path) => {
      path.ellipse(0.52, 0.5, 0.52, 0.515, 0, 0, 2 * Math.PI);
      path.closePath();
      // Wound the other way, so that it is a hole.
      path.ellipse(0.52, 0.5, 0.235, 0.28, 0, 2 * Math.PI, 0, true);
      path.closePath();
    },
  },
  U: {
    width: 0.86,
    draw: (path) => {
      const [middle, turn, hole] = [0.43, 0.585, 0.43 - STEM];
      path.moveTo(0, 0);
      path.lineTo(STEM, 0);
      path.lineTo(STEM, turn);
      path.ellipse(middle, turn, hole, 0.195, 0, Math.PI, 0, true);
      path.lineTo(0.86 - STEM, 0);
      path.lineTo(0.86, 0);
      path.lineTo(0.86, turn);
      path.ellipse(middle, turn, middle, 0.43, 0, 0, Math.PI);
      path.closePath();
    },
  },
};

export function layOutWord(width: number): WordLayout {
  const lines = width < ONE_LINE_WIDTH ? ['WHITE', 'OUT'] : ['WHITEOUT'];
  const letters: PlacedLetter[] = [];
  let door: Box = { x: 0, y: 0, width: DOOR_WIDTH, height: 1 };
  let widest = 0;
  lines.forEach((line, row) => {
    const y = row * LINE_HEIGHT;
    let x = 0;
    for (const name of line) {
      const glyph = GLYPHS[name];
      if (name === DOOR) door = { ...door, x, y };
      else if (glyph) letters.push({ ...glyph, x, y });
      x += (glyph?.width ?? DOOR_WIDTH) + GAP;
    }
    widest = Math.max(widest, x - GAP);
  });
  return { width, capHeight: width / widest, lines: lines.length, letters, door };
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
