import { expect, it } from 'vitest';
import { FINGERS } from '../../src/core/show/fingers.ts';
import { lengthOf, sculptedAt } from '../../src/render/body/handBones.ts';
import { skinAt } from '../../src/render/body/handSculpt.ts';

it('hands skin over from bone to bone gradually, so that bending never folds it', () => {
  const STEP = 0.0005;
  for (const finger of FINGERS) {
    const { elements: m } = sculptedAt(finger);
    let last: ReadonlyMap<number, number> | null = null;
    for (let along = 0; along < lengthOf(finger); along += STEP) {
      const at = (row: number): number => (m[12 + row] as number) - (m[8 + row] as number) * along;
      const now = new Map(skinAt(at(0), at(1), at(2), 1).bones);
      const change = [...new Set([...now.keys(), ...(last ?? now).keys()])].reduce(
        (sum, bone) => sum + Math.abs((now.get(bone) ?? 0) - ((last ?? now).get(bone) ?? 0)),
        0,
      );
      expect(change, `${finger} at ${along}`).toBeLessThan(0.25);
      last = now;
    }
  }
});
