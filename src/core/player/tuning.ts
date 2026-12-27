/** Every number that shapes how movement feels. Metres, seconds, radians. */

export const GRAVITY = 9.8;
export const TERMINAL_SPEED = 35;

export const WALK_SPEED = 3.5;
export const RUN_SPEED = 6.5;
export const AIR_ACCELERATION = 6;
export const JUMP_SPEED = 4.2;
export const SNAP_TURN = Math.PI / 6;

/** Obstacles up to this height are stepped onto without climbing. */
export const STEP_HEIGHT = 0.35;
/** How fast the body rises onto a step or a ledge it has climbed over. */
export const RISE_SPEED = 4;
export const BODY_RADIUS = 0.25;

/** How close a hand must be to a surface to grip it. */
export const GRAB_REACH = 0.15;
/** Caps the throw you get from letting go mid-pull. */
export const MAX_FLING_SPEED = 5;

export const GLIDE_SPEED = 9;
export const GLIDE_SINK = 1.8;
export const GLIDE_ACCELERATION = 9;
/** Horizontal metres travelled per metre of height lost. */
export const GLIDE_RATIO = GLIDE_SPEED / GLIDE_SINK;
