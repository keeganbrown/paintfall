/** Which ways into the game the page should offer: through a headset, or here on the page. */
export type WaysIn = Readonly<{ vr: boolean; here: boolean }>;

export const HERE: WaysIn = { vr: false, here: true };
export const EITHER: WaysIn = { vr: true, here: true };
export const VR_ONLY: WaysIn = { vr: true, here: false };

/** Milliseconds that a browser may take to say whether there is a headset. */
const PATIENCE = 1000;

/**
 * Calls `offer` as soon as it is known whether there is a headset, or enough time has been spent
 * asking. If the answer comes after that, VR is added to what is on offer, as a button that somebody
 * may be reaching for should not vanish.
 */
export function findWaysIn(
  xr: Pick<XRSystem, 'isSessionSupported'> | undefined,
  offer: (ways: WaysIn) => void,
  patience = PATIENCE,
): void {
  if (!xr) {
    offer(HERE);
    return;
  }
  let isOffering = false;
  const answer = (hasHeadset: boolean): void => {
    if (!isOffering) offer(hasHeadset ? VR_ONLY : HERE);
    else if (hasHeadset) offer(EITHER);
    isOffering = true;
  };
  xr.isSessionSupported('immersive-vr').then(answer, () => answer(false));
  setTimeout(() => {
    if (!isOffering) answer(false);
  }, patience);
}
