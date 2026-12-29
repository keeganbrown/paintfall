import { ShapeUtils, Vector2 } from 'three';
import { fluteCutter, type Point, signedArea } from '../../core/terrain/outlines.ts';
import type { Arc, Box, Cylinder, Prism, Shell, Solid } from '../../core/terrain/solids.ts';

/** Triangles ready for the GPU. */
export type MeshData = Readonly<{
  positions: Float32Array<ArrayBuffer>;
  /**
   * Four per corner, because GPUs like it so, the last unused. They are `SMOOTH` long, except in the
   * hollows of flutes. There they are half that, and say which way the column faces as a whole: paint
   * runs over flutes as if they were not there, and the shader can tell which way a hollow faces.
   */
  normals: Int8Array<ArrayBuffer>;
  /** Which piece each corner belongs to. */
  pieces: Uint16Array<ArrayBuffer>;
  indices: Uint32Array<ArrayBuffer>;
}>;

const SMOOTH = 127;

/** Curves stray from round by at most this many metres. */
const ROUNDNESS = 0.012;
const MIN_SIDES = 12;
const MAX_SIDES = 44;
/** Flat faces across each flute of a column, and around the rounded rim of a shell. */
const FLUTE_FACETS = 3;
const RIM_FACETS = 4;

/** How many flat faces to use around a circle. */
function sidesFor(radius: number): number {
  const eachTurns = 2 * Math.acos(1 - Math.min(0.5, ROUNDNESS / radius));
  return Math.ceil(Math.min(MAX_SIDES, Math.max(MIN_SIDES, (2 * Math.PI) / eachTurns)));
}

/** The same for a part of a circle that need not line up with anything. */
const sidesForPart = (radius: number, turn: number): number =>
  Math.max(1, Math.ceil((sidesFor(radius) * turn) / (2 * Math.PI)));

/** A direction from the middle of a curve, and how far out its flat faces are there, as a share. */
type Spoke = Readonly<{ angle: number; share: number }>;

/**
 * Where the flat faces of a curved wall meet, with a cut face at either end. They are the faces of one
 * whole circle, which stays put however the wall is turned. So walls that lie on one another match,
 * wherever each of them ends, and there is no sliver of a ledge between them for paint to show up.
 */
function spokesOf({ outer, halfAngle, yaw = 0, pitch = 0 }: Arc): Spoke[] {
  const turn = (2 * Math.PI) / sidesFor(outer);
  const turned = pitch === 0 ? yaw : 0;
  const cut = (angle: number): Spoke => {
    const fromFaceMiddle = angle - turned - (Math.floor((angle - turned) / turn) + 0.5) * turn;
    return { angle, share: Math.cos(turn / 2) / Math.cos(fromFaceMiddle) };
  };
  const first = Math.floor((-halfAngle - turned) / turn) + 1;
  const last = Math.ceil((halfAngle - turned) / turn) - 1;
  const between = Array.from({ length: Math.max(0, last - first + 1) }, (_, i): Spoke => {
    return { angle: (first + i) * turn + turned, share: 1 };
  });
  return [cut(-halfAngle), ...between, cut(halfAngle)];
}

/** Evenly spaced values, including both ends. */
const steps = (from: number, to: number, count: number): number[] =>
  Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);

const circles = new Map<number, readonly Point[]>();

/** Points around a circle. Remembered, as thousands of round things are made of the same few. */
function unitCircle(sides: number): readonly Point[] {
  const known = circles.get(sides);
  if (known) return known;
  const circle = steps(0, 2 * Math.PI, sides)
    .slice(1)
    .map((angle) => ({ x: Math.cos(angle), z: Math.sin(angle) }));
  circles.set(sides, circle);
  return circle;
}

/** A point on an outline, and which way its edge faces there. */
type RimPoint = Readonly<{ x: number; z: number; nx: number; nz: number; isHollow?: boolean }>;
/** The same for the outline that something round has when cut down its middle. */
type ProfilePoint = Readonly<{ r: number; y: number; nr: number; ny: number }>;
type Corners = readonly [number, number, number];

/** Corners, and triangles, to begin with room for. */
const INITIAL_ROOM = 1 << 16;

/** Collects many solids into one mesh, whose surfaces are where `solidDistance` says they are. */
export class MeshBuilder {
  #positions = new Float32Array(3 * INITIAL_ROOM);
  #normals = new Int8Array(4 * INITIAL_ROOM);
  #pieces = new Uint16Array(INITIAL_ROOM);
  #indices = new Uint32Array(3 * INITIAL_ROOM);
  #corners = 0;
  #indexCount = 0;
  #solid: Solid = { kind: 'sphere', center: { x: 0, y: 0, z: 0 }, radius: 0 };
  #turn = { cosYaw: 1, sinYaw: 0, cosPitch: 1, sinPitch: 0 };
  #piece = 0;

