import { add, rotateY, sub, type Vec3, vec3 } from '../math.ts';

/** The building blocks of the world. Each has an exact signed distance function. */
export type Box = Readonly<{ kind: 'box'; center: Vec3; half: Vec3; yaw: number }>;
export type Cylinder = Readonly<{
  kind: 'cylinder';
  center: Vec3;
  radius: number;
  halfHeight: number;
}>;
export type Sphere = Readonly<{ kind: 'sphere'; center: Vec3; radius: number }>;
export type Solid = Box | Cylinder | Sphere;

export type Bounds = Readonly<{ min: Vec3; max: Vec3 }>;

/** Distance from `p` to the solid's surface; negative inside. */
export function solidDistance(solid: Solid, p: Vec3): number {
  const local = sub(p, solid.center);
  switch (solid.kind) {
    case 'box': {
      const q = rotateY(local, -solid.yaw);
      const dx = Math.abs(q.x) - solid.half.x;
      const dy = Math.abs(q.y) - solid.half.y;
      const dz = Math.abs(q.z) - solid.half.z;
      const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0));
      return outside + Math.min(Math.max(dx, dy, dz), 0);
    }
    case 'cylinder': {
      const dr = Math.hypot(local.x, local.z) - solid.radius;
      const dy = Math.abs(local.y) - solid.halfHeight;
      return Math.hypot(Math.max(dr, 0), Math.max(dy, 0)) + Math.min(Math.max(dr, dy), 0);
    }
    case 'sphere':
      return Math.hypot(local.x, local.y, local.z) - solid.radius;
  }
}

export const moveSolid = (solid: Solid, by: Vec3): Solid => ({
  ...solid,
  center: add(solid.center, by),
});

/** Height of the solid's upper surface at (x, z), or null if it does not reach there. */
export function solidTop(solid: Solid, x: number, z: number): number | null {
  const half = halfHeightAt(solid, x, z);
  return half === null ? null : solid.center.y + half;
}

/** Height of the solid's underside at (x, z), or null if it does not reach there. */
export function solidBottom(solid: Solid, x: number, z: number): number | null {
  const half = halfHeightAt(solid, x, z);
  return half === null ? null : solid.center.y - half;
}

function halfHeightAt(solid: Solid, x: number, z: number): number | null {
  const local = vec3(x - solid.center.x, 0, z - solid.center.z);
  switch (solid.kind) {
    case 'box': {
      const { x: across, z: along } = rotateY(local, -solid.yaw);
      const isWithin = Math.abs(across) <= solid.half.x && Math.abs(along) <= solid.half.z;
      return isWithin ? solid.half.y : null;
    }
    case 'cylinder':
      return Math.hypot(local.x, local.z) <= solid.radius ? solid.halfHeight : null;
    case 'sphere': {
      const squared = solid.radius ** 2 - local.x ** 2 - local.z ** 2;
      return squared >= 0 ? Math.sqrt(squared) : null;
    }
  }
}

export function solidBounds(solid: Solid): Bounds {
  const extent = halfExtent(solid);
  const c = solid.center;
  return {
    min: sub(c, extent),
    max: vec3(c.x + extent.x, c.y + extent.y, c.z + extent.z),
  };
}

function halfExtent(solid: Solid): Vec3 {
  switch (solid.kind) {
    case 'box': {
      const c = Math.abs(Math.cos(solid.yaw));
      const s = Math.abs(Math.sin(solid.yaw));
      const { x, y, z } = solid.half;
      return vec3(c * x + s * z, y, s * x + c * z);
    }
    case 'cylinder':
      return vec3(solid.radius, solid.halfHeight, solid.radius);
    case 'sphere':
      return vec3(solid.radius, solid.radius, solid.radius);
  }
}

export function mergeBounds(all: readonly Bounds[]): Bounds {
  const pick = (f: (b: Bounds) => number, agg: (...n: number[]) => number): number =>
    all.reduce((acc, b) => agg(acc, f(b)), f(all[0] as Bounds));
  return {
    min: vec3(
      pick((b) => b.min.x, Math.min),
      pick((b) => b.min.y, Math.min),
      pick((b) => b.min.z, Math.min),
    ),
    max: vec3(
      pick((b) => b.max.x, Math.max),
      pick((b) => b.max.y, Math.max),
      pick((b) => b.max.z, Math.max),
    ),
  };
}
