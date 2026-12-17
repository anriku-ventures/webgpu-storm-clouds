import * as shaders from '@anriku-ventures/webgpu-storm-clouds/shaders';
import {
  DENSITY_STORAGE_FORMATS,
  HERO_SHADER_KINDS,
  HERO_STATIC_SHADER_DEFINITIONS,
} from '@anriku-ventures/webgpu-storm-clouds/shaders/assembly';

const descriptions = {
  'hero/storm-cloud': 'Traces light through the storm cloud and draws each fork of lightning.',
  'hero/calm-cloud': 'Traces sunlight through the white cloud bank.',
  'hero/storm-atmosphere': 'Draws the sky, distant clouds and the rain beneath the storm.',
  'hero/density-bounds': 'Finds the edges of the cloud so rays can skip empty space.',
  'hero/cloud-accumulate': 'Blends the new strip of cloud with what we drew there last time.',
  'hero/cloud-resolve': 'Lights up the clouds with each flash and puts the sky behind them.',
  'hero/composite': 'Adjusts the colors for your screen and adds a little noise to hide banding.',
};

// The viewer uses the same assembled shaders as the renderer
const fixed = HERO_STATIC_SHADER_DEFINITIONS.map(({ logicalName, exportName }) => {
  const name = logicalName.slice('hero/'.length);
  return {
    name,
    label: `${name}.wgsl`,
    group: 'Rendering',
    description: descriptions[logicalName],
    source: shaders[exportName],
  };
});

const density = HERO_SHADER_KINDS.flatMap((kind) =>
  DENSITY_STORAGE_FORMATS.flatMap((format) =>
    [false, true].map((subgroups) => ({
      name: `${kind}-density-${format}${subgroups ? '-subgroups' : ''}`,
      label: `${format} · ${subgroups ? 'subgroups' : 'local'}`,
      group: kind === 'calm' ? 'Calm density' : 'Storm density',
      description: `Stores the density of the ${kind === 'calm' ? 'white cloud bank' : 'storm cloud'} in a 3D texture. ${subgroups ? 'Threads in a subgroup can share noise samples.' : 'Each thread computes its own noise samples.'}`,
      source: shaders.createDensityShader(kind, format, subgroups),
    })),
  ),
);

export const programs = [...fixed, ...density];
