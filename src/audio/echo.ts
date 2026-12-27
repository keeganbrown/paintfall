/** Seconds for the echo of a vast plaster hall to die away. */
export const ECHO_SECONDS = 1.6;
/** Seconds before the first echo comes back: the nearest wall is some way off. */
const PRE_DELAY = 0.025;
/** Echoes gather over this long, rather than starting all at once. */
const GATHERING = 0.06;
/** How much treble an echo keeps when it begins and when it ends, from 0 to 1. Plaster soaks it up. */
const TREBLE = { first: 0.6, last: 0.12 };
/** Natural logarithm of a thousand: 60 decibels, by which point an echo can no longer be heard. */
const INAUDIBLE = Math.log(1000);

/** What comes back from a single loud click in the hall: noise that softens and darkens as it fades. */
export function createEcho(sampleRate: number, random: () => number): Float32Array<ArrayBuffer> {
  const echo = new Float32Array(Math.ceil(ECHO_SECONDS * sampleRate));
  const start = Math.round(PRE_DELAY * sampleRate);
  let muffled = 0;
  for (let i = start; i < echo.length; i++) {
    const t = (i - start) / sampleRate;
    const progress = t / (ECHO_SECONDS - PRE_DELAY);
    // A one-pole low-pass filter that closes as time goes on.
    const openness = TREBLE.first * (TREBLE.last / TREBLE.first) ** progress;
    muffled += openness * (random() * 2 - 1 - muffled);
    // The filter also makes things quieter, which this undoes, leaving the fade to the envelope.
    const level = muffled / Math.sqrt(openness / (2 - openness));
    const gathered = Math.min(1, t / GATHERING);
    echo[i] = level * gathered * (Math.exp(-INAUDIBLE * progress) - 0.001);
  }
  return echo;
}
