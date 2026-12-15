import { describe, expect, test } from 'bun:test';

import {
  HERO_SHADER_SOURCE_NAMES,
  createHeroShaderLibrary,
  type HeroShaderSourceName,
} from './assembly';
import { composeWgsl, type ComposedWgsl } from './compose';

const createSources = () => {
  const sources = Object.fromEntries(
    HERO_SHADER_SOURCE_NAMES.map((name) => [name, `${name} first\r\n${name} second\r\n`]),
  ) as Record<HeroShaderSourceName, string>;

  sources['density/entry.wgsl'] = [
    'density entry first',
    'var density_store: texture_storage_3d<DENSITY_STORAGE_FORMAT, write>;',
    'density entry last',
  ].join('\r\n');

  return sources;
};

const rangeNames = (composition: ComposedWgsl) => composition.ranges.map(({ name }) => name);

describe('hero shader assembly', () => {
  test('keeps density profiles between shared generation code and entry points', () => {
    const sources = createSources();
    const library = createHeroShaderLibrary((name) => sources[name]);

    expect(rangeNames(library.createDensityShader('calm', 'r8unorm'))).toEqual([
      'density/local-noise.wgsl',
      'density/common.wgsl',
      'density/calm-profile.wgsl',
      'density/entry.wgsl',
    ]);
    expect(rangeNames(library.createDensityShader('storm', 'r8unorm'))).toEqual([
      'density/local-noise.wgsl',
      'density/common.wgsl',
      'density/storm-profile.wgsl',
      'density/entry.wgsl',
    ]);
    expect(rangeNames(library.createDensityShader('calm', 'r8unorm', true))).toEqual([
      'density/subgroup-noise.wgsl',
      'density/common.wgsl',
      'density/calm-profile.wgsl',
      'density/entry.wgsl',
    ]);
    expect(rangeNames(library.createDensityShader('storm', 'r8unorm', true))).toEqual([
      'density/subgroup-noise.wgsl',
      'density/common.wgsl',
      'density/storm-profile.wgsl',
      'density/entry.wgsl',
    ]);
  });

  test('specializes exactly one density storage token for both supported formats', () => {
    const sources = createSources();
    const library = createHeroShaderLibrary((name) => sources[name]);

    for (const storageFormat of ['r8unorm', 'rgba8unorm'] as const) {
      const { code } = library.createDensityShader('calm', storageFormat);

      expect(code).toContain(`texture_storage_3d<${storageFormat}, write>`);
      expect(code).not.toContain('DENSITY_STORAGE_FORMAT');
    }

    sources['density/entry.wgsl'] = 'DENSITY_STORAGE_FORMAT DENSITY_STORAGE_FORMAT';
    const invalidLibrary = createHeroShaderLibrary((name) => sources[name]);

    expect(() => invalidLibrary.createDensityShader('calm', 'r8unorm')).toThrow(
      'Expected exactly one DENSITY_STORAGE_FORMAT token, found 2',
    );
  });

  test('keeps calm and storm cloud dependency order', () => {
    const sources = createSources();
    const library = createHeroShaderLibrary((name) => sources[name]);

    expect(rangeNames(library.calmCloudShader)).toEqual([
      'common/render-common.wgsl',
      'cloud/common.wgsl',
      'cloud/calm-profile.wgsl',
      'cloud/transport.wgsl',
      'cloud/entry.wgsl',
    ]);
    expect(rangeNames(library.stormCloudShader)).toEqual([
      'common/render-common.wgsl',
      'effects/lightning-state.wgsl',
      'cloud/common.wgsl',
      'cloud/lightning.wgsl',
      'cloud/storm-profile.wgsl',
      'cloud/transport.wgsl',
      'cloud/entry.wgsl',
      'cloud/bolt-entry.wgsl',
    ]);
  });

  test('keeps storm atmosphere dependency order', () => {
    const sources = createSources();
    const library = createHeroShaderLibrary((name) => sources[name]);
    expect(rangeNames(library.stormAtmosphereShader)).toEqual([
      'common/render-common.wgsl',
      'atmosphere/common.wgsl',
      'atmosphere/sky-scattering.wgsl',
      'atmosphere/cirrus.wgsl',
      'atmosphere/distant-clouds.wgsl',
      'effects/lightning-state.wgsl',
      'atmosphere/storm-flow.wgsl',
      'atmosphere/storm-background.wgsl',
      'atmosphere/rain-curtain.wgsl',
      'atmosphere/storm-entry.wgsl',
    ]);
  });

  test('keeps the display composite dependency order', () => {
    const sources = createSources();
    const library = createHeroShaderLibrary((name) => sources[name]);

    expect(rangeNames(library.compositeShader)).toEqual([
      'common/render-common.wgsl',
      'composite/composite.wgsl',
    ]);
  });

  test('reports a missing source by its canonical name', () => {
    const sources = createSources();

    expect(() =>
      createHeroShaderLibrary((name) =>
        name === 'cloud/entry.wgsl' ? (undefined as unknown as string) : sources[name],
      ),
    ).toThrow('Missing hero WGSL source: cloud/entry.wgsl');
  });

  test('retains normalized fragment-level source locations in development compositions', () => {
    const sources = createSources();
    const composition = createHeroShaderLibrary((name) => sources[name]).calmCloudShader;
    const cloudCommonRange = composition.ranges.find(({ name }) => name === 'cloud/common.wgsl')!;

    expect(composition.code).toContain('// ===== WGSL source: cloud/common.wgsl =====');
    expect(composition.code).not.toContain('\r');
    expect(composition.sourceLocation(cloudCommonRange.firstLine - 1)).toBeNull();
    expect(composition.sourceLocation(cloudCommonRange.firstLine)).toEqual({
      name: 'cloud/common.wgsl',
      line: 1,
    });
    expect(composition.sourceLocation(cloudCommonRange.lastLine)).toEqual({
      name: 'cloud/common.wgsl',
      line: 2,
    });
  });

  test('continues to reject duplicate composition part names', () => {
    expect(() =>
      composeWgsl([
        { name: 'duplicate.wgsl', source: 'first' },
        { name: 'duplicate.wgsl', source: 'second' },
      ]),
    ).toThrow('Duplicate WGSL part name: duplicate.wgsl');
  });
});
