import { describe, expect, test } from 'bun:test';

import {
  intersectScissorRects,
  projectCloudScissor,
  unionScissorRects,
  type CloudScissorProjection,
} from './scissor';

const centeredProjection: CloudScissorProjection = {
  resolution: [1000, 500],
  cameraPosition: [0, 0, 3],
  cameraForward: [0, 0, -1],
  cameraRight: [1, 0, 0],
  cameraUp: [0, 1, 0],
  fov: Math.PI / 2,
  sceneOffset: [0, 0, 0],
  volumeBounds: [1, 1, 1],
  marginPixels: 0,
};

describe('cloud scissor projection', () => {
  test('includes every horizontal and vertical animation extreme', () => {
    expect(projectCloudScissor(centeredProjection)).toEqual({
      x: 375,
      y: 124,
      width: 250,
      height: 251,
    });

    expect(
      projectCloudScissor({
        ...centeredProjection,
        motionEnvelope: [0.2, 0.1],
      }),
    ).toEqual({
      x: 350,
      y: 112,
      width: 300,
      height: 276,
    });
  });

  test('skips a cloud whose conservative bounds are fully offscreen', () => {
    const scissor = projectCloudScissor({
      ...centeredProjection,
      sceneOffset: [10, 0, 0],
    });
    expect(scissor.width).toBe(0);
  });

  test('falls back to the full target when a bound reaches behind the camera', () => {
    expect(
      projectCloudScissor({
        ...centeredProjection,
        cameraPosition: [0, 0, 0],
      }),
    ).toEqual({ x: 0, y: 0, width: 1000, height: 500 });
  });
});

describe('scissor union', () => {
  test('combines cloud and effect bounds while ignoring empty rectangles', () => {
    expect(
      unionScissorRects(
        { x: 40, y: 30, width: 100, height: 80 },
        { x: 100, y: 50, width: 120, height: 100 },
      ),
    ).toEqual({ x: 40, y: 30, width: 180, height: 120 });

    expect(
      unionScissorRects(
        { x: 900, y: 0, width: 0, height: 100 },
        { x: 100, y: 50, width: 120, height: 100 },
      ),
    ).toEqual({ x: 100, y: 50, width: 120, height: 100 });
  });
});

describe('scissor intersection', () => {
  test('keeps the part of a cloud inside a region and is empty when they do not meet', () => {
    const cloud = { x: 40, y: 30, width: 100, height: 80 };

    expect(intersectScissorRects(cloud, { x: 100, y: 0, width: 400, height: 500 })).toEqual({
      x: 100,
      y: 30,
      width: 40,
      height: 80,
    });

    // A negative size would be rejected as a scissor rectangle
    expect(intersectScissorRects(cloud, { x: 500, y: 0, width: 500, height: 500 }).width).toBe(0);
  });
});