  /** How many indices there are so far, for drawing only some of what has been added. */
  get indexCount(): number {
    return this.#indexCount;
  }

  add(solid: Solid, piece: number): void {
    const { yaw = 0, pitch = 0 } = solid;
    this.#solid = solid;
    this.#piece = piece;
    this.#turn = {
      cosYaw: Math.cos(yaw),
      sinYaw: Math.sin(yaw),
      cosPitch: Math.cos(pitch),
      sinPitch: Math.sin(pitch),
    };
    switch (solid.kind) {
      case 'box':
        this.#addBox(solid);
        break;
      case 'cylinder':
        this.#addCylinder(solid);
        break;
      case 'sphere':
        this.#revolve(ballProfile(solid.radius), sidesFor(solid.radius));
        break;
      case 'arc':
        this.#addArc(solid);
        break;
      case 'prism':
        this.#addPrism(solid);
        break;
      case 'shell':
        this.#revolve(shellProfile(solid), sidesFor(solid.radius));
        break;
    }
  }

  finish(): MeshData {
    return {
      positions: this.#positions.slice(0, 3 * this.#corners),
      normals: this.#normals.slice(0, 4 * this.#corners),
      pieces: this.#pieces.slice(0, this.#corners),
      indices: this.#indices.slice(0, this.#indexCount),
    };
  }

  #addBox({ half, bevel = 0, taper = 1 }: Box): void {
    const first = this.#corners;
    const lean = (1 - taper) / (2 * half.y);
    for (const { at, facing } of BOX_CORNERS) {
      // Each face stops short of the edges, leaving a gap for the bevel to fill.
      const y = at.y * (half.y - (facing.y === 0 ? bevel : 0));
      const scale = 1 - lean * (y + half.y);
      const x = at.x * (half.x - (facing.x === 0 ? bevel : 0)) * scale;
      const z = at.z * (half.z - (facing.z === 0 ? bevel : 0)) * scale;
      const across = Math.abs(facing.x) * half.x + Math.abs(facing.z) * half.z;
      this.#corner(x, y, z, facing.x, facing.y + lean * across, facing.z);
    }
    const triangles = bevel > 0 ? BEVELLED_BOX : PLAIN_BOX;
    for (const [a, b, c] of triangles) this.#triangle(first + a, first + b, first + c);
  }

  #addCylinder({ radius, halfHeight, flutes, taper = 1 }: Cylinder): void {
    if (flutes) {
      this.#extrude(flutedRim(radius, flutes), halfHeight, taper);
      return;
    }
    const top = radius * taper;
    const lean = (radius - top) / (2 * halfHeight);
    const profile: ProfilePoint[] = [
      { r: 0, y: halfHeight, nr: 0, ny: 1 },
      { r: top, y: halfHeight, nr: 0, ny: 1 },
      { r: top, y: halfHeight, nr: 1, ny: lean },
      { r: radius, y: -halfHeight, nr: 1, ny: lean },
      { r: radius, y: -halfHeight, nr: 0, ny: -1 },
      { r: 0, y: -halfHeight, nr: 0, ny: -1 },
    ];
    this.#revolve(profile, sidesFor(radius));
  }

  #addArc(arc: Arc): void {
    const { inner, outer, halfAngle, halfHeight } = arc;
    const spokes = spokesOf(arc);
    const around = (radius: number, facing: 1 | -1): RimPoint[] =>
      spokes.map(({ angle, share }) => {
        const [x, z] = [Math.sin(angle), -Math.cos(angle)];
        const reach = radius * share;
        return { x: reach * x, z: reach * z, nx: facing * x, nz: facing * z };
      });
    const [outside, inside] = [around(outer, 1), around(inner, -1)];
    this.#wall(outside, halfHeight, 1);
    if (inner > 0) this.#wall(inside, halfHeight, 1);
    if (halfAngle < Math.PI) {
      for (const side of [-1, 1]) {
        const facing = { nx: side * Math.cos(halfAngle), nz: Math.sin(halfAngle) };
        const end = [inside, outside].map((rim) => rim.at(side === 1 ? -1 : 0) as RimPoint);
        this.#wall(
          end.map((corner) => ({ ...corner, ...facing })),
          halfHeight,
          1,
        );
      }
    }
    const count = spokes.length;
    const strip = spokes.slice(1).flatMap((_, i): Corners[] => [
      [i, i + 1, count + i],
      [i + 1, count + i + 1, count + i],
    ]);
    this.#caps([...outside, ...inside], strip, halfHeight, 1);
  }

  #addPrism({ loops, halfHeight, taper = 1 }: Prism): void {
    for (const loop of loops) {
      const isOuter = loop === loops[0];
      const isRightOutward = signedArea(loop) > 0 === isOuter;
      loop.forEach((from, i) => {
        const to = loop[(i + 1) % loop.length] as Point;
        this.#wall(flatEdge(from, to, isRightOutward), halfHeight, taper);
      });
    }
    const flat = loops.map((loop) => loop.map(({ x, z }) => new Vector2(x, z)));
    const [outline = [], ...holes] = flat;
    const triangles = ShapeUtils.triangulateShape(outline, holes) as unknown as Corners[];
    this.#caps(loops.flat(), triangles, halfHeight, taper);
  }

  /** Raises a rim into a solid with a flat top and bottom, fanned out from its middle. */
  #extrude(runs: readonly RimPoint[][], halfHeight: number, taper: number): void {
    for (const run of runs) this.#wall(run, halfHeight, taper);
    const rim = runs.flat();
    const fan = rim.map((_, i): Corners => [0, i + 1, ((i + 1) % rim.length) + 1]);
    this.#caps([{ x: 0, z: 0 }, ...rim], fan, halfHeight, taper);
  }

  #wall(run: readonly RimPoint[], halfHeight: number, taper: number): void {
    const first = this.#corners;
    const lean = (1 - taper) / (2 * halfHeight);
    for (const { x, z, nx, nz, isHollow } of run) {
      const up = lean * (x * nx + z * nz);
      const length = isHollow ? SMOOTH / 2 : SMOOTH;
      this.#corner(x, -halfHeight, z, nx, up, nz, length);
      this.#corner(x * taper, halfHeight, z * taper, nx, up, nz, length);
    }
    const [a, b] = run;
    if (!a || !b) return;
    const isClockwise = (b.x - a.x) * a.nz > (b.z - a.z) * a.nx;
    for (let i = 0; i < run.length - 1; i++) {
      const [low, high] = [first + 2 * i, first + 2 * i + 1];
      this.#quad(low, low + 2, high + 2, high, isClockwise);
    }
  }

  /** Covers the top and bottom of an outline with the same triangles. */
  #caps(
    points: readonly Point[],
    triangles: readonly Corners[],
    halfHeight: number,
    taper: number,
  ): void {
    for (const side of [-1, 1]) {
      const first = this.#corners;
      const scale = side === 1 ? taper : 1;
      for (const { x, z } of points)
        this.#corner(x * scale, side * halfHeight, z * scale, 0, side, 0);
      for (const [a, b, c] of triangles) {
        const [p, q, r] = [points[a] as Point, points[b] as Point, points[c] as Point];
        const facesUp = (q.z - p.z) * (r.x - p.x) > (q.x - p.x) * (r.z - p.z);
        if (facesUp === (side === 1)) this.#triangle(first + a, first + b, first + c);
        else this.#triangle(first + a, first + c, first + b);
      }
    }
  }

  /** Spins a profile about the upright axis. */
  #revolve(profile: readonly ProfilePoint[], sides: number): void {
    const first = this.#corners;
    const circle = unitCircle(sides);
    for (const { r, y, nr, ny } of profile) {
      for (const { x, z } of circle) this.#corner(r * x, y, r * z, nr * x, ny, nr * z);
    }
    for (let ring = 0; ring < profile.length - 1; ring++) {
      const a = profile[ring] as ProfilePoint;
      const b = profile[ring + 1] as ProfilePoint;
      if (a.r === b.r && a.y === b.y) continue;
      const isClockwise = (b.y - a.y) * (a.nr + b.nr) > (b.r - a.r) * (a.ny + b.ny);
      for (let i = 0; i < sides; i++) {
        const next = (i + 1) % sides;
        const [near, far] = [first + ring * sides, first + (ring + 1) * sides];
        if (a.r === 0) {
          this.#side(near + i, far + i, far + next, isClockwise);
        } else if (b.r === 0) {
          this.#side(near + i, far + i, near + next, isClockwise);
        } else {
          this.#quad(near + i, far + i, far + next, near + next, isClockwise);
        }
      }
    }
  }

  #quad(a: number, b: number, c: number, d: number, isClockwise: boolean): void {
    this.#side(a, b, c, isClockwise);
    this.#side(a, c, d, isClockwise);
  }

  #side(a: number, b: number, c: number, isClockwise: boolean): void {
    if (isClockwise) this.#triangle(a, b, c);
    else this.#triangle(a, c, b);
  }

  #triangle(a: number, b: number, c: number): void {
    if (this.#indexCount + 3 > this.#indices.length) this.#indices = grown(this.#indices);
    this.#indices[this.#indexCount++] = a;
    this.#indices[this.#indexCount++] = b;
    this.#indices[this.#indexCount++] = c;
  }

  /** Where a corner is, and which way it faces, before the solid is turned and put in its place. */
  #corner(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    length = SMOOTH,
  ): void {
    if (this.#corners === this.#pieces.length) {
      this.#positions = grown(this.#positions);
      this.#normals = grown(this.#normals);
      this.#pieces = grown(this.#pieces);
    }
    const { cosYaw, sinYaw, cosPitch, sinPitch } = this.#turn;
    const { center } = this.#solid;
    const at = 3 * this.#corners;
    const facing = 4 * this.#corners;
    const tipped = sinPitch * y + cosPitch * z;
    this.#positions[at] = center.x + cosYaw * x + sinYaw * tipped;
    this.#positions[at + 1] = center.y + cosPitch * y - sinPitch * z;
    this.#positions[at + 2] = center.z + cosYaw * tipped - sinYaw * x;
    const unit = length / Math.sqrt(nx * nx + ny * ny + nz * nz);
    const tippedNormal = sinPitch * ny + cosPitch * nz;
    this.#normals[facing] = Math.round(unit * (cosYaw * nx + sinYaw * tippedNormal));
    this.#normals[facing + 1] = Math.round(unit * (cosPitch * ny - sinPitch * nz));
    this.#normals[facing + 2] = Math.round(unit * (cosYaw * tippedNormal - sinYaw * nx));
    this.#pieces[this.#corners++] = this.#piece;
  }
}

