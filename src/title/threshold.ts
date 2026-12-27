import { prefersReducedMotion } from '../render/motionPreference.ts';
import type { Box } from './wordmark.ts';

/** Quick to close. The game opens in the same ink, and lifts it in its own time. */
const CLOSE_MS = 260;
const HANDOVER_MS = 120;

/**
 * Goes through the title's door: its ink spreads until it covers the page. `onClosed` is called then,
 * to put the game behind it.
 */
export async function crossThreshold(
  ink: HTMLElement,
  door: Box,
  onClosed: () => void,
): Promise<void> {
  const { innerWidth, innerHeight } = window;
  const doorway = `inset(${door.y}px ${innerWidth - door.x - door.width}px ${
    innerHeight - door.y - door.height
  }px ${door.x}px)`;
  const closing: Keyframe[] = prefersReducedMotion
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [{ clipPath: doorway }, { clipPath: 'inset(0px 0px 0px 0px)' }];
  ink.style.visibility = 'visible';
  await ink.animate(closing, { duration: CLOSE_MS, easing: 'cubic-bezier(0.6, 0, 0.9, 0.6)' })
    .finished;
  onClosed();
  await ink.animate([{ opacity: 1 }, { opacity: 1 }], HANDOVER_MS).finished;
  ink.style.visibility = '';
}
