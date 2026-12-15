import type { CloudScissorRect } from './scene/scissor';

// Clouds evolve slowly, so each frame marches one vertical strip of them into a running history
export const HISTORY_STRIPS = 6;

/**
 * A settled strip keeps this share of each fresh march, which averages the grain of jittered ray
 * starts away. More strips or a smaller share both make the picture trail further behind the
 * drifting clouds.
 */
export const HISTORY_BLEND_WEIGHT = 0.2;

// Full marches that settle history before the first visible frame
export const HISTORY_WARMUP_PASSES = 8;

// Ray starts repeat after this many marches, which keeps interleaved gradient noise evenly spread through time
export const JITTER_CYCLE_MARCHES = 64;

export interface CloudRefresh {
  region: CloudScissorRect;
  weight: number; // Share of the fresh march in the blended history
  sample: number; // Marches this region has already had, which picks its next set of ray starts
}

export interface CloudHistory {
  reset: () => void;
  refreshAll: (width: number, height: number) => CloudRefresh;
  refreshNext: (width: number, height: number) => CloudRefresh;
}

// Decides which part of the clouds each frame marches and how strongly it replaces what history holds
export const createCloudHistory = (
  strips = HISTORY_STRIPS,
  blendWeight = HISTORY_BLEND_WEIGHT,
): CloudHistory => {
  const samples = Array.from({ length: strips }, () => 0);
  let nextStrip = 0;

  const reset = () => {
    samples.fill(0);
    nextStrip = 0;
  };

  // Consecutive full marches average evenly, so the first replaces whatever history held
  const refreshAll = (width: number, height: number): CloudRefresh => {
    const settled = Math.min(...samples);

    samples.fill(settled + 1);

    return { region: { x: 0, y: 0, width, height }, weight: 1 / (settled + 1), sample: settled };
  };

  const refreshNext = (width: number, height: number): CloudRefresh => {
    // Empty history would show through until its strip came around
    if (samples.includes(0)) return refreshAll(width, height);

    const strip = nextStrip;
    const settled = samples[strip]!;
    const x = Math.floor((strip * width) / strips);

    samples[strip] = settled + 1;
    nextStrip = (strip + 1) % strips;

    return {
      region: { x, y: 0, width: Math.floor(((strip + 1) * width) / strips) - x, height },

      // A young strip averages its first marches evenly before easing into the steady blend
      weight: Math.max(blendWeight, 1 / (settled + 1)),
      sample: settled,
    };
  };

  return { reset, refreshAll, refreshNext };
};