function grown<T extends Float32Array | Int8Array | Uint16Array | Uint32Array>(full: T): T {
  const roomier = new (full.constructor as new (length: number) => T)(2 * full.length);
  roomier.set(full);
  return roomier;
}

function flatEdge(from: Point, to: Point, isRightOutward: boolean): RimPoint[] {
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  const outward = (isRightOutward ? 1 : -1) / length;
  const facing = { nx: (to.z - from.z) * outward, nz: (from.x - to.x) * outward };
  return [
    { ...from, ...facing },
    { ...to, ...facing },
  ];
}

/** Alternates the hollows of the flutes with the narrow bands left between them. */
function flutedRim(radius: number, flutes: number): RimPoint[][] {
  const { cut, at } = fluteCutter(radius, flutes);
  const spacing = (2 * Math.PI) / flutes;
  /** Half the angle that a flute takes up, seen from the middle of the column. */
  const reach = Math.acos((radius ** 2 + at ** 2 - cut ** 2) / (2 * radius * at));
  /** The same seen from the middle of the circle that cut it. */
  const swing = Math.asin((radius * Math.sin(reach)) / cut);
  return Array.from({ length: flutes }, (_, i): RimPoint[][] => {
    const middle = i * spacing;
    const [cx, cz] = [at * Math.cos(middle), at * Math.sin(middle)];
    const hollow = steps(-swing, swing, FLUTE_FACETS).map((angle) => {
      const x = cx - cut * Math.cos(middle + angle);
      const z = cz - cut * Math.sin(middle + angle);
      const fromMiddle = Math.hypot(x, z);
      return { x, z, nx: x / fromMiddle, nz: z / fromMiddle, isHollow: true };
    });
    const band = [reach, spacing - reach].map((angle) => {
      const [nx, nz] = [Math.cos(middle + angle), Math.sin(middle + angle)];
      return { x: radius * nx, z: radius * nz, nx, nz };
    });
    // Seen from the cutter's middle, the far side is the one that comes first.
    return [hollow.reverse(), band];
  }).flat();
}

