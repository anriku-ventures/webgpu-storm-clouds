import { placeAtmosphere, placeScene, placeStorm } from './layout';
import type {
  AnchoredCloudPreset,
  CloudRole,
  CloudSceneDefinition,
  CuratedCloudPreset,
  HeroScenePlan,
  HeroScenePreset,
  HeroSeedPlan,
  Vec2,
} from './types';

const UINT_RANGE = 4_294_967_296;
const fract = (value: number) => value - Math.floor(value);

const normalizedSeed = (value: number) => fract(Math.abs(value));

// The lowbias32 finalizer turns nearby integer keys into unrelated deterministic hashes
const hashUint = (value: number) => {
  let state = value >>> 0;
  state ^= state >>> 16;
  state = Math.imul(state, 0x7feb352d);
  state ^= state >>> 15;
  state = Math.imul(state, 0x846ca68b);
  state ^= state >>> 16;
  return state >>> 0;
};

const seedKey = (seed: number) => Math.floor(normalizedSeed(seed) * UINT_RANGE) >>> 0;

// Each cloud uses independent random channels for its mirror and shear
const sampleUnit = (seed: number, slot: number, channel: number) => {
  const mixed =
    seedKey(seed) ^
    Math.imul(slot + 1, 0x9e3779b9) ^
    0x85ebca6b ^
    Math.imul(channel + 1, 0xc2b2ae35);
  return hashUint(mixed) / UINT_RANGE;
};

// A fixed domain separator keeps derived scene seeds distinct from direct property samples
const deriveSeed = (seed: number, salt: number) =>
  hashUint(seedKey(seed) ^ seedKey(salt) ^ 0xa511e9b3) / UINT_RANGE;

const valueInRange = (range: Vec2, unit: number) => range[0] + (range[1] - range[0]) * unit;

export const resolveHeroSeedPlan = (
  preset: HeroScenePreset,
  debugSeed: number | null,
  getDocumentSeed: () => number,
): HeroSeedPlan => {
  const documentSeed = normalizedSeed(debugSeed ?? getDocumentSeed());

  // Each cloud kind draws its own curated shape, so one page load pairs any bank with any storm
  const pick = (palette: readonly [number, ...number[]], offset: number) =>
    palette[Math.floor(deriveSeed(documentSeed, offset) * palette.length)]!;

  return {
    documentSeed,
    calmShapeSeed: pick(preset.calmShapeSeedPalette, preset.calmDensitySeedOffset),
    stormShapeSeed: pick(preset.stormShapeSeedPalette, preset.stormDensitySeedOffset),
  };
};

const anchoredScene = (
  label: string,
  kind: CloudSceneDefinition['kind'],
  seed: number,
  preset: AnchoredCloudPreset,
  lightning: boolean,
  role: CloudRole,
  renderOrder: number,
  shapeVariant: number,
  shapeShear: number,
): CloudSceneDefinition => ({
  label,
  kind,
  quality: 'foreground',
  role,
  seed,
  lightning,
  fov: preset.fov,
  anchor: preset.anchor,
  screenX: preset.screenX,
  localX: preset.localX,
  vertical: preset.vertical,
  exposure: preset.exposure,
  density: preset.density,
  scale: preset.scale,
  yaw: preset.yaw,
  distanceMultiplier: 1,
  motionScale: 1,
  opacity: 1,
  aerialPerspective: 0,
  renderOrder,
  shapeVariant,
  shapeShear,
});

const curatedScene = (
  kind: CloudSceneDefinition['kind'],
  baseSeed: number,
  preset: CuratedCloudPreset,
): CloudSceneDefinition => ({
  label: preset.label,
  kind,
  quality: preset.quality,
  role: preset.role,
  seed: fract(baseSeed + preset.seedOffset),
  lightning: false,
  fov: preset.fov,
  anchor: preset.anchor,
  screenX: preset.screenX,
  localX: preset.localX,
  vertical: preset.vertical,
  exposure: preset.exposure,
  density: preset.density,
  scale: preset.scale,
  yaw: preset.yaw,
  distanceMultiplier: preset.distanceMultiplier,
  motionScale: preset.motionScale,
  opacity: preset.opacity,
  aerialPerspective: preset.aerialPerspective,
  renderOrder: preset.renderOrder,
  shapeVariant: 0,
  shapeShear: 0,
});

const byRenderOrder = (a: CloudSceneDefinition, b: CloudSceneDefinition) =>
  a.renderOrder - b.renderOrder;

export const buildHeroScenePlan = (
  preset: HeroScenePreset,
  seedPlan: HeroSeedPlan,
): HeroScenePlan => {
  // Mirrors and shallow shears diversify one connected density volume without distorting it
  const calmVariant = Math.floor(sampleUnit(seedPlan.documentSeed, 0, 0) * 4);
  const calmShear = valueInRange([-0.065, 0.065], sampleUnit(seedPlan.documentSeed, 0, 1));

  // Lightning belongs only to the authored storm anchor so responsive copies stay subordinate
  const stormScene = anchoredScene(
    'hero storm cloud and lightning',
    'storm',
    fract(preset.productionSeed + preset.stormDensitySeedOffset),
    preset.storm,
    preset.lightning,
    'storm-foreground',
    40,
    0,
    0,
  );

  const stableScenes = [
    ...preset.stormBackdrops.map((backdrop) =>
      curatedScene('storm', preset.productionSeed, backdrop),
    ),
    anchoredScene(
      'hero anchored calm cloud bank',
      'calm',
      fract(preset.productionSeed + 0.173205),
      preset.calmAnchor,
      false,
      'calm-foreground',
      30,
      calmVariant,
      calmShear,
    ),
    stormScene,
  ];

  const calmCompanions = preset.calmCompanions.map((companion, index) => ({
    minimumAspect: companion.minimumAspect,
    scene: {
      ...curatedScene('calm', preset.productionSeed, companion),
      shapeVariant: Math.floor(sampleUnit(seedPlan.documentSeed, index + 1, 0) * 4),
      shapeShear: valueInRange([-0.065, 0.065], sampleUnit(seedPlan.documentSeed, index + 1, 1)),
    },
  }));

  const stormCompanions = preset.stormCompanions.map((companion) => ({
    minimumAspect: companion.minimumAspect,
    scene: {
      ...curatedScene('storm', preset.productionSeed, companion),
      lightning: false,
      shapeVariant: companion.shapeVariant,
      shapeShear: companion.shapeShear,
    },
  }));

  const responsiveScenes = [...calmCompanions, ...stormCompanions];

  // Allocate one bounded pool up front and expose aspect-dependent subsets without GPU churn
  const scenes = [...stableScenes, ...responsiveScenes.map(({ scene }) => scene)].sort(
    byRenderOrder,
  );

  return {
    scenes,
    layout: (frame) => {
      const cameraDistance = preset.camera.distance;
      const storm = placeStorm(stormScene, preset.layout, cameraDistance, frame);

      return {
        scenes: [
          ...stableScenes,
          ...responsiveScenes
            .filter(({ minimumAspect }) => frame.aspect >= minimumAspect)
            .map(({ scene }) => scene),
        ]
          .map((scene) => placeScene(scene, storm, preset.layout, cameraDistance, frame))
          .sort(byRenderOrder),
        atmosphere: placeAtmosphere(preset.atmosphere, storm, preset.layout, frame),
      };
    },
  };
};
