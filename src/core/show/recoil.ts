import { AT_REST, kick, type Spring, type Springiness, stepSpring } from '../spring.ts';

/** How far the gun has been knocked back: 0 at rest, about 1 just after a shot. Only for show. */
export type Recoil = Spring;

export const NO_RECOIL: Recoil = AT_REST;

const SNAP: Springiness = { rate: 34, damping: 0.8 };
/** Held triggers must not add up to more than this. */
const MOST = 1.3;

export const recoilFrom = (recoil: Recoil): Recoil =>
  kick({ value: Math.min(recoil.value, MOST - 1), speed: 0 }, 1, SNAP);

export const stepRecoil = (recoil: Recoil, dt: number): Recoil => stepSpring(recoil, 0, SNAP, dt);
