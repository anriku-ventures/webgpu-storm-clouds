import { describe, expect, test } from 'bun:test';

import {
  HISTORY_BLEND_WEIGHT,
  HISTORY_STRIPS,
  HISTORY_WARMUP_PASSES,
  createCloudHistory,
} from './cloud-history';

describe('cloud history', () => {
  test('starts from one full march, and again after a reset', () => {
    const history = createCloudHistory(2, 0.2);
    const full = { region: { x: 0, y: 0, width: 1001, height: 500 }, weight: 1, sample: 0 };

    expect(history.refreshNext(1001, 500)).toEqual(full);

    for (let frame = 0; frame < 5; frame += 1) history.refreshNext(1001, 500);

    history.reset();

    expect(history.refreshNext(1001, 500)).toEqual(full);
  });

  test('takes strips in turn, tiling the target and counting the marches of each strip', () => {
    const history = createCloudHistory(3, 0.2);

    history.refreshNext(1001, 500);

    const marches = Array.from({ length: 7 }, () => history.refreshNext(1001, 500));

    expect(marches.slice(0, 3).map(({ region }) => region)).toEqual([
      { x: 0, y: 0, width: 333, height: 500 },
      { x: 333, y: 0, width: 334, height: 500 },
      { x: 667, y: 0, width: 334, height: 500 },
    ]);
    expect(marches.map(({ region }) => region.x)).toEqual([0, 333, 667, 0, 333, 667, 0]);
    expect(marches.map(({ sample }) => sample)).toEqual([1, 1, 1, 2, 2, 2, 3]);
  });

  test('averages the first marches of a strip evenly before settling on the steady blend', () => {
    const history = createCloudHistory(2, 0.2);

    history.refreshNext(1000, 500);

    const weights = Array.from({ length: 12 }, () => history.refreshNext(1000, 500).weight);

    expect(weights.slice(0, 6)).toEqual([1 / 2, 1 / 2, 1 / 3, 1 / 3, 1 / 4, 1 / 4]);
    expect(weights.slice(6)).toEqual([0.2, 0.2, 0.2, 0.2, 0.2, 0.2]);
  });

  test('the warm-up averages full marches evenly and leaves strips at the steady blend', () => {
    const history = createCloudHistory();
    const warmup = Array.from({ length: HISTORY_WARMUP_PASSES }, () =>
      history.refreshAll(1000, 500),
    );

    expect(warmup.map(({ weight }) => weight)).toEqual(
      Array.from({ length: HISTORY_WARMUP_PASSES }, (_, pass) => 1 / (pass + 1)),
    );
    expect(history.refreshNext(1000, 500)).toEqual({
      region: { x: 0, y: 0, width: Math.floor(1000 / HISTORY_STRIPS), height: 500 },
      weight: HISTORY_BLEND_WEIGHT,
      sample: HISTORY_WARMUP_PASSES,
    });
  });
});
