import { describe, expect, test } from 'bun:test';
import { buildHeroScenePlan, resolveHeroSeedPlan } from './build-scenes';
import { placeStorm } from './layout';
import { HOME_STORM_PRESET } from './presets';
import type { HeroFrame } from './types';

const { layout, camera } = HOME_STORM_PRESET;
const plan = buildHeroScenePlan(
  HOME_STORM_PRESET,
  resolveHeroSeedPlan(HOME_STORM_PRESET, 0.371, () => 0),
);
const storm = plan.scenes.find(({ lightning }) => lightning)!;

const frame = (aspect: number, right: number): HeroFrame => ({
  aspect,
  copy: { ...layout.fallbackCopy, right },
});

const place = (aspect: number, right: number) =>
  placeStorm(storm, layout, camera.distance, frame(aspect, right));

describe('storm placement', () => {
  test('rests at its authored position while the copy leaves it room', () => {
    for (const aspect of [1.9, 2.5, 3.7]) {
      expect(place(aspect, -0.175)).toMatchObject({ screenX: layout.stormScreenX, scale: 1 });
    }
  });

  test('moves right at full size to keep its gap from wider copy', () => {
    const placement = place(1.95, 0.12);

    expect(placement.scale).toBe(1);
    expect(placement.screenX).toBeGreaterThan(layout.stormScreenX);
    expect(placement.screenX).toBeLessThan(layout.stormMaximumScreenX);
    expect(placement.leadingEdge).toBeCloseTo(0.12 + layout.stormCopyGap, 6);
  });

  test('shrinks toward the right edge once it cannot move further, down to its minimum scale', () => {
    const placement = place(1.6, 0.3);

    expect(placement.screenX).toBe(layout.stormMaximumScreenX);
    expect(placement.scale).toBeLessThan(1);
    expect(placement.scale).toBeGreaterThan(layout.stormMinimumScale);
    expect(placement.leadingEdge).toBeCloseTo(0.3 + layout.stormCopyGap, 6);

    expect(place(1.1, 0.6)).toMatchObject({
      screenX: layout.stormMaximumScreenX,
      scale: layout.stormMinimumScale,
    });
  });
});
