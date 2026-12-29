import { addScaled, type Vec3 } from '../math.ts';
import { type Frame, frameOf, type Mark } from './mark.ts';
import { isUnderBody } from './splatShape.ts';

/** Where to check whether a mark is hidden, in radii from its middle: all over it, and its drips. */
type Sample = Readonly<{ along: number; across: number; down: number }>;
const SAMPLE_SPACING = 0.3;
const SAMPLE_REACH = 1.25;
/** Samples count as hidden only well within newer paint, or there could be a gap between two of them. */
const SURE = 0.9;
const DRIP_SAMPLES = { depths: [1.1, 1.4, 1.7], sides: [-0.5, 0, 0.5] };
const SAMPLES = createSamples();
/** Which samples are hidden is kept in the bits of this many whole numbers, 32 in each. */
const WORDS = Math.ceil(SAMPLES.length / 32);

/** Keeps track of how much of each mark is under newer paint, by checking samples all over it. */
export class Coverage {
  /** For each mark, a bit for each of its samples that is hidden. */
  readonly #hidden: Uint32Array;

  constructor(capacity: number) {
    this.#hidden = new Uint32Array(capacity * WORDS);
  }

  /** For a mark that has changed: its samples are in new places, so what was known no longer holds. */
  reset(index: number): void {
    this.#hidden.fill(0, index * WORDS, (index + 1) * WORDS);
  }

  /** Notes which samples of a mark are under another. Returns whether all of them now are. */
  hide(index: number, mark: Mark, over: Mark): boolean {
    const frame = frameOf(mark);
    const surely = SURE * over.radius;
    let isAllHidden = true;
    for (let i = 0; i < SAMPLES.length; i++) {
      if (this.#isHidden(index, i)) continue;
      const sample = sampleAt(frame, SAMPLES[i] as Sample);
      if (isUnderBody(sample, over.position, over.axis, surely)) {
        const word = index * WORDS + (i >> 5);
        this.#hidden[word] = (this.#hidden[word] as number) | (1 << (i & 31));
      } else isAllHidden = false;
    }
    return isAllHidden;
  }

  /**
   * How many samples of a mark are showing, of those that `isNear` says are within some distance of the
   * place in question. Stops at `enough`.
   */
  countShowing(
    index: number,
    mark: Mark,
    isNear: (p: Vec3, within: number) => boolean,
    enough: number,
  ): number {
    const frame = frameOf(mark);
    // Samples just outside a place stand for the paint along its border.
    const within = SAMPLE_SPACING * mark.radius;
    let showing = 0;
    for (let i = 0; i < SAMPLES.length && showing < enough; i++) {
      if (this.#isHidden(index, i)) continue;
      if (isNear(sampleAt(frame, SAMPLES[i] as Sample), within)) showing++;
    }
    return showing;
  }

  #isHidden(index: number, sample: number): boolean {
    const word = this.#hidden[index * WORDS + (sample >> 5)] as number;
    return (word & (1 << (sample & 31))) !== 0;
  }
}

function createSamples(): readonly Sample[] {
  const steps = Math.floor(SAMPLE_REACH / SAMPLE_SPACING);
  const line = Array.from({ length: 2 * steps + 1 }, (_, i) => (i - steps) * SAMPLE_SPACING);
  const grid = line
    .flatMap((along) => line.map((across) => ({ along, across, down: 0 })))
    .filter(({ along, across }) => Math.hypot(along, across) <= SAMPLE_REACH);
  const { depths, sides } = DRIP_SAMPLES;
  return [
    ...grid,
    ...depths.flatMap((down) => sides.map((across) => ({ along: 0, across, down }))),
  ];
}

function sampleAt({ middle, along, across, side, fall }: Frame, sample: Sample): Vec3 {
  if (sample.down > 0) return addScaled(addScaled(middle, fall, sample.down), side, sample.across);
  return addScaled(addScaled(middle, along, sample.along), across, sample.across);
}
