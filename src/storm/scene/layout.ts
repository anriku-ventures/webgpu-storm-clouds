import { CLOUD_AABB_SCALE, CLOUD_PROFILE_SCALE } from './scissor';
import type {
  CloudSceneDefinition,
  HeroFrame,
  HeroLayoutPreset,
  StormAtmospherePreset,
  SunBreakPreset,
  Vec2,
  Vec3,
} from './types';

export interface StormPlacement {
  screenX: number;
  scale: number;
  leadingEdge: number;
}

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(Math.max(value, minimum), maximum);

const scaled = (scale: Vec3, factor: number): Vec3 => [
  scale[0] * factor,
  scale[1] * factor,
  scale[2] * factor,
];

// Half the conservative screen width of a cloud, in the same units as screenX
export const projectedHalfWidth = (
  scene: CloudSceneDefinition,
  cameraDistance: number,
  aspect: number,
) =>
  (CLOUD_AABB_SCALE[0] * CLOUD_PROFILE_SCALE[scene.kind][0] * scene.scale[0]) /
  (cameraDistance * scene.distanceMultiplier * Math.tan((scene.fov * Math.PI) / 360) * aspect);

// The storm keeps its authored place while it clears the copy, then shrinks toward the right edge
export const placeStorm = (
  storm: CloudSceneDefinition,
  layout: HeroLayoutPreset,
  cameraDistance: number,
  frame: HeroFrame,
): StormPlacement => {
  const fullHalfWidth = projectedHalfWidth(storm, cameraDistance, frame.aspect);
  const clearEdge = frame.copy.right + layout.stormCopyGap;
  const scale = clamp(
    (layout.stormMaximumScreenX - clearEdge) / fullHalfWidth,
    layout.stormMinimumScale,
    1,
  );
  const screenX = clamp(
    clearEdge + fullHalfWidth * scale,
    layout.stormScreenX,
    Math.max(layout.stormScreenX, layout.stormMaximumScreenX),
  );

  return { screenX, scale, leadingEdge: screenX - fullHalfWidth * scale };
};

// Anchored clouds resolve to final screen positions for one frame
export const placeScene = (
  scene: CloudSceneDefinition,
  storm: StormPlacement,
  layout: HeroLayoutPreset,
  cameraDistance: number,
  frame: HeroFrame,
): CloudSceneDefinition => {
  if (scene.anchor === 'frame') return scene;

  if (scene.anchor === 'storm') {
    return {
      ...scene,
      anchor: 'frame',
      screenX: storm.screenX + scene.screenX,
      scale: scaled(scene.scale, storm.scale),
    };
  }

  const anchor =
    scene.anchor === 'copy' ? (frame.copy.left + frame.copy.right) / 2 : frame.copy.right;
  const reach = layout.visibleReach * projectedHalfWidth(scene, cameraDistance, frame.aspect);

  // White clouds follow the copy but stop where the storm begins
  return {
    ...scene,
    anchor: 'frame',
    screenX: Math.min(anchor + scene.screenX, storm.leadingEdge + layout.calmStormOverlap - reach),
  };
};

// Storm weather follows the storm volume and never reaches back over the copy
export const placeAtmosphere = (
  atmosphere: StormAtmospherePreset,
  storm: StormPlacement,
  layout: HeroLayoutPreset,
  frame: HeroFrame,
): StormAtmospherePreset => {
  const shift = storm.screenX - layout.stormScreenX;
  const relativeWidth = (storm.scale * layout.referenceAspect) / frame.aspect;

  return {
    ...atmosphere,
    clearSkyBoundary: Math.max(
      atmosphere.clearSkyBoundary,
      frame.copy.right + layout.copyWeatherMargin,
    ),
    clearStormTransitionPosition: [
      atmosphere.clearStormTransitionPosition[0] + shift,
      atmosphere.clearStormTransitionPosition[1],
    ],
    stormInflowTarget: [atmosphere.stormInflowTarget[0] + shift, atmosphere.stormInflowTarget[1]],
    stormInflowExtent: [
      atmosphere.stormInflowExtent[0] * Math.min(1, relativeWidth),
      atmosphere.stormInflowExtent[1],
    ],
  };
};

// The sun break keeps its place within the copy wherever the copy lands in the frame
export const placeSunBreak = (sunBreak: SunBreakPreset, frame: HeroFrame): Vec2 => [
  frame.copy.left + sunBreak.anchor[0] * (frame.copy.right - frame.copy.left),
  frame.copy.bottom + sunBreak.anchor[1] * (frame.copy.top - frame.copy.bottom),
];
