/** Plain-data vector and quaternion maths. Y is up, -Z is forward, units are metres. */

export type Vec3 = Readonly<{ x: number; y: number; z: number }>;
export type Quat = Readonly<{ x: number; y: number; z: number; w: number }>;

export const ZERO: Vec3 = { x: 0, y: 0, z: 0 };
export const UP: Vec3 = { x: 0, y: 1, z: 0 };
export const FORWARD: Vec3 = { x: 0, y: 0, z: -1 };
export const IDENTITY: Quat = { x: 0, y: 0, z: 0, w: 1 };

export const vec3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const add = (a: Vec3, b: Vec3): Vec3 => vec3(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a: Vec3, b: Vec3): Vec3 => vec3(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a: Vec3, s: number): Vec3 => vec3(a.x * s, a.y * s, a.z * s);
export const addScaled = (a: Vec3, b: Vec3, s: number): Vec3 =>
  vec3(a.x + b.x * s, a.y + b.y * s, a.z + b.z * s);
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: Vec3, b: Vec3): Vec3 =>
  vec3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const length = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
export const distanceBetween = (a: Vec3, b: Vec3): number => length(sub(a, b));
export const horizontal = (a: Vec3): Vec3 => vec3(a.x, 0, a.z);
export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => add(scale(a, 1 - t), scale(b, t));

/** Returns `fallback` for vectors too short to have a direction. */
export const normalize = (a: Vec3, fallback: Vec3 = ZERO): Vec3 => {
  const len = length(a);
  return len < 1e-9 ? fallback : scale(a, 1 / len);
};

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Eases from 0 to 1 as `value` goes from `start` to `end`. */
export const smoothstep = (start: number, end: number, value: number): number => {
  const t = clamp((value - start) / (end - start), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Steps `value` toward `target` by at most `maxStep`. */
export const approach = (value: number, target: number, maxStep: number): number =>
  value + clamp(target - value, -maxStep, maxStep);

export const approachVec = (value: Vec3, target: Vec3, maxStep: number): Vec3 => {
  const delta = sub(target, value);
  const dist = length(delta);
  return dist <= maxStep ? target : addScaled(value, delta, maxStep / dist);
};

export const rotateY = (v: Vec3, yaw: number): Vec3 => {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
};

export const multiply = (a: Quat, b: Quat): Quat => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
});

export const rotate = (q: Quat, v: Vec3): Vec3 => {
  const u = vec3(q.x, q.y, q.z);
  const t = scale(cross(u, v), 2);
  return add(addScaled(v, t, q.w), cross(u, t));
};

export const pitchBy = (angle: number): Quat => ({
  x: Math.sin(angle / 2),
  y: 0,
  z: 0,
  w: Math.cos(angle / 2),
});
export const yawBy = (angle: number): Quat => ({
  x: 0,
  y: Math.sin(angle / 2),
  z: 0,
  w: Math.cos(angle / 2),
});
/** Positive roll leans left. */
export const rollBy = (angle: number): Quat => ({
  x: 0,
  y: 0,
  z: Math.sin(angle / 2),
  w: Math.cos(angle / 2),
});

/** Positive yaw turns left; positive pitch looks up. */
export const fromYawPitch = (yaw: number, pitch: number): Quat =>
  multiply(yawBy(yaw), pitchBy(pitch));

export const conjugate = ({ x, y, z, w }: Quat): Quat => ({ x: -x, y: -y, z: -z, w });

/** Normalised linear blend, taking the shorter way round. */
export function blendQuat(a: Quat, b: Quat, t: number): Quat {
  const sign = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  const mix = (p: number, q: number): number => p * (1 - t) * sign + q * t;
  const q = { x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z), w: mix(a.w, b.w) };
  const size = Math.hypot(q.x, q.y, q.z, q.w);
  return { x: q.x / size, y: q.y / size, z: q.z / size, w: q.w / size };
}

/** The orientation that points forward along `forward` (a unit vector), with its top toward `up`. */
export function facing(forward: Vec3, up: Vec3): Quat {
  const yaw = Math.atan2(-forward.x, -forward.z);
  const level = fromYawPitch(yaw, Math.asin(clamp(forward.y, -1, 1)));
  const top = rotate(conjugate(level), up);
  return multiply(level, rollBy(Math.atan2(-top.x, top.y)));
}

/** The compass heading an orientation faces, ignoring pitch and roll. */
export const yawOf = (q: Quat): number => {
  const f = rotate(q, FORWARD);
  if (Math.hypot(f.x, f.z) > 0.1) return Math.atan2(-f.x, -f.z);
  // Looking straight up or down: the top of the head still says which way we face.
  const top = rotate(q, scale(UP, -Math.sign(f.y)));
  return Math.atan2(-top.x, -top.z);
};
