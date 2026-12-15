import type { CloudKind, HeroAnimationPreset, Vec2, Vec3 } from './types';

// Conservative CPU bounds mirror cloud/common.wgsl and each profile_volume_scale()
export const CLOUD_AABB_SCALE: Vec3 = [0.8, 0.55, 1];

export const CLOUD_PROFILE_SCALE: Readonly<Record<CloudKind, Vec3>> = {
  calm: [1.42, 1.4, 1.14],
  storm: [1.08, 1.28, 1.1],
};

// Keep these envelopes synchronized with scene_offset() in cloud/common.wgsl
export const cloudMotionEnvelope = (animation: HeroAnimationPreset, motionScale: number): Vec2 => {
  const strength = Math.abs(animation.windStrength * animation.motionScale * motionScale);

  return [strength * 0.03, strength * 0.008];
};

export interface CloudScissorProjection {
  resolution: Vec2;
  cameraPosition: Vec3;
  cameraForward: Vec3;
  cameraRight: Vec3;
  cameraUp: Vec3;
  fov: number;
  sceneOffset: Vec3;
  volumeBounds: Vec3;
  motionEnvelope?: Vec2;
  marginPixels?: number;
}

export interface CloudScissorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const unionScissorRects = (
  first: CloudScissorRect,
  second: CloudScissorRect,
): CloudScissorRect => {
  // Empty effect bounds should not expand an otherwise valid cloud rectangle
  if (first.width <= 0 || first.height <= 0) return second;
  if (second.width <= 0 || second.height <= 0) return first;

  const x = Math.min(first.x, second.x);
  const y = Math.min(first.y, second.y);
  const right = Math.max(first.x + first.width, second.x + second.width);
  const bottom = Math.max(first.y + first.height, second.y + second.height);

  return { x, y, width: right - x, height: bottom - y };
};

export const intersectScissorRects = (
  first: CloudScissorRect,
  second: CloudScissorRect,
): CloudScissorRect => {
  const x = Math.max(first.x, second.x);
  const y = Math.max(first.y, second.y);
  const right = Math.min(first.x + first.width, second.x + second.width);
  const bottom = Math.min(first.y + first.height, second.y + second.height);

  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
};

const dot = (first: Vec3, second: Vec3) =>
  first[0] * second[0] + first[1] * second[1] + first[2] * second[2];

const fullRect = ([width, height]: Vec2): CloudScissorRect => ({
  x: 0,
  y: 0,
  width,
  height,
});

// Projects every vertex of the axis-aligned bounding box (AABB) and its drift envelope, keeping cloud sampling inside their convex hull
export const projectCloudScissor = ({
  resolution,
  cameraPosition,
  cameraForward,
  cameraRight,
  cameraUp,
  fov,
  sceneOffset,
  volumeBounds,
  motionEnvelope = [0, 0],
  marginPixels = 6,
}: CloudScissorProjection): CloudScissorRect => {
  const [width, height] = resolution;
  const aspect = width / height;
  const tangent = Math.tan(fov / 2);
  let minimumX = Number.POSITIVE_INFINITY;
  let maximumX = Number.NEGATIVE_INFINITY;
  let minimumY = Number.POSITIVE_INFINITY;
  let maximumY = Number.NEGATIVE_INFINITY;

  for (const horizontalMotion of [-motionEnvelope[0], motionEnvelope[0]]) {
    for (const verticalMotion of [-motionEnvelope[1], motionEnvelope[1]]) {
      for (const xSign of [-1, 1]) {
        for (const ySign of [-1, 1]) {
          for (const zSign of [-1, 1]) {
            const relative: Vec3 = [
              sceneOffset[0] +
                cameraRight[0] * horizontalMotion +
                cameraUp[0] * verticalMotion +
                volumeBounds[0] * xSign -
                cameraPosition[0],
              sceneOffset[1] +
                cameraRight[1] * horizontalMotion +
                cameraUp[1] * verticalMotion +
                volumeBounds[1] * ySign -
                cameraPosition[1],
              sceneOffset[2] +
                cameraRight[2] * horizontalMotion +
                cameraUp[2] * verticalMotion +
                volumeBounds[2] * zSign -
                cameraPosition[2],
            ];

            const depth = dot(relative, cameraForward);

            // A corner behind the camera makes finite projected bounds unsafe, so disable clipping
            if (depth <= 0.0001) return fullRect(resolution);

            const projectedX = dot(relative, cameraRight) / (depth * tangent * aspect);
            const projectedY = dot(relative, cameraUp) / (depth * tangent);

            minimumX = Math.min(minimumX, projectedX);
            maximumX = Math.max(maximumX, projectedX);
            minimumY = Math.min(minimumY, projectedY);
            maximumY = Math.max(maximumY, projectedY);
          }
        }
      }
    }
  }

  // Convert NDC into top-left pixel coordinates and pad for interpolation and rounding error
  const left = Math.max(0, Math.floor((minimumX * 0.5 + 0.5) * width) - marginPixels);
  const right = Math.min(width, Math.ceil((maximumX * 0.5 + 0.5) * width) + marginPixels);
  const top = Math.max(0, Math.floor((0.5 - maximumY * 0.5) * height) - marginPixels);
  const bottom = Math.min(height, Math.ceil((0.5 - minimumY * 0.5) * height) + marginPixels);

  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
};
