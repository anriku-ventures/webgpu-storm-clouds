import { expect, test } from 'bun:test';
import { resolveCanvasPixelRatio } from './canvas';

test('a pixel budget renders large canvases just below it', () => {
  for (const [cssWidth, cssHeight] of [
    [1920, 1011],
    [2560, 1371],
    [3840, 2091],
  ] as const) {
    const ratio = resolveCanvasPixelRatio(cssWidth, cssHeight, 2, 1, 1_250_000);
    const pixels = Math.floor(cssWidth * ratio) * Math.floor(cssHeight * ratio);

    expect(pixels).toBeLessThanOrEqual(1_250_000);
    expect(pixels).toBeGreaterThan(1_240_000);
  }
});
