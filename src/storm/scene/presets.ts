import type { HeroScenePreset } from './types';

// The wider calm domain keeps its existing voxel density while storm generation stays unchanged
export const CALM_GENERATED_DIMENSIONS = [544, 264, 456] as const;
export const STORM_GENERATED_DIMENSIONS = [384, 264, 456] as const;

export const CALM_GENERATED_SIZE = {
  width: CALM_GENERATED_DIMENSIONS[0],
  height: CALM_GENERATED_DIMENSIONS[1],
  depthOrArrayLayers: CALM_GENERATED_DIMENSIONS[2],
} as const;

export const STORM_GENERATED_SIZE = {
  width: STORM_GENERATED_DIMENSIONS[0],
  height: STORM_GENERATED_DIMENSIONS[1],
  depthOrArrayLayers: STORM_GENERATED_DIMENSIONS[2],
} as const;

const HERO_CAMERA = {
  distance: 2.15,
  pitch: Math.PI / 2,
  yaw: -2.75,
  target: [0, -0.4, 0],
  sunDirection: [0.36, 0.73, 0.56],
  sunStrength: 100,
} as const;

// Slow coordinate motion adds motion without making cloud silhouettes visibly swim around the copy
const HERO_ANIMATION = {
  coordinateWarp: 0.018,
  windStrength: 1.5,
  motionScale: 1,
  rayJitter: 0.75,
} as const;

// The storm rests right of center and bleeds off the top and right edges of a fullscreen hero
const HOME_STORM_SCREEN_X = 0.68;

// Storm atmosphere flow and the primary storm volume converge on the same screen-space target
const HOME_STORM_INFLOW_TARGET = [HOME_STORM_SCREEN_X + 0.02, 0.22] as const;

// Broad-bank seeds vary the generated billows while the authored support mass preserves cohesion
const WHITE_CLOUD_SHAPE_SEEDS = [
  0.027488258201628923, 0.08379360241835147, 0.16492073851204705, 0.2564285087864846,
  0.34713592645190283, 0.4387610549031187, 0.5279043168715541, 0.6193478251063826,
  0.7135804926173049, 0.8024619375108423, 0.8912746503821694, 0.9671380425617905,
] as const;

// Storm seeds are chosen by eye for one connected mass with no scraps adrift, and a base that the bolt leaves through
const STORM_SHAPE_SEEDS = [0.803841, 0.25925, 0.50925, 0.90925, 0.98425] as const;

