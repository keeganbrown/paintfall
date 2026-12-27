import { clamp, smoothstep } from './math.ts';

/**
 * How the exit looks. The rules of the game know nothing of this: they only ask whether the player
 * has reached the threshold.
 */

/**
 * The opening of a door, in metres from the middle of its threshold. Every kind of head is made of two
 * mirrored arcs, which meet in the middle: a wide, shallow pair is a lintel or a segmental arch, a pair
 * that share a centre make a round one, and a pair whose centres have passed each other a pointed one.
 */
export type DoorShape = Readonly<{
  head: 'lintel' | 'arch';
  halfWidth: number;
  /** Height at which the sides end and the head begins. */
  spring: number;
  /** The right-hand arc: its centre is `offset` to the left of the middle, at height `y`. */
  arc: Readonly<{ offset: number; y: number; radius: number }>;
}>;

export type Point = Readonly<{ x: number; y: number }>;

/** `rise` is how far the head climbs above the spring. */
type Proportions = Readonly<{
  head: DoorShape['head'];
  width: number;
  spring: number;
  rise: number;
  pointed?: true;
}>;

/** A lintel is an arch too shallow to notice, which keeps the shader and the mouldings to one case. */
const FLAT = 0.002;

/** One family, taken in turn. The first is the plainest: a door, and nothing else it could be. */
const FAMILY: readonly [Proportions, ...Proportions[]] = [
  { head: 'lintel', width: 1.3, spring: 2.75, rise: FLAT },
  { head: 'arch', width: 1.36, spring: 2.15, rise: 0.68 },
  { head: 'lintel', width: 1.2, spring: 3.05, rise: FLAT },
  { head: 'arch', width: 1.4, spring: 2.5, rise: 0.3 },
  { head: 'arch', width: 1.3, spring: 2.05, rise: 1.02, pointed: true },
];

export function doorFor(level: number): DoorShape {
  const { head, width, spring, rise, pointed } = FAMILY[(level - 1) % FAMILY.length] ?? FAMILY[0];
  const halfWidth = width / 2;
  if (pointed) {
    // Both arcs start level with their centres, so the sides run into them without a corner.
    const offset = (rise ** 2 - halfWidth ** 2) / (2 * halfWidth);
    return { head, halfWidth, spring, arc: { offset, y: spring, radius: halfWidth + offset } };
  }
  const radius = (halfWidth ** 2 + rise ** 2) / (2 * rise);
  return { head, halfWidth, spring, arc: { offset: 0, y: spring + rise - radius, radius } };
}

export const heightOfOpening = ({ arc }: DoorShape): number =>
  arc.y + Math.sqrt(arc.radius ** 2 - arc.offset ** 2);

const ARC_STEPS = 16;

/** The edge of the opening, from the foot of the left side, over the head, to the foot of the right. */
export function outlineOf(door: DoorShape): Point[] {
  const { halfWidth, spring, arc } = door;
  const from = Math.atan2(spring - arc.y, halfWidth + arc.offset);
  const to = Math.atan2(heightOfOpening(door) - arc.y, arc.offset);
  const steps = door.head === 'lintel' ? 1 : ARC_STEPS;
  const right = Array.from({ length: steps }, (_, i): Point => {
    const angle = from + ((to - from) * i) / steps;
    return {
      x: arc.radius * Math.cos(angle) - arc.offset,
      y: arc.y + arc.radius * Math.sin(angle),
    };
  });
  const rightSide = [{ x: halfWidth, y: 0 }, ...right];
  const leftSide = rightSide.map(({ x, y }) => ({ x: -x, y }));
  return [...leftSide, { x: 0, y: heightOfOpening(door) }, ...rightSide.reverse()];
}

/** Further than this the door is drawn larger than life, or the longest levels would lose it. */
const TRUE_SIZE_WITHIN = 60;

/** Grows more slowly than the distance does, so walking toward the door always brings it closer. */
export const doorScale = (distance: number): number =>
  Math.sqrt(Math.max(1, distance / TRUE_SIZE_WITHIN));

/** The ink stirs as the player comes this close. */
const STIRS = { from: 14, to: 1.4 };

/** From 0 to 1 over the last steps to the door. */
export const nearness = (distance: number): number =>
  1 - smoothstep(STIRS.to, STIRS.from, distance);

/**
 * How tall the white at the far end of the ink looks, as a share of the opening. From afar it nearly
 * fills it: a black frame round a white opening is what makes a door of so small a mark. Nearer, the
 * ink has room to be a passage, and over the last steps the white comes up to meet the player.
 */
const WHITE = { afar: 0.64, within: 0.27, atThreshold: 0.34 };
const PASSAGE_OPENS = { from: 36, to: 6 };

export function whiteBeyond(distance: number): number {
  const isAfar = smoothstep(PASSAGE_OPENS.to, PASSAGE_OPENS.from, distance);
  const approach = 1 - smoothstep(STIRS.to, PASSAGE_OPENS.to, distance);
  return (
    WHITE.within +
    (WHITE.afar - WHITE.within) * isAfar +
    (WHITE.atThreshold - WHITE.within) * approach
  );
}

/**
 * From 1, a passage with real depth, to 0, a white opening that stays in the middle of the door. A
 * passage seen from the start of a level would nearly always show only its sides.
 */
export const depthWithin = (distance: number): number => fadeWithDistance(distance, 6, 14);

/** Smoke and sheen are only specks beyond this, and would shimmer. */
export const detailWithin = (distance: number): number => fadeWithDistance(distance, 9, 24);

export const numeralVisibility = (distance: number): number => fadeWithDistance(distance, 14, 34);

const fadeWithDistance = (distance: number, from: number, to: number): number =>
  clamp((to - distance) / (to - from), 0, 1);
