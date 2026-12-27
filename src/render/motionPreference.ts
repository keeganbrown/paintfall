/** Whether the player has asked their device for less motion. Read once: it rarely changes mid-game. */
export const prefersReducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