// The homepage is authored as a white bank behind the copy and a storm that keeps clear of it
export const HOME_STORM_PRESET: HeroScenePreset = {
  productionSeed: 0.421875,
  calmDensitySeedOffset: 0.276393,
  calmShapeSeedPalette: WHITE_CLOUD_SHAPE_SEEDS,
  stormDensitySeedOffset: 0.381966,
  stormShapeSeedPalette: STORM_SHAPE_SEEDS,
  atmosphere: {
    exposure: 1.6,
    sky: {
      rayleighTint: [0.23, 0.4, 0.78],
      rayleighStrength: 1.4,
      mieTint: [1, 0.96, 0.88],
      mieStrength: 0.2,
      mieAnisotropy: 0.74,
      horizonTint: [0.58, 0.72, 0.84],
      horizonStrength: 0.72,
      multipleScatteringStrength: 0.36,
      sunHazeStrength: 0.42,
    },
    cirrusStrength: 0.18,
    distantCloudStrength: 0.1,
    luminanceVariation: 0.08,
    cirrusSpeed: 0.004,
    distantCloudSpeed: 0.006,
    clearStormTransitionPosition: [HOME_STORM_SCREEN_X - 0.26, 0.18],
    stormFrontExtent: [0.82, 1.42],
    stormFrontSoftness: 0.18,
    rainRegion: [0.48, 1.08],
    rainStrength: 0.76,
    stormStrength: 1,
    lightningResponse: 0.72,
    stormInflowTarget: HOME_STORM_INFLOW_TARGET,
    stormInflowExtent: [1.08, 1.16],
    inflowStrength: 0.32,
    inflowCurvature: 0.1,
    inflowTurbulence: 0.035,
    clearSkyBoundary: 0.06,
    precipitationBase: 0.12,
    inflowBandStrength: 0.8,
    clearProtectionStrength: 0.96,
  },

  // Three deeply overlapping samples turn one generated white volume into a connected bank behind the copy
  calmAnchor: {
    fov: 42,
    anchor: 'copy',
    screenX: -0.055,
    localX: 0,
    vertical: -0.74,
    exposure: 1.07,
    density: 36,
    scale: [1.2, 1.18, 1.1],
    yaw: -0.04,
  },
  calmCompanions: [
    {
      label: 'hero calm text backing bank',
      seedOffset: 0.31847,
      quality: 'foreground',
      role: 'calm-foreground',
      fov: 42,
      anchor: 'copy-end',
      screenX: -0.125,
      localX: 0,
      vertical: -0.1,
      exposure: 1.05,
      density: 34,
      scale: [0.86, 0.94, 0.9],
      yaw: 0.11,
      distanceMultiplier: 1.1,
      motionScale: 0.72,
      opacity: 0.96,
      aerialPerspective: 0.025,
      renderOrder: 27,
      minimumAspect: 0,
      shapeVariant: 1,
      shapeShear: -0.008,
    },
    {
      label: 'hero calm left edge companion',
      seedOffset: 0.51283,
      quality: 'foreground',
      role: 'calm-foreground',
      fov: 42,
      anchor: 'frame',
      screenX: -1.03,
      localX: 0.02,
      vertical: -0.44,
      exposure: 1.06,
      density: 35,
      scale: [0.9, 0.94, 0.94],
      yaw: 0.18,
      distanceMultiplier: 1.08,
      motionScale: 0.84,
      opacity: 1,
      aerialPerspective: 0.01,
      renderOrder: 29,
      minimumAspect: 0,
      shapeVariant: 1,
      shapeShear: 0.01,
    },
    {
      label: 'hero calm wide inner companion',
      seedOffset: 0.74129,
      quality: 'foreground',
      role: 'calm-foreground',
      fov: 42,
      anchor: 'frame',
      screenX: -0.22,
      localX: -0.01,
      vertical: 0.22,
      exposure: 1.05,
      density: 34,
      scale: [0.72, 0.8, 0.82],
      yaw: -0.24,
      distanceMultiplier: 1.16,
      motionScale: 0.68,
      opacity: 0.98,
      aerialPerspective: 0.03,
      renderOrder: 28,
      minimumAspect: 3.2,
      shapeVariant: 1,
      shapeShear: -0.012,
    },
    {
      label: 'hero calm ultrawide upper-left companion',
      seedOffset: 0.93417,
      quality: 'background',
      role: 'calm-background',
      fov: 42,
      anchor: 'frame',
      screenX: -0.88,
      localX: 0.01,
      vertical: 0.38,
      exposure: 1.03,
      density: 31,
      scale: [0.62, 0.72, 0.74],
      yaw: 0.3,
      distanceMultiplier: 1.28,
      motionScale: 0.5,
      opacity: 0.9,
      aerialPerspective: 0.12,
      renderOrder: 24,
      minimumAspect: 4.2,
      shapeVariant: 1,
      shapeShear: 0.016,
    },
  ],

  // Only this primary storm anchor receives the analytical lightning channel
  storm: {
    fov: 50,
    anchor: 'storm',
    screenX: 0,
    localX: 0,
    vertical: 0.24,
    exposure: 0.92,
    density: 36,
    scale: [1.24, 1.4, 1.06],
    yaw: 0.06,
  },
  stormCompanions: [
    {
      label: 'hero storm wide right companion',
      seedOffset: 0.29731,
      quality: 'foreground',
      role: 'storm-foreground',
      fov: 50,
      anchor: 'frame',
      screenX: 0.94,
      localX: 0,
      vertical: 0.08,
      exposure: 0.9,
      density: 35,
      scale: [1.02, 1.24, 1],
      yaw: -0.18,
      distanceMultiplier: 1.08,
      motionScale: 0.78,
      opacity: 0.98,
      aerialPerspective: 0.025,
      renderOrder: 39,
      minimumAspect: 3.2,
      shapeVariant: 0,
      shapeShear: 0,
    },
    {
      label: 'hero storm ultrawide right edge companion',
      seedOffset: 0.62193,
      quality: 'background',
      role: 'storm-backdrop',
      fov: 50,
      anchor: 'frame',
      screenX: 1.04,
      localX: 0,
      vertical: -0.04,
      exposure: 0.62,
      density: 24,
      scale: [0.86, 1.04, 0.92],
      yaw: 0.24,
      distanceMultiplier: 1.34,
      motionScale: 0.46,
      opacity: 0.84,
      aerialPerspective: 0.14,
      renderOrder: 18,
      minimumAspect: 4.2,
      shapeVariant: 0,
      shapeShear: 0,
    },
  ],

  // A distant canopy fills behind the storm without competing with its foreground silhouette
  stormBackdrops: [
    {
      label: 'hero distant storm canopy',
      seedOffset: 0.81173,
      quality: 'background',
      role: 'storm-backdrop',
      fov: 50,
      anchor: 'storm',
      screenX: 0.04,
      localX: 0,
      vertical: 0.33,
      exposure: 0.28,
      density: 15,
      scale: [2.6, 1.25, 1.5],
      yaw: -0.17,
      distanceMultiplier: 1.82,
      motionScale: 0.16,
      opacity: 0.76,
      aerialPerspective: 0.3,
      renderOrder: 10,
    },
  ],

  // The brightest, warmest part of the bank sits behind the buttons at the foot of the copy
  sunBreak: {
    anchor: [0.4, 0.22],
    radius: 0.52,
    sunGain: 0.95,
    fillGain: 0.26,
    warmth: 1,
    surround: 0.78,
    shade: 0.92,
  },
  camera: HERO_CAMERA,
  animation: HERO_ANIMATION,
  layout: {
    stormScreenX: HOME_STORM_SCREEN_X,
    stormCopyGap: 0.1,
    stormMaximumScreenX: 0.92,
    stormMinimumScale: 0.6,
    calmStormOverlap: 0.04,
    visibleReach: 0.75,
    copyWeatherMargin: 0.04,
    referenceAspect: 1.9,

    // The homepage copy as it sits in a 1920x1080 viewport
    fallbackCopy: { left: -0.875, right: -0.175, top: 0.315, bottom: -0.295 },
  },

  // A gentle contrast curve and a soft vignette set the bright bank further apart from the dark storm
  grade: { contrast: 0.2, saturation: 0.05, vignette: 0.16 },
  lightning: true,
  rain: true,
  compositeExposure: 1.02,
};
