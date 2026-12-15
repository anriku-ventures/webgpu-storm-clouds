import { composeWgsl, type ComposedWgsl, type WgslPart } from './compose';

export const HERO_SHADER_KINDS = ['calm', 'storm'] as const;
export type HeroShaderKind = (typeof HERO_SHADER_KINDS)[number];

export const DENSITY_STORAGE_FORMATS = ['r8unorm', 'rgba8unorm'] as const;
export type DensityStorageFormat = (typeof DENSITY_STORAGE_FORMATS)[number];

const DENSITY_STORAGE_FORMAT_TOKEN = 'DENSITY_STORAGE_FORMAT';

const DENSITY_SHADER_SOURCE_NAMES = {
  common: 'density/common.wgsl',
  localNoise: 'density/local-noise.wgsl',
  subgroupNoise: 'density/subgroup-noise.wgsl',
  profile: {
    calm: 'density/calm-profile.wgsl',
    storm: 'density/storm-profile.wgsl',
  },
  entry: 'density/entry.wgsl',
} as const;

// Source order is dependency order because WGSL parts are concatenated into one shader module
export const HERO_STATIC_SHADER_DEFINITIONS = [
  {
    exportName: 'densityBoundsShader',
    logicalName: 'hero/density-bounds',
    sources: ['density/bounds.wgsl'],
  },
  {
    exportName: 'calmCloudShader',
    logicalName: 'hero/calm-cloud',
    sources: [
      'common/render-common.wgsl',
      'cloud/common.wgsl',
      'cloud/calm-profile.wgsl',
      'cloud/transport.wgsl',
      'cloud/entry.wgsl',
    ],
  },
  {
    exportName: 'stormCloudShader',
    logicalName: 'hero/storm-cloud',
    sources: [
      'common/render-common.wgsl',
      'effects/lightning-state.wgsl',
      'cloud/common.wgsl',
      'cloud/lightning.wgsl',
      'cloud/storm-profile.wgsl',
      'cloud/transport.wgsl',
      'cloud/entry.wgsl',
      'cloud/bolt-entry.wgsl',
    ],
  },
  {
    exportName: 'cloudAccumulateShader',
    logicalName: 'hero/cloud-accumulate',
    sources: ['common/render-common.wgsl', 'composite/accumulate.wgsl'],
  },
  {
    exportName: 'cloudResolveShader',
    logicalName: 'hero/cloud-resolve',
    sources: [
      'common/render-common.wgsl',
      'effects/lightning-state.wgsl',
      'composite/resolve.wgsl',
    ],
  },
  {
    exportName: 'stormAtmosphereShader',
    logicalName: 'hero/storm-atmosphere',
    sources: [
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
    ],
  },
  {
    exportName: 'compositeShader',
    logicalName: 'hero/composite',
    sources: ['common/render-common.wgsl', 'composite/composite.wgsl'],
  },
] as const;

type DensityShaderSourceName =
  | (typeof DENSITY_SHADER_SOURCE_NAMES)['common']
  | (typeof DENSITY_SHADER_SOURCE_NAMES)['localNoise' | 'subgroupNoise']
  | (typeof DENSITY_SHADER_SOURCE_NAMES)['profile'][HeroShaderKind]
  | (typeof DENSITY_SHADER_SOURCE_NAMES)['entry'];
type StaticShaderSourceName = (typeof HERO_STATIC_SHADER_DEFINITIONS)[number]['sources'][number];

export type HeroShaderSourceName = DensityShaderSourceName | StaticShaderSourceName;
export type HeroShaderSourceProvider = (name: HeroShaderSourceName) => string;

const densityShaderSourceNames = [
  DENSITY_SHADER_SOURCE_NAMES.common,
  DENSITY_SHADER_SOURCE_NAMES.localNoise,
  DENSITY_SHADER_SOURCE_NAMES.subgroupNoise,
  ...HERO_SHADER_KINDS.map((kind) => DENSITY_SHADER_SOURCE_NAMES.profile[kind]),
  DENSITY_SHADER_SOURCE_NAMES.entry,
] as const;

export const HERO_SHADER_SOURCE_NAMES: readonly HeroShaderSourceName[] = [
  ...new Set([
    ...densityShaderSourceNames,
    ...HERO_STATIC_SHADER_DEFINITIONS.flatMap(({ sources }) => sources),
  ]),
];

export type HeroStaticShaderExportName =
  (typeof HERO_STATIC_SHADER_DEFINITIONS)[number]['exportName'];

export type HeroStaticShaderLibrary = {
  readonly [ExportName in HeroStaticShaderExportName]: ComposedWgsl;
};

export interface HeroShaderLibrary extends HeroStaticShaderLibrary {
  createDensityShader: (
    kind: HeroShaderKind,
    storageFormat: DensityStorageFormat,
    subgroups?: boolean,
  ) => ComposedWgsl;
}

export const specializeDensityStorageFormat = (
  source: string,
  storageFormat: DensityStorageFormat,
) => {
  // Validate the template contract so a silent second replacement cannot corrupt unrelated WGSL
  const tokenCount = source.split(DENSITY_STORAGE_FORMAT_TOKEN).length - 1;

  if (tokenCount !== 1) {
    throw new Error(
      `Expected exactly one ${DENSITY_STORAGE_FORMAT_TOKEN} token, found ${tokenCount}`,
    );
  }

  return source.replace(DENSITY_STORAGE_FORMAT_TOKEN, storageFormat);
};

export const createHeroShaderLibrary = (sourceFor: HeroShaderSourceProvider): HeroShaderLibrary => {
  const sources = new Map<HeroShaderSourceName, string>();

  for (const name of HERO_SHADER_SOURCE_NAMES) {
    let source: string;

    try {
      source = sourceFor(name);
    } catch (error) {
      throw new Error(`Failed to load hero WGSL source ${name}`, { cause: error });
    }

    if (typeof source !== 'string') {
      throw new Error(`Missing hero WGSL source: ${name}`);
    }

    sources.set(name, source);
  }

  const part = (name: HeroShaderSourceName): WgslPart => ({
    name,
    source: sources.get(name)!,
  });

  const createDensityShader = (
    kind: HeroShaderKind,
    storageFormat: DensityStorageFormat,
    subgroups = false,
  ) =>
    composeWgsl([
      part(
        subgroups
          ? DENSITY_SHADER_SOURCE_NAMES.subgroupNoise
          : DENSITY_SHADER_SOURCE_NAMES.localNoise,
      ),
      part(DENSITY_SHADER_SOURCE_NAMES.common),
      part(DENSITY_SHADER_SOURCE_NAMES.profile[kind]),
      {
        name: DENSITY_SHADER_SOURCE_NAMES.entry,
        source: specializeDensityStorageFormat(
          sources.get(DENSITY_SHADER_SOURCE_NAMES.entry)!,
          storageFormat,
        ),
      },
    ]);

  const staticShaders = Object.fromEntries(
    HERO_STATIC_SHADER_DEFINITIONS.map(({ exportName, sources: sourceNames }) => [
      exportName,
      composeWgsl(sourceNames.map(part)),
    ]),
  ) as HeroStaticShaderLibrary;

  return { createDensityShader, ...staticShaders };
};