function ballProfile(radius: number): ProfilePoint[] {
  const sides = Math.ceil(sidesFor(radius) / 2);
  return steps(0, Math.PI, sides).map((angle, i) => {
    const [nr, ny] = [i === sides ? 0 : Math.sin(angle), Math.cos(angle)];
    return { r: radius * nr, y: radius * ny, nr, ny };
  });
}

/** Over the outside from the top, around the rim, and back up the inside. */
function shellProfile({ radius, halfThickness, halfAngle, isFilled }: Shell): ProfilePoint[] {
  const angles = steps(0, halfAngle, sidesForPart(radius, halfAngle));
  const over = (facing: 1 | -1): ProfilePoint[] =>
    angles.map((angle) => {
      const [out, up] = [Math.sin(angle), Math.cos(angle)];
      const r = radius + facing * halfThickness;
      return { r: r * out, y: r * up, nr: facing * out, ny: facing * up };
    });
  const [rimR, rimY] = [radius * Math.sin(halfAngle), radius * Math.cos(halfAngle)];
  const rim = steps(halfAngle, halfAngle + Math.PI, RIM_FACETS).map((angle) => {
    const [nr, ny] = [Math.sin(angle), Math.cos(angle)];
    return { r: rimR + halfThickness * nr, y: rimY + halfThickness * ny, nr, ny };
  });
  if (isFilled) {
    const base = [rimR - halfThickness, 0].map((r) => ({ r, y: 0, nr: 0, ny: -1 }));
    return [...over(1), ...rim.slice(1), ...base];
  }
  return [...over(1), ...rim.slice(1, -1), ...over(-1).reverse()];
}

