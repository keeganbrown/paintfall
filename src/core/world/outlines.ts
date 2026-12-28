/**
 * Flat outlines on a plane with x to the right and z toward the viewer, measured by signed distance:
 * negative inside. Everything built is one of these given thickness, or a ball.
 */
export type Point = Readonly<{ x: number; z: number }>;
/** Corners in order, in either direction. Joined up from last to first. */
export type Loop = readonly Point[];

export function rectDistance(x: number, z: number, halfX: number, halfZ: number): number {
  const dx = Math.abs(x) - halfX;
  const dz = Math.abs(z) - halfZ;
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0);
}

/** Part of a ring, or of a disc if `inner` is 0, reaching `halfAngle` either side of straight ahead (-z). */
export type Sector = Readonly<{ inner: number; outer: number; halfAngle: number }>;

export function sectorDistance(x: number, z: number, sector: Sector): number {
  const { inner, outer, halfAngle } = sector;
  const fromMiddle = Math.hypot(x, z);
  const around = inner > 0 ? Math.max(fromMiddle - outer, inner - fromMiddle) : fromMiddle - outer;
  if (halfAngle >= Math.PI) return around;
  // Turned so that the nearer end runs straight along `along`, and `past` is how far beyond it.
  const c = Math.cos(halfAngle);
  const s = Math.sin(halfAngle);
  const past = Math.abs(x) * c + z * s;
  const along = Math.abs(x) * s - z * c;
  const beside = Math.max(inner - along, along - outer, 0);
  const fromEnd = Math.hypot(past, beside);
  return Math.max(around, past > 0 ? fromEnd : -fromEnd);
}

/** How wide flutes are, as a share of the spacing between them, and how deep, as a share of that. */
const FLUTE_WIDTH = 0.86;
const FLUTE_DEPTH = 0.3;

/** The circle that cuts a flute: its radius, and how far from the middle of the column it is. */
export function fluteCutter(radius: number, flutes: number): { cut: number; at: number } {
  const halfWidth = (FLUTE_WIDTH * Math.PI * radius) / flutes;
  const depth = 2 * FLUTE_DEPTH * halfWidth;
  const cut = (halfWidth ** 2 + depth ** 2) / (2 * depth);
  return { cut, at: radius + cut - depth };
}

/**
 * A circle with round grooves cut into its rim. In front of a groove, the nearest thing is either its
 * wall or the ridge at its edge. Never more than the true distance.
 *
 * Were it ever to shrink as someone backs away, there would be a ledge in the air, which nobody could
 * see and which could hold a player fast.
 */
export function flutedDistance(x: number, z: number, radius: number, flutes: number): number {
  const fromMiddle = Math.hypot(x, z);
  const outside = fromMiddle - radius;
  if (outside > FAR) return outside;
  const { cut, at } = fluteCutter(radius, flutes);
  const spacing = (2 * Math.PI) / flutes;
  const angle = Math.atan2(z, x);
  const aside = Math.abs(angle - Math.round(angle / spacing) * spacing);
  // From here on, the middle of the nearest groove lies along the first axis.
  const forward = fromMiddle * Math.cos(aside);
  const sideways = fromMiddle * Math.sin(aside);
  const ridge = ridgeOf(radius, cut, at, spacing / 2);

  const isBesideGroove = sideways * ridge.forward >= ridge.sideways * forward;
  const isFacingWall =
    forward < at && sideways * (at - ridge.forward) <= ridge.sideways * (at - forward);
  const distance =
    isBesideGroove || isFacingWall
      ? Math.max(outside, cut - Math.hypot(forward - at, sideways))
      : Math.hypot(forward - ridge.forward, sideways - ridge.sideways);
  return Math.min(distance, Math.max(outside, ROUND_FROM + ROUNDING * outside));
}

/** Beyond this, in metres, a grooved rim is as good as a plain one. */
const FAR = 2;
/**
 * From about this far away the grooves are smoothed over. It is further than hands and paint need to
 * be exact, but nearer than a body can get, so that people slide round a column and never catch on it.
 */
const ROUND_FROM = 0.2;
/** Just enough of a slope for there always to be a way out. */
const ROUNDING = 0.1;

/** Where the wall of a groove ends: at the rim, or before that where it runs into the next groove. */
function ridgeOf(
  radius: number,
  cut: number,
  at: number,
  halfSpacing: number,
): { forward: number; sideways: number } {
  const forward = (radius ** 2 + at ** 2 - cut ** 2) / (2 * at);
  const sideways = Math.sqrt(Math.max(0, radius ** 2 - forward ** 2));
  const [c, s] = [Math.cos(halfSpacing), Math.sin(halfSpacing)];
  if (sideways * c <= forward * s) return { forward, sideways };
  const along = at * c - Math.sqrt(Math.max(0, cut ** 2 - (at * s) ** 2));
  return { forward: along * c, sideways: along * s };
}

/** Loops inside the first are holes. */
export function loopsDistance(x: number, z: number, loops: readonly Loop[]): number {
  let nearest = Number.POSITIVE_INFINITY;
  let isInside = false;
  for (const loop of loops) {
    let from = loop[loop.length - 1] as Point;
    for (const to of loop) {
      const ex = from.x - to.x;
      const ez = from.z - to.z;
      const wx = x - to.x;
      const wz = z - to.z;
      // An edge of no length would be nothing over nothing, and one such answer spreads to everything.
      const squared = ex * ex + ez * ez;
      const along = squared === 0 ? 0 : Math.min(1, Math.max(0, (wx * ex + wz * ez) / squared));
      const gx = wx - ex * along;
      const gz = wz - ez * along;
      nearest = Math.min(nearest, gx * gx + gz * gz);
      if (to.z > z !== from.z > z && x < to.x + (ex * wz) / ez) isInside = !isInside;
      from = to;
    }
  }
  return isInside ? -Math.sqrt(nearest) : Math.sqrt(nearest);
}

/** Whether a point is inside the first loop, and not in a hole. */
export function loopsContain(x: number, z: number, loops: readonly Loop[]): boolean {
  let isInside = false;
  for (const loop of loops) {
    let from = loop[loop.length - 1] as Point;
    for (const to of loop) {
      const isLevel = to.z > z === from.z > z;
      if (!isLevel && x < to.x + ((from.x - to.x) * (z - to.z)) / (from.z - to.z)) {
        isInside = !isInside;
      }
      from = to;
    }
  }
  return isInside;
}

/** Moves every edge of a loop inward by `by`. Only for loops without edges shorter than that. */
export function inset(loop: Loop, by: number): Loop {
  const inward = (signedArea(loop) > 0 ? 1 : -1) * by;
  return loop.map((point, i) => {
    const before = loop[(i + loop.length - 1) % loop.length] as Point;
    const after = loop[(i + 1) % loop.length] as Point;
    const a = edgeNormal(before, point);
    const b = edgeNormal(point, after);
    // Sharing the corner between both edges makes it move further, the sharper it is.
    const stretch = inward / (1 + a.x * b.x + a.z * b.z);
    return { x: point.x + (a.x + b.x) * stretch, z: point.z + (a.z + b.z) * stretch };
  });
}

export function signedArea(loop: Loop): number {
  let twice = 0;
  let from = loop[loop.length - 1] as Point;
  for (const to of loop) {
    twice += from.x * to.z - to.x * from.z;
    from = to;
  }
  return twice / 2;
}

/** Points to the inside of a loop with positive area. */
function edgeNormal(from: Point, to: Point): Point {
  const x = to.x - from.x;
  const z = to.z - from.z;
  const length = Math.hypot(x, z);
  return { x: -z / length, z: x / length };
}
