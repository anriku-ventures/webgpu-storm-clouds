import { describe, expect, test } from 'bun:test';
import { buildHeroScenePlan, resolveHeroSeedPlan } from './build-scenes';
import { projectedHalfWidth } from './layout';
import { HOME_STORM_PRESET } from './presets';
import { CLOUD_AABB_SCALE, CLOUD_PROFILE_SCALE } from './scissor';
import type { CloudSceneDefinition, HeroFrame } from './types';

const seedPlan = (seed: number) =>
  resolveHeroSeedPlan(HOME_STORM_PRESET, seed, () => {
    throw new Error('A debug seed must not request a production document seed');
  });

// Homepage copy bounds measured in a desktop browser at each viewport the WebGPU hero supports
const frames: Readonly<Record<string, HeroFrame>> = {
  '1024x589': { aspect: 1.969, copy: { left: -0.93, right: 0.383, top: 0.613, bottom: -0.574 } },
  '1024x768': { aspect: 1.465, copy: { left: -0.93, right: 0.383, top: 0.456, bottom: -0.427 } },
  '1280x1024': { aspect: 1.34, copy: { left: -0.862, right: 0.188, top: 0.334, bottom: -0.313 } },
  '1366x768': { aspect: 1.954, copy: { left: -0.865, right: 0.119, top: 0.456, bottom: -0.427 } },
  '1536x864': { aspect: 1.932, copy: { left: -0.869, right: 0.006, top: 0.401, bottom: -0.375 } },
  '1920x1080': { aspect: 1.899, copy: { left: -0.875, right: -0.175, top: 0.315, bottom: -0.295 } },
  '2560x1440': { aspect: 1.867, copy: { left: -0.669, right: -0.144, top: 0.232, bottom: -0.218 } },
  '3440x1440': { aspect: 2.509, copy: { left: -0.498, right: -0.107, top: 0.232, bottom: -0.218 } },
  '5120x1440': { aspect: 3.735, copy: { left: -0.334, right: -0.072, top: 0.232, bottom: -0.218 } },
  '3440x800': { aspect: 4.706, copy: { left: -0.498, right: -0.107, top: 0.436, bottom: -0.408 } },
};

const { camera, layout } = HOME_STORM_PRESET;

// Screen-space bounds of the part of a cloud's conservative box that its silhouette usually fills
const silhouette = (scene: CloudSceneDefinition, aspect: number) => {
  const distance = camera.distance * scene.distanceMultiplier;
  const tangent = Math.tan((scene.fov * Math.PI) / 360);
  const profile = CLOUD_PROFILE_SCALE[scene.kind];
  const centerX = scene.screenX + scene.localX / aspect;
  const centerY =
    (scene.vertical * scene.distanceMultiplier - camera.target[1]) / (distance * tangent);
  const halfWidth = projectedHalfWidth(scene, camera.distance, aspect) * layout.visibleReach;
  const halfHeight =
    (CLOUD_AABB_SCALE[1] * profile[1] * scene.scale[1] * layout.visibleReach) /
    (distance * tangent);

  return {
    left: centerX - halfWidth,
    right: centerX + halfWidth,
    bottom: centerY - halfHeight,
    top: centerY + halfHeight,
  };
};

const copyCoverage = (scenes: readonly CloudSceneDefinition[], { aspect, copy }: HeroFrame) => {
  const bounds = scenes.map((scene) => silhouette(scene, aspect));
  const columns = 40;
  const rows = 20;
  let covered = 0;

  for (let row = 0; row < rows; row += 1) {
    const y = copy.bottom + ((row + 0.5) / rows) * (copy.top - copy.bottom);
    for (let column = 0; column < columns; column += 1) {
      const x = copy.left + ((column + 0.5) / columns) * (copy.right - copy.left);
      if (
        bounds.some(
          (item) => x >= item.left && x <= item.right && y >= item.bottom && y <= item.top,
        )
      ) {
        covered += 1;
      }
    }
  }

  return covered / (columns * rows);
};

