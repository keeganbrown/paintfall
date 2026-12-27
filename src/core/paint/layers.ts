/**
 * Which pieces of the world a splat is on, as one number. Pieces are numbered in the order they fall,
 * which is also the order they land; zero is all that was there from the start.
 *
 * Paint that hits something standing also runs onto whatever else stands around it at that moment,
 * but not onto pieces that land later. Its layer is the last piece to have landed. Paint that hits a
 * falling piece is on that piece alone, for good. Its layer is the piece's number, negated.
 */
export type Layer = number;

export const onStanding = (lastLanded: number): Layer => lastLanded;
export const onFalling = (piece: number): Layer => -piece;

/** The shader has the same rule. */
export const isOn = (layer: Layer, piece: number): boolean =>
  layer < 0 ? piece === -layer : piece <= layer;

/** Whether paint in one layer is on every piece that paint in the other is. */
export const coversLayer = (over: Layer, under: Layer): boolean =>
  over < 0 ? over === under : Math.abs(under) <= over;
