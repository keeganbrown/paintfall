import type { FlatControls } from '../core/pilot/flatPilot.ts';

/** A way for a person to play without a headset. */
export interface FlatSource {
  /** Whether the player is in the game, rather than at the menu. */
  readonly isActive: boolean;
  onActiveChange: () => void;
  activate(): Promise<void>;
  readonly read: () => FlatControls;
}