describe('homepage storm composition', () => {
  test('homepage seeds select the curated calm and storm shape palettes and vary sampling transforms', () => {
    const stormPlans = [];
    const calmShapeSeeds = new Set<number>();
    const stormShapeSeeds = new Set<number>();
    const calmTransforms = new Set<string>();

    for (let index = 0; index < 256; index += 1) {
      const seeds = seedPlan((index + 0.5) / 256);
      const plan = buildHeroScenePlan(HOME_STORM_PRESET, seeds);
      stormPlans.push(plan.scenes.filter(({ kind }) => kind === 'storm'));
      calmShapeSeeds.add(seeds.calmShapeSeed);
      stormShapeSeeds.add(seeds.stormShapeSeed);

      const calmScene = plan.scenes.find(({ label }) => label === 'hero anchored calm cloud bank');

      calmTransforms.add(`${calmScene?.shapeVariant}:${calmScene?.shapeShear}`);
    }

    expect(calmShapeSeeds).toEqual(new Set(HOME_STORM_PRESET.calmShapeSeedPalette));
    expect(stormShapeSeeds).toEqual(new Set(HOME_STORM_PRESET.stormShapeSeedPalette));
    expect(calmTransforms.size).toBe(256);
    const firstStormPlan = stormPlans[0];
    if (firstStormPlan === undefined) throw new Error('Expected at least one storm scene plan');
    for (const plan of stormPlans.slice(1)) expect(plan).toEqual(firstStormPlan);
  });

  test('white clouds back most of the copy in every frame', () => {
    const plan = buildHeroScenePlan(HOME_STORM_PRESET, seedPlan(0.371));

    for (const [viewport, frame] of Object.entries(frames)) {
      const whiteScenes = plan.layout(frame).scenes.filter(({ kind }) => kind === 'calm');

      // Short frames leave a strip of open sky behind the headline
      expect(copyCoverage(whiteScenes, frame), viewport).toBeGreaterThanOrEqual(0.85);
    }
  });

  test('storm clouds and their weather stay right of the copy in every frame', () => {
    const plan = buildHeroScenePlan(HOME_STORM_PRESET, seedPlan(0.371));

    for (const [viewport, frame] of Object.entries(frames)) {
      const { scenes, atmosphere } = plan.layout(frame);

      for (const scene of scenes.filter(({ kind }) => kind === 'storm')) {
        expect(silhouette(scene, frame.aspect).left, `${viewport} ${scene.label}`).toBeGreaterThan(
          frame.copy.right,
        );
      }

      expect(atmosphere.clearSkyBoundary, viewport).toBeGreaterThan(frame.copy.right);
    }
  });

  test('white clouds follow the copy without crossing far into the storm', () => {
    const plan = buildHeroScenePlan(HOME_STORM_PRESET, seedPlan(0.371));

    for (const [viewport, frame] of Object.entries(frames)) {
      const { scenes } = plan.layout(frame);
      const storm = scenes.find(({ lightning }) => lightning)!;
      const stormEdge = storm.screenX - projectedHalfWidth(storm, camera.distance, frame.aspect);

      for (const label of ['hero anchored calm cloud bank', 'hero calm text backing bank']) {
        const scene = scenes.find((item) => item.label === label)!;

        expect(silhouette(scene, frame.aspect).right, `${viewport} ${label}`).toBeLessThanOrEqual(
          stormEdge + layout.calmStormOverlap + 1e-9,
        );
      }
    }
  });

  test('the storm hero adds proportional cloud volumes as the aspect widens', () => {
    const plan = buildHeroScenePlan(HOME_STORM_PRESET, seedPlan(0.371));
    const scenesAt = (aspect: number, kind: CloudSceneDefinition['kind']) =>
      plan
        .layout({ aspect, copy: frames['5120x1440']!.copy })
        .scenes.filter((scene) => scene.kind === kind);

    expect(scenesAt(1.9, 'calm')).toHaveLength(3);
    expect(scenesAt(3.2, 'calm')).toHaveLength(4);
    expect(scenesAt(4.2, 'calm')).toHaveLength(5);
    expect(scenesAt(1.9, 'storm')).toHaveLength(2);
    expect(scenesAt(3.2, 'storm')).toHaveLength(3);
    expect(scenesAt(4.2, 'storm')).toHaveLength(4);

    for (const scene of scenesAt(4.2, 'calm')) {
      const longestAxis = Math.max(...scene.scale);
      const shortestAxis = Math.min(...scene.scale);
      expect(longestAxis / shortestAxis, scene.label).toBeLessThan(1.25);
      expect(Number.isInteger(scene.shapeVariant), scene.label).toBe(true);
      expect(scene.shapeVariant, scene.label).toBeGreaterThanOrEqual(0);
      expect(scene.shapeVariant, scene.label).toBeLessThanOrEqual(3);
      expect(Math.abs(scene.shapeShear), scene.label).toBeLessThanOrEqual(0.065);
    }

    const stormForeground = scenesAt(4.2, 'storm').filter(
      ({ role }) => role === 'storm-foreground',
    );
    expect(stormForeground).toHaveLength(2);
    for (const scene of stormForeground) {
      expect(scene.scale[0], scene.label).toBeLessThan(scene.scale[1]);
    }
  });

  test('only the leftmost storm cloud owns lightning in every frame', () => {
    const plan = buildHeroScenePlan(HOME_STORM_PRESET, seedPlan(0.371));

    for (const [viewport, frame] of Object.entries(frames)) {
      const stormScenes = plan.layout(frame).scenes.filter(({ kind }) => kind === 'storm');
      const lightningScenes = stormScenes.filter(({ lightning }) => lightning);

      expect(lightningScenes, viewport).toHaveLength(1);
      expect(lightningScenes[0]?.label, viewport).toBe('hero storm cloud and lightning');
      expect(lightningScenes[0]?.screenX, viewport).toBe(
        Math.min(...stormScenes.map(({ screenX }) => screenX)),
      );
    }
  });
});
