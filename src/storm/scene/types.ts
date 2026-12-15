// Kind selects a generated density profile, quality selects the ray-march budget
export type CloudKind = 'calm' | 'storm';

export type CloudQuality = 'foreground' | 'background';

export type CloudRole =
  | 'calm-foreground'
  | 'calm-background'
  | 'storm-backdrop'
  | 'storm-foreground';

export type HeroCloudRole =
  | 'all'
  | 'foreground'
  | 'background'
  | 'storm-backdrop'
  | 'calm-background';

export type HeroLayer = 'all' | 'atmosphere' | 'calm' | 'storm' | 'rain';

export type HeroAtmosphereLayer =
  | 'all'
  | 'sky'
  | 'haze'
  | 'cirrus'
  | 'distant-clouds'
  | 'inflow-bands'
  | 'storm-veil'
  | 'storm-mass'
  | 'rain-veil'
  | 'rain-streaks'
  | 'flash';

export type HeroLightningLayer = 'all' | 'main' | 'branches' | 'emission' | 'visibility';

// Debug modes expose intermediate transport terms without changing the production shader graph
export type HeroCloudDebug =
  | 'normal'
  | 'alpha'
  | 'transmittance'
  | 'light-visibility'
  | 'integrated-density'
  | 'ambient'
  | 'direct';

// Anchors say what a cloud's screenX is measured from once a frame is laid out
export type CloudAnchor = 'frame' | 'copy' | 'copy-end' | 'storm';

export type Vec2 = readonly [number, number];

export type Vec3 = readonly [number, number, number];

// Scene definitions are fully resolved renderer inputs with no remaining random ranges
export interface CloudSceneDefinition {
  label: string;
  kind: CloudKind;
  quality: CloudQuality;
  role: CloudRole;
  seed: number;
  lightning: boolean;
  fov: number;
  anchor: CloudAnchor;
  screenX: number; // screenX is aspect-normalized while localX preserves fixed camera-space separation
  localX: number;
  vertical: number;
  exposure: number;
  density: number;
  scale: Vec3;
  yaw: number;
  distanceMultiplier: number;
  motionScale: number;
  opacity: number;
  aerialPerspective: number;
  renderOrder: number; // Lower renderOrder values blend first into the shared premultiplied HDR target
  shapeVariant: number; // Variants transform sampling coordinates so instances can reuse one generated density volume
  shapeShear: number;
}

export interface SkyAtmospherePreset {
  rayleighTint: Vec3;
  rayleighStrength: number;
  mieTint: Vec3;
  mieStrength: number;
  mieAnisotropy: number;
  horizonTint: Vec3;
  horizonStrength: number;
  multipleScatteringStrength: number;
  sunHazeStrength: number;
}

export interface StormAtmospherePreset {
  exposure: number;
  sky: SkyAtmospherePreset;
  cirrusStrength: number;
  distantCloudStrength: number;
  luminanceVariation: number;
  cirrusSpeed: number;
  distantCloudSpeed: number;
  clearStormTransitionPosition: Vec2;
  stormFrontExtent: Vec2;
  stormFrontSoftness: number;
  rainRegion: Vec2;
  rainStrength: number;
  stormStrength: number;
  lightningResponse: number;
  stormInflowTarget: Vec2;
  stormInflowExtent: Vec2;
  inflowStrength: number;
  inflowCurvature: number;
  inflowTurbulence: number;
  clearSkyBoundary: number;
  precipitationBase: number;
  inflowBandStrength: number;
  clearProtectionStrength: number;
}

// Anchored presets describe authored hero landmarks that must survive every aspect ratio
export interface AnchoredCloudPreset {
  fov: number;
  anchor: CloudAnchor;
  screenX: number;
  localX: number;
  vertical: number;
  exposure: number;
  density: number;
  scale: Vec3;
  yaw: number;
}

