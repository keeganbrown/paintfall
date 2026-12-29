/** Every number that shapes how movement feels. Metres, seconds, radians. */

export const GRAVITY = 9.8;
export const TERMINAL_SPEED = 35;

export const WALK_SPEED = 3.5;
export const RUN_SPEED = 6.5;
export const AIR_ACCELERATION = 6;
export const JUMP_SPEED = 4.2;
export const SNAP_TURN = Math.PI / 6;

/** Obstacles up to this height, and a little more, are stepped onto without climbing: about waist high. */
export const STEP_HEIGHT = 0.8;
/** How fast the body rises onto a step or a ledge it has climbed over. */
export const RISE_SPEED = 4;
export const BODY_RADIUS = 0.25;

/** How close a hand must be to a surface to grip it. */
export const GRAB_REACH = 0.15;
/** Letting go mid-pull throws the player this many times faster than they were pulling. */
export const FLING_BOOST = 1.5;
/** Caps that throw. Enough to rise about 3 m. */
export const MAX_FLING_SPEED = 7.5;

/** Twice as fast as running, so that climbing up to glide is always worth it. */
export const GLIDE_SPEED = 13;
export const GLIDE_SINK = 1.8;
export const GLIDE_ACCELERATION = 13;
/** How quickly wings that open in the middle of a throw take the player off its course, and onto theirs. */
export const TAKEOVER_ACCELERATION = 40;
/** Horizontal metres travelled per metre of height lost. */
export const GLIDE_RATIO = GLIDE_SPEED / GLIDE_SINK;
