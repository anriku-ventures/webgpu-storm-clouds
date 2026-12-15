import { CALM_GENERATED_DIMENSIONS, STORM_GENERATED_DIMENSIONS } from './scene/presets';

// Reserve volumetric rendering for desktop-like layouts where its detail has enough room to read
export const HERO_WEBGPU_LAYOUT_QUERY =
  '(width >= 64rem) and (height >= 520px) and (orientation: landscape) and (hover: hover) and (pointer: fine)';

// Benchmark the real production frame path after initialization rather than guessing from adapter labels
export const BENCHMARK_WARMUP_FRAMES = 2;
export const BENCHMARK_MEASURED_FRAMES = 5;
export const MAX_AVERAGE_FRAME_COST_MS = 15;
export const MAX_RENDER_FPS = 60;

// A fullscreen hero would scale fragment cost with the display, so larger canvases render below native resolution
export const MAX_RENDER_PIXELS = 2_000_000;

// Sample both quiet weather and an active restrike because the storm cost is phase-dependent
export const STORM_BENCHMARK_TIMES = [0, 2.413] as const;

export type HeroFallbackReason =
  | 'layout'
  | 'reduced-motion'
  | 'no-webgpu'
  | 'no-adapter'
  | 'fallback-adapter'
  | 'unsupported-capability'
  | 'initialization-failed'
  | 'benchmark-failed'
  | 'device-lost'
  | 'render-error';

export interface HeroInitializationEligibility {
  layoutEligible: boolean;
  prefersReducedMotion: boolean;
  hardFailure: boolean;
  destroyed: boolean;
}

export interface BenchmarkResult {
  averageFrameCostMs: number;
  phaseAverageFrameCostsMs: readonly number[];
  passed: boolean;
}

export interface ProductionBenchmarkOptions {
  submitProductionFrame: (benchmarkFrameIndex: number, benchmarkPhaseIndex: number) => void;
  waitForSubmittedWork: () => Promise<unknown>;
  benchmarkPhaseCount?: number;
  preparePhase?: (benchmarkPhaseIndex: number) => Promise<void> | void;
  onPhaseComplete?: (phase: number, averageFrameCostMs: number) => void;
  now?: () => number;
}

export const canInitializeHeroWebGpu = (state: HeroInitializationEligibility) =>
  state.layoutEligible && !state.prefersReducedMotion && !state.hardFailure && !state.destroyed;

const REQUIRED_MAX_TEXTURE_DIMENSION_3D = Math.max(
  ...CALM_GENERATED_DIMENSIONS,
  ...STORM_GENERATED_DIMENSIONS,
);

// Reject undersized devices before allocating any of the large procedural density volumes
export const supportsHeroRequiredCapabilities = (
  limits: Pick<GPUSupportedLimits, 'maxTextureDimension3D'>,
) => limits.maxTextureDimension3D >= REQUIRED_MAX_TEXTURE_DIMENSION_3D;

// Runs complete production frame phases without advancing production animation state
export const benchmarkProductionRenderer = async (
  options: ProductionBenchmarkOptions,
): Promise<BenchmarkResult> => {
  const benchmarkPhaseCount = Math.max(1, Math.floor(options.benchmarkPhaseCount ?? 1));
  const now = options.now ?? (() => performance.now());
  const phaseAverageFrameCostsMs: number[] = [];

  for (let phase = 0; phase < benchmarkPhaseCount; phase += 1) {
    await options.preparePhase?.(phase);

    // Absorb pipeline and cache warm-up before timing completed GPU work
    for (let frame = 0; frame < BENCHMARK_WARMUP_FRAMES; frame += 1) {
      options.submitProductionFrame(frame, phase);
    }

    await options.waitForSubmittedWork();

    await options.preparePhase?.(phase);
    const startedAtMs = now();

    for (let frame = 0; frame < BENCHMARK_MEASURED_FRAMES; frame += 1) {
      options.submitProductionFrame(BENCHMARK_WARMUP_FRAMES + frame, phase);
    }

    await options.waitForSubmittedWork();
    const average = (now() - startedAtMs) / BENCHMARK_MEASURED_FRAMES;
    phaseAverageFrameCostsMs.push(average);
    options.onPhaseComplete?.(phase, average);
  }

  // Let the slowest weather phase gate eligibility so quiet frames cannot hide lightning cost
  const averageFrameCostMs = Math.max(...phaseAverageFrameCostsMs);

  return {
    averageFrameCostMs,
    phaseAverageFrameCostsMs,
    passed: Number.isFinite(averageFrameCostMs) && averageFrameCostMs <= MAX_AVERAGE_FRAME_COST_MS,
  };
};
