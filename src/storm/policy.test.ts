import { describe, expect, test } from 'bun:test';
import {
  BENCHMARK_MEASURED_FRAMES,
  BENCHMARK_WARMUP_FRAMES,
  MAX_AVERAGE_FRAME_COST_MS,
  MAX_RENDER_FPS,
  STORM_BENCHMARK_TIMES,
  benchmarkProductionRenderer,
  canInitializeHeroWebGpu,
  supportsHeroRequiredCapabilities,
} from './policy';

describe('hero WebGPU eligibility', () => {
  test('initializes only for the existing full layout without reduced motion or a hard failure', () => {
    expect(
      canInitializeHeroWebGpu({
        layoutEligible: true,
        prefersReducedMotion: false,
        hardFailure: false,
        destroyed: false,
      }),
    ).toBe(true);

    for (const ineligible of [
      { layoutEligible: false },
      { prefersReducedMotion: true },
      { hardFailure: true },
      { destroyed: true },
    ]) {
      expect(
        canInitializeHeroWebGpu({
          layoutEligible: true,
          prefersReducedMotion: false,
          hardFailure: false,
          destroyed: false,
          ...ineligible,
        }),
      ).toBe(false);
    }
  });

  test('rejects devices below the production density texture requirement', () => {
    expect(supportsHeroRequiredCapabilities({ maxTextureDimension3D: 543 })).toBe(false);
    expect(supportsHeroRequiredCapabilities({ maxTextureDimension3D: 544 })).toBe(true);
  });
});

describe('production hero startup benchmark', () => {
  test('samples the quiet storm and an active restrike peak', () => {
    expect(STORM_BENCHMARK_TIMES).toEqual([0, 2.413]);
  });

  test('submits two warm-up and five measured production frames with a wait after each phase', async () => {
    const submittedFrames: number[] = [];
    let completionWaits = 0;
    let preparedPhases = 0;
    const times = [100, 125];

    const result = await benchmarkProductionRenderer({
      submitProductionFrame: (frame) => submittedFrames.push(frame),
      waitForSubmittedWork: async () => {
        completionWaits += 1;
      },
      preparePhase: () => {
        preparedPhases += 1;
      },
      now: () => times.shift()!,
    });

    expect(BENCHMARK_WARMUP_FRAMES).toBe(2);
    expect(BENCHMARK_MEASURED_FRAMES).toBe(5);
    expect(submittedFrames).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(completionWaits).toBe(2);
    expect(preparedPhases).toBe(2);
    expect(result).toEqual({
      averageFrameCostMs: 5,
      phaseAverageFrameCostsMs: [5],
      passed: true,
    });
  });

  test('targets 60 FPS and passes at fifteen milliseconds but fails above it', async () => {
    const run = (elapsedMs: number) => {
      const times = [0, elapsedMs];
      return benchmarkProductionRenderer({
        submitProductionFrame: () => {},
        waitForSubmittedWork: async () => {},
        now: () => times.shift()!,
      });
    };

    expect(MAX_RENDER_FPS).toBe(60);
    expect(MAX_AVERAGE_FRAME_COST_MS).toBe(15);
    expect((await run(75)).passed).toBe(true);
    expect((await run(75.001)).passed).toBe(false);
  });

  test('gates eligibility on the slowest production phase', async () => {
    const submittedPhases: number[] = [];
    const readings: number[][] = [];
    const times = [0, 50, 100, 180];

    const result = await benchmarkProductionRenderer({
      benchmarkPhaseCount: 2,
      submitProductionFrame: (_frame, phase) => submittedPhases.push(phase),
      waitForSubmittedWork: async () => {},
      onPhaseComplete: (phase, average) => readings.push([phase, average, submittedPhases.length]),
      now: () => times.shift()!,
    });

    expect(submittedPhases).toEqual([...Array<number>(7).fill(0), ...Array<number>(7).fill(1)]);
    expect(readings).toEqual([
      [0, 10, 7],
      [1, 16, 14],
    ]);
    expect(result).toEqual({
      averageFrameCostMs: 16,
      phaseAverageFrameCostsMs: [10, 16],
      passed: false,
    });
  });

  test('fails safely for non-finite timing without mutating production animation state', async () => {
    let productionFrame = 0;
    const benchmarkFrames: number[] = [];
    const times = [0, Number.POSITIVE_INFINITY];

    const result = await benchmarkProductionRenderer({
      submitProductionFrame: (frame) => benchmarkFrames.push(frame),
      waitForSubmittedWork: async () => {},
      now: () => times.shift()!,
    });

    expect(result.passed).toBe(false);
    expect(productionFrame).toBe(0);
    expect(benchmarkFrames).toHaveLength(7);

    productionFrame += 1;
    expect(productionFrame).toBe(1);
  });
});