export interface CuratedCloudPreset extends AnchoredCloudPreset {
  label: string;
  seedOffset: number;
  quality: CloudQuality;
  role: CloudRole;
  distanceMultiplier: number;
  motionScale: number;
  opacity: number;
  aerialPerspective: number;
  renderOrder: number;
}

export interface ResponsiveCuratedCloudPreset extends CuratedCloudPreset {
  minimumAspect: number;
  shapeVariant: number;
  shapeShear: number;
}

export interface HeroCameraPreset {
  distance: number;
  pitch: number;
  yaw: number;
  target: Vec3;
  sunDirection: Vec3;
  sunStrength: number;
}

export interface HeroAnimationPreset {
  coordinateWarp: number;
  windStrength: number;
  motionScale: number;
  rayJitter: number;
}

// A break in the cloud cover lets warm light fall on the white clouds around one point of the copy
export interface SunBreakPreset {
  anchor: Vec2; // Fractions of the copy block measured from its left and bottom edges
  radius: number; // World-space radius of the lit area at the depth of the bank
  sunGain: number; // Extra direct sunlight at the center of the break
  fillGain: number; // Extra sky fill at the center of the break
  warmth: number; // How far the light at the center leans toward warm white
  surround: number; // Direct sunlight left for white clouds outside the break
  shade: number; // Sky fill left for white clouds outside the break
}

// Display grading in which zero leaves the image untouched
export interface GradePreset {
  contrast: number;
  saturation: number;
  vignette: number;
}

// Normalized device coordinates of the hero copy, with x growing rightward and y upward
export interface HeroCopyBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

// A frame is everything about the current hero box that placement depends on
export interface HeroFrame {
  aspect: number;
  copy: HeroCopyBounds;
}

export interface HeroLayoutPreset {
  stormScreenX: number; // The storm rests here while the copy leaves it room
  stormCopyGap: number; // Sky kept between the copy and the storm's leading edge
  stormMaximumScreenX: number; // Further right, more than half of the storm would leave the frame
  stormMinimumScale: number;
  calmStormOverlap: number; // White clouds may tuck this far behind the storm's leading edge
  visibleReach: number; // Share of its conservative bounds that a cloud silhouette usually fills
  copyWeatherMargin: number; // Storm atmosphere starts this far right of the copy
  referenceAspect: number; // The storm atmosphere extents are authored for this aspect
  fallbackCopy: HeroCopyBounds; // Stands in when no copy can be measured
}

// One preset separates generated volume ownership from the instances that sample those volumes
export interface HeroScenePreset {
  productionSeed: number;
  calmDensitySeedOffset: number;
  calmShapeSeedPalette: readonly [number, ...number[]];
  stormDensitySeedOffset: number;
  stormShapeSeedPalette: readonly [number, ...number[]];
  atmosphere: StormAtmospherePreset;
  calmAnchor: AnchoredCloudPreset;
  calmCompanions: readonly ResponsiveCuratedCloudPreset[];
  storm: AnchoredCloudPreset;
  stormCompanions: readonly ResponsiveCuratedCloudPreset[];
  stormBackdrops: readonly CuratedCloudPreset[];
  sunBreak: SunBreakPreset;
  camera: HeroCameraPreset;
  animation: HeroAnimationPreset;
  layout: HeroLayoutPreset;
  grade: GradePreset;
  lightning: boolean;
  rain: boolean;
  compositeExposure: number;
}

// Independent seed channels keep layout, shape, and atmosphere changes from cascading together
export interface HeroSeedPlan {
  documentSeed: number;
  calmShapeSeed: number;
  stormShapeSeed: number;
}

// Placed scenes are anchored to the frame, so their screenX is final
export interface HeroLayout {
  scenes: readonly CloudSceneDefinition[];
  atmosphere: StormAtmospherePreset;
}

// The full scene pool owns GPU resources while layout places the responsive subset for one frame
export interface HeroScenePlan {
  scenes: readonly CloudSceneDefinition[];
  layout: (frame: HeroFrame) => HeroLayout;
}