type Axes = Readonly<{ x: number; y: number; z: number }>;
type BoxCorner = Readonly<{ at: Axes; facing: Axes }>;

/** Every corner of a box three times over, once for each of the faces that meet there. */
const BOX_CORNERS: readonly BoxCorner[] = [-1, 1].flatMap((x) =>
  [-1, 1].flatMap((y) =>
    [-1, 1].flatMap((z): BoxCorner[] => [
      { at: { x, y, z }, facing: { x, y: 0, z: 0 } },
      { at: { x, y, z }, facing: { x: 0, y, z: 0 } },
      { at: { x, y, z }, facing: { x: 0, y: 0, z } },
    ]),
  ),
);

/** Any three or four corners of a box that lie on one side of it, as triangles facing outward. */
function outwardTriangles(corners: readonly number[]): Corners[] {
  // On a cube whose faces have been pulled apart, no two corners are in the same place.
  const spots = corners.map((i) => {
    const { at, facing } = BOX_CORNERS[i] as BoxCorner;
    return { x: at.x + facing.x, y: at.y + facing.y, z: at.z + facing.z };
  });
  const [a, b, c] = spots as [Axes, Axes, Axes];
  const [u, v] = [subtract(b, a), subtract(c, a)];
  const facing =
    (u.y * v.z - u.z * v.y) * a.x + (u.z * v.x - u.x * v.z) * a.y + (u.x * v.y - u.y * v.x) * a.z;
  const [i, j, k, l] = facing > 0 ? corners : [...corners].reverse();
  const first: Corners = [i as number, j as number, k as number];
  return l === undefined ? [first] : [first, [i as number, k as number, l]];
}
const subtract = (a: Axes, b: Axes): Axes => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/** Index in BOX_CORNERS of a corner (signs of x, y and z) as part of the face across an axis. */
const cornerAt = (signs: readonly [number, number, number], axis: number): number =>
  3 * signs.reduce((sum, sign) => 2 * sum + (sign > 0 ? 1 : 0), 0) + axis;

const AXES = [0, 1, 2] as const;
/** Signs with two chosen axes set, and the third taking each value in turn. */
const withSigns = (
  set: readonly (readonly [axis: number, sign: number])[],
): [number, number, number] => {
  const signs: [number, number, number] = [0, 0, 0];
  for (const [axis, sign] of set) signs[axis] = sign;
  return signs;
};

const PLAIN_BOX: readonly Corners[] = AXES.flatMap((axis) => {
  const [u, v] = AXES.filter((other) => other !== axis) as [number, number];
  return [-1, 1].flatMap((side) => {
    const corner = (a: number, b: number): number =>
      cornerAt(
        withSigns([
          [axis, side],
          [u, a],
          [v, b],
        ]),
        axis,
      );
    return outwardTriangles([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]);
  });
});

/** The faces, plus a strip along each edge and a triangle at each corner to join them. */
const BEVELLED_BOX: readonly Corners[] = [
  ...PLAIN_BOX,
  ...AXES.flatMap((along) => {
    const [u, v] = AXES.filter((other) => other !== along) as [number, number];
    return [-1, 1].flatMap((a) =>
      [-1, 1].flatMap((b) => {
        const corner = (end: number, face: number): number =>
          cornerAt(
            withSigns([
              [along, end],
              [u, a],
              [v, b],
            ]),
            face,
          );
        return outwardTriangles([corner(-1, u), corner(1, u), corner(1, v), corner(-1, v)]);
      }),
    );
  }),
  ...[-1, 1].flatMap((x) =>
    [-1, 1].flatMap((y) =>
      [-1, 1].flatMap((z) => outwardTriangles(AXES.map((axis) => cornerAt([x, y, z], axis)))),
    ),
  ),
];
