import type {
  GradePreset,
  StormAtmospherePreset,
  SunBreakPreset,
  HeroAtmosphereLayer,
  HeroCloudDebug,
  HeroLayer,
  HeroLightningLayer,
  Vec2,
  Vec3,
} from './types';

// Float counts form the CPU-WGSL ABI and must remain aligned to complete vec4 slots
export const CLOUD_UNIFORM_FLOATS = 52;
export const CLOUD_UNIFORM_BYTES = CLOUD_UNIFORM_FLOATS * Float32Array.BYTES_PER_ELEMENT;

export const STORM_ATMOSPHERE_UNIFORM_FLOATS = 68;
export const STORM_ATMOSPHERE_UNIFORM_BYTES =
  STORM_ATMOSPHERE_UNIFORM_FLOATS * Float32Array.BYTES_PER_ELEMENT;

export const RESOLVE_UNIFORM_FLOATS = 4;
export const RESOLVE_UNIFORM_BYTES = RESOLVE_UNIFORM_FLOATS * Float32Array.BYTES_PER_ELEMENT;

export const COMPOSITE_UNIFORM_FLOATS = 12;
export const COMPOSITE_UNIFORM_BYTES = COMPOSITE_UNIFORM_FLOATS * Float32Array.BYTES_PER_ELEMENT;

// String debug controls become exact f32 tags because WGSL uniform buffers cannot carry enums
const LAYER_VALUES: Readonly<Record<HeroLayer, number>> = {
  all: 0,
  atmosphere: 1,
  calm: 2,
  storm: 3,
  rain: 4,
};

const ATMOSPHERE_LAYER_VALUES: Readonly<Record<HeroAtmosphereLayer, number>> = {
  all: 0,
  sky: 1,
  haze: 2,
  cirrus: 3,
  'distant-clouds': 4,
  'inflow-bands': 5,
  'storm-veil': 6,
  'storm-mass': 7,
  'rain-veil': 8,
  'rain-streaks': 9,
  flash: 10,
};

const LIGHTNING_LAYER_VALUES: Readonly<Record<HeroLightningLayer, number>> = {
  all: 1,
  main: 2,
  branches: 3,
  emission: 4,
  visibility: 5,
};

const CLOUD_DEBUG_VALUES: Readonly<Record<HeroCloudDebug, number>> = {
  normal: 0,
  alpha: 1,
  transmittance: 2,
  'light-visibility': 3,
  'integrated-density': 4,
  ambient: 5,
  direct: 6,
};

export interface CloudUniformValues {
  resolution: Vec2;
  time: number;
  seed: number;
  cameraPosition: Vec3;
  fov: number;
  cameraRight: Vec3;
  exposure: number;
  cameraUp: Vec3;
  densityScale: number;
  cameraForward: Vec3;
  lightningEnabled: boolean;
  lightningLayer: HeroLightningLayer;
  sunDirection: Vec3;
  sunStrength: number;
  coordinateWarp: number;
  windStrength: number;
  rayJitter: number;
  sceneOffset: Vec3;
  motionScale: number;
  sceneScale: Vec3;
  yaw: number;
  opacity: number;
  aerialPerspective: number;
  shapeVariant: number;
  shapeShear: number;
  debugMode: HeroCloudDebug;
  debugScale: number;
  lightningSeed: number;
  sunBreak: { center: Vec3; preset: SunBreakPreset } | null; // World-space center, or null for clouds it leaves alone
}

// Vec4-aligned writes mirror WGSL layout so field names stay explicit without manual byte offsets
export const packCloudUniforms = (target: Float32Array, values: CloudUniformValues) => {
  target.set([...values.resolution, values.time, values.seed], 0);
  target.set([...values.cameraPosition, values.fov], 4);
  target.set([...values.cameraRight, values.exposure], 8);
  target.set([...values.cameraUp, values.densityScale], 12);
  target.set(
    [
      ...values.cameraForward,
      values.lightningEnabled ? LIGHTNING_LAYER_VALUES[values.lightningLayer] : 0,
    ],
    16,
  );
  target.set([...values.sunDirection, values.sunStrength], 20);
  target.set([values.coordinateWarp, values.windStrength, values.rayJitter, 0], 24);
  target.set([...values.sceneOffset, values.motionScale], 28);
  target.set([...values.sceneScale, values.yaw], 32);
  target.set(
    [values.opacity, values.aerialPerspective, values.shapeVariant, values.shapeShear],
    36,
  );

  const center = values.sunBreak?.center ?? [0, 0, 0];
  const sunBreak = values.sunBreak?.preset;

  target.set(
    [
      CLOUD_DEBUG_VALUES[values.debugMode],
      values.debugScale,
      values.lightningSeed,
      sunBreak?.shade ?? 1,
    ],
    40,
  );

  // A zero falloff switches the sun break off, which leaves a cloud in its own light
  target.set([...center, sunBreak ? 1 / sunBreak.radius ** 2 : 0], 44);
  target.set(
    sunBreak
      ? [sunBreak.sunGain, sunBreak.fillGain, sunBreak.warmth, sunBreak.surround]
      : [0, 0, 0, 1],
    48,
  );

  return target;
};

