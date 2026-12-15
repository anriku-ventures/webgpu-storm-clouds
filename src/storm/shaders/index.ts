/// <reference types="./wgsl" />

import atmosphereCirrusSource from './atmosphere/cirrus.wgsl' with { type: 'text' };
import atmosphereCommonSource from './atmosphere/common.wgsl' with { type: 'text' };
import atmosphereDistantCloudsSource from './atmosphere/distant-clouds.wgsl' with { type: 'text' };
import rainCurtainSource from './atmosphere/rain-curtain.wgsl' with { type: 'text' };
import atmosphereSkyScatteringSource from './atmosphere/sky-scattering.wgsl' with { type: 'text' };
import stormBackgroundSource from './atmosphere/storm-background.wgsl' with { type: 'text' };
import atmosphereStormEntrySource from './atmosphere/storm-entry.wgsl' with { type: 'text' };
import stormFlowSource from './atmosphere/storm-flow.wgsl' with { type: 'text' };
import cloudBoltEntrySource from './cloud/bolt-entry.wgsl' with { type: 'text' };
import calmCloudProfileSource from './cloud/calm-profile.wgsl' with { type: 'text' };
import cloudCommonSource from './cloud/common.wgsl' with { type: 'text' };
import cloudEntrySource from './cloud/entry.wgsl' with { type: 'text' };
import cloudLightningSource from './cloud/lightning.wgsl' with { type: 'text' };
import stormCloudProfileSource from './cloud/storm-profile.wgsl' with { type: 'text' };
import cloudTransportSource from './cloud/transport.wgsl' with { type: 'text' };
import renderCommonSource from './common/render-common.wgsl' with { type: 'text' };
import accumulateSource from './composite/accumulate.wgsl' with { type: 'text' };
import compositeSource from './composite/composite.wgsl' with { type: 'text' };
import resolveSource from './composite/resolve.wgsl' with { type: 'text' };
import densityBoundsSource from './density/bounds.wgsl' with { type: 'text' };
import calmDensityProfileSource from './density/calm-profile.wgsl' with { type: 'text' };
import densityCommonSource from './density/common.wgsl' with { type: 'text' };
import densityEntrySource from './density/entry.wgsl' with { type: 'text' };
import densityLocalNoiseSource from './density/local-noise.wgsl' with { type: 'text' };
import densityStormProfileSource from './density/storm-profile.wgsl' with { type: 'text' };
import densitySubgroupNoiseSource from './density/subgroup-noise.wgsl' with { type: 'text' };
import lightningStateSource from './effects/lightning-state.wgsl' with { type: 'text' };
import { createHeroShaderLibrary, type HeroShaderSourceName } from './assembly';

const sources = {
  'atmosphere/cirrus.wgsl': atmosphereCirrusSource,
  'atmosphere/common.wgsl': atmosphereCommonSource,
  'atmosphere/distant-clouds.wgsl': atmosphereDistantCloudsSource,
  'atmosphere/rain-curtain.wgsl': rainCurtainSource,
  'atmosphere/sky-scattering.wgsl': atmosphereSkyScatteringSource,
  'atmosphere/storm-background.wgsl': stormBackgroundSource,
  'atmosphere/storm-entry.wgsl': atmosphereStormEntrySource,
  'atmosphere/storm-flow.wgsl': stormFlowSource,
  'cloud/bolt-entry.wgsl': cloudBoltEntrySource,
  'cloud/calm-profile.wgsl': calmCloudProfileSource,
  'cloud/common.wgsl': cloudCommonSource,
  'cloud/entry.wgsl': cloudEntrySource,
  'cloud/lightning.wgsl': cloudLightningSource,
  'cloud/storm-profile.wgsl': stormCloudProfileSource,
  'cloud/transport.wgsl': cloudTransportSource,
  'common/render-common.wgsl': renderCommonSource,
  'composite/accumulate.wgsl': accumulateSource,
  'composite/composite.wgsl': compositeSource,
  'composite/resolve.wgsl': resolveSource,
  'density/bounds.wgsl': densityBoundsSource,
  'density/calm-profile.wgsl': calmDensityProfileSource,
  'density/common.wgsl': densityCommonSource,
  'density/entry.wgsl': densityEntrySource,
  'density/local-noise.wgsl': densityLocalNoiseSource,
  'density/storm-profile.wgsl': densityStormProfileSource,
  'density/subgroup-noise.wgsl': densitySubgroupNoiseSource,
  'effects/lightning-state.wgsl': lightningStateSource,
} satisfies Record<HeroShaderSourceName, string>;

const shaderLibrary = createHeroShaderLibrary((name) => sources[name]);

export const {
  createDensityShader,
  densityBoundsShader,
  calmCloudShader,
  stormCloudShader,
  cloudAccumulateShader,
  cloudResolveShader,
  stormAtmosphereShader,
  compositeShader,
} = shaderLibrary;

export type { DensityStorageFormat } from './assembly';
