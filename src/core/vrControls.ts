/** What to do in VR, and how, in the order a new player needs it. */
export const VR_CONTROLS: readonly (readonly [action: string, control: string])[] = [
  ['Paint', 'Trigger'],
  ['Walk', 'Left stick, clicked in to run'],
  ['Turn', 'Right stick'],
  ['Climb', 'Grip anything, and pull'],
  ['Leap', 'Let go mid-pull'],
  ['Jump', 'A or X'],
  ['Glide', 'Arms out as you fall'],
  ['Steer', 'Dip a hand'],
];