export interface AtmosphereUniformValues {
  resolution: Vec2;
  time: number;
  seed: number;
  cameraForward: Vec3;
  cameraRight: Vec3;
  cameraUp: Vec3;
  fov: number;
  sunDirection: Vec3;
  sunStrength: number;
  preset: StormAtmospherePreset;
  lightningEnabled: boolean;
  rainEnabled: boolean;
  layer: HeroLayer;
  atmosphereLayer: HeroAtmosphereLayer;
  lightningSeed: number;
}

export const packAtmosphereUniforms = (target: Float32Array, values: AtmosphereUniformValues) => {
  const { preset } = values;
  target.set([...values.resolution, values.time, values.seed], 0);
  target.set([...values.cameraForward, values.fov], 4);
  target.set([...values.cameraRight, preset.exposure], 8);
  target.set([...values.cameraUp, preset.luminanceVariation], 12);
  target.set([...values.sunDirection, values.sunStrength], 16);
  target.set([...preset.sky.rayleighTint, preset.sky.rayleighStrength], 20);
  target.set([...preset.sky.mieTint, preset.sky.mieStrength], 24);
  target.set([...preset.sky.horizonTint, preset.sky.horizonStrength], 28);
  target.set(
    [
      preset.sky.mieAnisotropy,
      preset.sky.multipleScatteringStrength,
      preset.sky.sunHazeStrength,
      preset.cirrusStrength,
    ],
    32,
  );
  target.set(
    [
      preset.distantCloudStrength,
      preset.cirrusSpeed,
      preset.distantCloudSpeed,
      LAYER_VALUES[values.layer],
    ],
    36,
  );
  target.set([ATMOSPHERE_LAYER_VALUES[values.atmosphereLayer], values.lightningSeed, 0, 0], 40);

  target.set([...preset.clearStormTransitionPosition, ...preset.stormFrontExtent], 44);
  target.set(
    [
      preset.stormFrontSoftness,
      values.lightningEnabled ? 1 : 0,
      values.rainEnabled ? preset.rainStrength : 0,
      preset.stormStrength,
    ],
    48,
  );
  target.set([...preset.rainRegion, preset.lightningResponse, preset.clearSkyBoundary], 52);
  target.set([...preset.stormInflowTarget, ...preset.stormInflowExtent], 56);
  target.set(
    [
      preset.inflowStrength,
      preset.inflowCurvature,
      preset.inflowTurbulence,
      preset.precipitationBase,
    ],
    60,
  );
  target.set([preset.inflowBandStrength, preset.clearProtectionStrength, 0, 0], 64);
  return target;
};

export interface CompositeUniformValues {
  resolution: Vec2;
  exposure: number;
  frameIndex: number;
  seed: number;
  ditherStrength: number;
  gamma: number;
  grade: GradePreset;
}

export const packCompositeUniforms = (target: Float32Array, values: CompositeUniformValues) => {
  const { grade } = values;

  target.set([...values.resolution, values.exposure, 0], 0);
  target.set([values.frameIndex, values.seed, values.ditherStrength, values.gamma], 4);
  target.set([grade.contrast, grade.saturation, grade.vignette, 0], 8);

  return target;
};

export interface ResolveUniformValues {
  time: number;
  lightningEnabled: boolean;
  lightningSeed: number;
}

export const packResolveUniforms = (target: Float32Array, values: ResolveUniformValues) => {
  target.set([values.time, values.lightningEnabled ? 1 : 0, values.lightningSeed, 0], 0);

  return target;
};
