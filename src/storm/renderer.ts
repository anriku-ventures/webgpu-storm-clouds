import { createCanvasSurface, type CanvasSurface } from '../gpu/canvas.ts';
import {
  createFrameLoop,
  createFrameLoopVisibility,
  type FrameLoop,
  type FrameLoopVisibility,
} from '../gpu/frame-loop.ts';
import { getGpuRuntimeResult } from '../gpu/runtime.ts';
import {
  HISTORY_WARMUP_PASSES,
  JITTER_CYCLE_MARCHES,
  createCloudHistory,
  type CloudRefresh,
} from './cloud-history';
import { getHeroSeedOverride } from './dev-controls';
import {
  MAX_RENDER_FPS,
  MAX_RENDER_PIXELS,
  STORM_BENCHMARK_TIMES,
  benchmarkProductionRenderer,
  supportsHeroRequiredCapabilities,
  type HeroFallbackReason,
} from './policy';
import { buildHeroScenePlan, resolveHeroSeedPlan } from './scene/build-scenes';
import { placeSunBreak } from './scene/layout';
import {
  CLOUD_AABB_SCALE,
  CLOUD_PROFILE_SCALE,
  cloudMotionEnvelope,
  intersectScissorRects,
  projectCloudScissor,
  unionScissorRects,
  type CloudScissorRect,
} from './scene/scissor';
import {
  CALM_GENERATED_DIMENSIONS,
  CALM_GENERATED_SIZE,
  HOME_STORM_PRESET,
  STORM_GENERATED_DIMENSIONS,
  STORM_GENERATED_SIZE,
} from './scene/presets';
import type {
  CloudKind,
  CloudQuality,
  CloudSceneDefinition,
  HeroFrame,
  StormAtmospherePreset,
  Vec2,
  Vec3,
} from './scene/types';
import {
  CLOUD_UNIFORM_BYTES,
  CLOUD_UNIFORM_FLOATS,
  COMPOSITE_UNIFORM_BYTES,
  COMPOSITE_UNIFORM_FLOATS,
  RESOLVE_UNIFORM_BYTES,
  RESOLVE_UNIFORM_FLOATS,
  STORM_ATMOSPHERE_UNIFORM_BYTES,
  STORM_ATMOSPHERE_UNIFORM_FLOATS,
  packAtmosphereUniforms,
  packCloudUniforms,
  packCompositeUniforms,
  packResolveUniforms,
} from './scene/uniforms';
import type { ComposedWgsl } from './shaders/compose';
import {
  calmCloudShader,
  cloudAccumulateShader,
  cloudResolveShader,
  compositeShader,
  createDensityShader,
  densityBoundsShader,
  stormAtmosphereShader,
  stormCloudShader,
  type DensityStorageFormat,
} from './shaders';

type Cleanup = () => void;
type MutableVec3 = [number, number, number];

export interface HeroRendererOptions {
  dprCap?: number;
  signal?: AbortSignal;
  isEligible?: () => boolean;
  visibility?: FrameLoopVisibility;
  /** Set to false to skip the startup speed check while retaining device and motion checks */
  benchmark?: boolean;
  onBenchmarkPhase?: (phase: 'quiet' | 'lightning', averageFrameCostMs: number) => void;
  onFrameSubmitted?: () => void;
  onReady?: () => void;
  onActivated?: () => void;
  onFallback?: (reason: HeroFallbackReason) => void;
}

export interface HeroRenderer {
  setEligible: (eligible: boolean, reason?: HeroFallbackReason) => void;
  destroy: () => void;
}

// Pipeline and resource records make ownership explicit across asynchronous initialization
interface DensityPipelineSet {
  base: GPUComputePipeline;
  synthesis: GPUComputePipeline;
}

interface CloudVolume {
  densityView: GPUTextureView;
  boundsBuffer: GPUBuffer;
}

interface GeneratedVolume extends CloudVolume {
  baseTexture: GPUTexture;
  generationBuffer: GPUBuffer;
}

interface CloudPipelineSet {
  byQuality: ReadonlyMap<CloudQuality, GPURenderPipeline>;
  bolt: GPURenderPipeline | null;
}

interface HeroScene {
  definition: CloudSceneDefinition;
  pipeline: GPURenderPipeline;
  uniformBuffer: GPUBuffer;
  bindGroup: GPUBindGroup;
  boltBindGroup: GPUBindGroup | null;
  uniforms: Float32Array;
  scissor: CloudScissorRect;
  boltScissor: CloudScissorRect;
}

// Clouds are marched into a history that the scene pass resolves every frame
interface HistoryResources {
  accumulatePipeline: GPURenderPipeline;
  resolvePipeline: GPURenderPipeline;
  resolveUniformBuffer: GPUBuffer;
}

interface AtmosphereResources {
  pipeline: GPURenderPipeline;
  uniformBuffer: GPUBuffer;
  bindGroup: GPUBindGroup;
  uniforms: Float32Array;
}

interface CompositeResources {
  pipeline: GPURenderPipeline;
  uniformBuffer: GPUBuffer;
  uniforms: Float32Array;
}

// Floating-point premultiplied storage lets every weather layer share one display transform
const HDR_FORMAT: GPUTextureFormat = 'rgba16float';
const BACKGROUND_PRIMARY_STEPS = 72;
const BACKGROUND_LIGHT_STEPS = 8;

// The sky holds no detail finer than two pixels, so it is rendered small and stretched under the clouds
const ATMOSPHERE_RESOLUTION_SCALE = 0.5;

// These match REFERENCE_BOLT_* and BOLT_ROOT_OVERLAP in cloud/lightning.wgsl
const LIGHTNING_BOLT_ROOT_OVERLAP = 0.07;
const LIGHTNING_BOLT_LENGTH = 1.62 + LIGHTNING_BOLT_ROOT_OVERLAP;
const LIGHTNING_BOLT_TOP = -0.3 + LIGHTNING_BOLT_ROOT_OVERLAP;

// The pass blend constant weighs freshly marched clouds against their history
const HISTORY_BLEND: GPUBlendState = {
  color: { srcFactor: 'constant', dstFactor: 'one-minus-constant', operation: 'add' },
  alpha: { srcFactor: 'constant', dstFactor: 'one-minus-constant', operation: 'add' },
};

const EMPTY_SCISSOR: CloudScissorRect = { x: 0, y: 0, width: 0, height: 0 };

const HDR_BLEND: GPUBlendState = {
  // Every cloud shader returns premultiplied HDR so ordinary source-over blending remains valid
  color: {
    srcFactor: 'one',
    dstFactor: 'one-minus-src-alpha',
    operation: 'add',
  },
  alpha: {
    srcFactor: 'one',
    dstFactor: 'one-minus-src-alpha',
    operation: 'add',
  },
};

// Cancellation is an expected mode transition rather than a renderer failure
class HeroInitializationCancelled extends Error {}

const randomSeed = () => {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);

  // Normalize one cryptographic uint32 into the scene generator's [0, 1) seed range
  return values[0]! / 0x1_0000_0000;
};

const getDocumentSeed = () => {
  // One immutable document seed keeps every hero coherent while still varying between page loads
  const scope = globalThis as typeof globalThis & { __anrikuHeroDocumentSeed?: number };

  if (scope.__anrikuHeroDocumentSeed === undefined) {
    Object.defineProperty(scope, '__anrikuHeroDocumentSeed', {
      configurable: false,
      enumerable: false,
      writable: false,
      value: randomSeed(),
    });
  }

  return scope.__anrikuHeroDocumentSeed!;
};

const normalize = (vector: Vec3): MutableVec3 => {
  const vectorLength = Math.hypot(...vector);

  return vector.map((value) => value / vectorLength) as MutableVec3;
};

const cross = (a: Vec3, b: Vec3): MutableVec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

const scaleVector = (vector: Vec3, scale: number): MutableVec3 => [
  vector[0] * scale,
  vector[1] * scale,
  vector[2] * scale,
];

const addVectors = (a: Vec3, b: Vec3): MutableVec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

const assertShaderModule = async (
  module: GPUShaderModule,
  label: string,
  composition: ComposedWgsl,
) => {
  const compilation = await module.getCompilationInfo();
  const errors = compilation.messages.filter((message) => message.type === 'error');
  if (errors.length === 0) return;

  // Translate composed WGSL lines back to their source fragments before surfacing diagnostics
  throw new Error(
    `${label}:\n${errors
      .map((message) => {
        const source = composition.sourceLocation(message.lineNum);
        const location = source
          ? `${source.name}:${source.line}:${message.linePos}`
          : `${message.lineNum}:${message.linePos}`;

        return `${location} ${message.message}`;
      })
      .join('\n')}`,
  );
};

export async function initHeroRenderer(
  canvas: HTMLCanvasElement,
  options: HeroRendererOptions = {},
): Promise<HeroRenderer | null> {
  const host = canvas.closest('[data-hero-clouds]') as HTMLElement | null;
  const display = canvas.style.display === 'none' ? '' : canvas.style.display;
  const initialVisibility = canvas.style.visibility;
  const preset = HOME_STORM_PRESET;

  const ownedVisibility = options.visibility ? null : createFrameLoopVisibility(host ?? canvas);
  const visibility = options.visibility ?? ownedVisibility!;

  let disposed = false;
  let fallbackNotified = false;
  let readyNotified = false;
  let rendererEligible = true;
  let mode: 'webgpu' | 'fallback' | 'off' = 'off';
  let surface: CanvasSurface | null = null;
  let loop: FrameLoop | null = null;
  let removeDeviceLossListener: Cleanup = () => {};
  let removeCopyObserver: Cleanup = () => {};

  // Explicit ownership prevents device loss and page navigation from leaving large GPU allocations alive
  const textures = new Set<GPUTexture>();
  const buffers = new Set<GPUBuffer>();

  const setMode = (nextMode: 'webgpu' | 'fallback' | 'off') => {
    // One mode write keeps canvas visibility and fallback CSS in agreement
    mode = nextMode;

    canvas.style.visibility = initialVisibility;
    if (mode === 'webgpu') canvas.style.display = display;

    host?.setAttribute('data-gpu', mode === 'webgpu' ? 'on' : 'off');
  };

  const releaseResources = () => {
    // Cleanup is idempotent because cancellation and device loss can race during startup
    options.signal?.removeEventListener('abort', destroy);

    loop?.destroy();
    loop = null;

    surface?.destroy();
    surface = null;

    removeDeviceLossListener();
    removeDeviceLossListener = () => {};

    removeCopyObserver();
    removeCopyObserver = () => {};

    for (const texture of textures) texture.destroy();
    for (const buffer of buffers) buffer.destroy();

    textures.clear();
    buffers.clear();
    ownedVisibility?.destroy();
  };

  function destroy() {
    if (disposed) return;

    disposed = true;
    releaseResources();
    setMode('off');
  }

  const notifyFallback = (reason: HeroFallbackReason) => {
    setMode('fallback');
    canvas.style.display = 'none';

    // The host owns fallback startup and should receive only the first terminal failure
    if (fallbackNotified) return;
    fallbackNotified = true;
    options.onFallback?.(reason);
  };

  const fail = (reason: HeroFallbackReason) => {
    if (disposed) return;
    disposed = true;
    releaseResources();
    notifyFallback(reason);
  };

  const ensureInitializationEligible = () => {
    if (disposed || options.signal?.aborted || options.isEligible?.() === false) {
      throw new HeroInitializationCancelled();
    }
  };

  const waitForVisibleInitialization = async () => {
    if (!visibility.isVisible() && !(await visibility.waitUntilVisible(options.signal))) {
      throw new HeroInitializationCancelled();
    }

    ensureInitializationEligible();
  };

  const reducedMotion =
    typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  if (reducedMotion?.matches) {
    disposed = true;
    ownedVisibility?.destroy();
    notifyFallback('reduced-motion');

    return null;
  }

  try {
    ensureInitializationEligible();
  } catch {
    disposed = true;
    ownedVisibility?.destroy();
    setMode('off');

    return null;
  }

  try {
    options.signal?.addEventListener('abort', destroy, { once: true });
    const runtimeResult = await getGpuRuntimeResult();

    ensureInitializationEligible();

    if (!runtimeResult.runtime) {
      fail(runtimeResult.reason);

      return null;
    }

    const runtime = runtimeResult.runtime;
    const device = runtime.device;

    // WebGPU can return an invalid texture instead of throwing. Its views and bindings then
    // report validation errors. Pop both scopes before yielding the shared device to other scenes.
    const checkAllocation = async <T>(create: () => T) => {
      device.pushErrorScope('out-of-memory');
      device.pushErrorScope('validation');
      let resources: T;
      let error: GPUError | null;
      try {
        resources = create();
      } finally {
        const [validation, memory] = await Promise.all([
          device.popErrorScope(),
          device.popErrorScope(),
        ]);
        error = memory ?? validation;
      }

      if (error) throw new Error(error.message);
      return resources;
    };

    // Capability checks precede surface and volume allocation to keep fallback failure cheap
    if (!supportsHeroRequiredCapabilities(device.limits)) {
      fail('unsupported-capability');

      return null;
    }

    // Cloud placement follows the copy, which can reflow without the canvas changing size
    let layoutDirty = true;
    const invalidateLayout = () => {
      layoutDirty = true;
    };

    // A standalone canvas must stay in layout for visibility and sizing during warm-up
    canvas.style.display = display;
    canvas.style.visibility = 'hidden';
    canvas.style.background = 'transparent';
    surface = createCanvasSurface(runtime, canvas, {
      sizeSource: host ?? canvas,
      dprCap: options.dprCap ?? 1,
      maxPixels: MAX_RENDER_PIXELS,
      alphaMode: 'premultiplied',
      onResize: invalidateLayout,
    });

    if (!surface) throw new Error('The hero WebGPU canvas could not be configured.');

    removeDeviceLossListener = runtime.onDeviceLost(() => fail('device-lost'));

    const copy = host?.querySelector<HTMLElement>('[data-hero-copy]') ?? null;

    if (copy && typeof ResizeObserver === 'function') {
      const copyObserver = new ResizeObserver(invalidateLayout);

      copyObserver.observe(copy);
      removeCopyObserver = () => copyObserver.disconnect();
    }

    const measureFrame = (aspect: number): HeroFrame => {
      const hostBox = host?.getBoundingClientRect();
      const copyBox = copy?.getBoundingClientRect();

      if (!hostBox || !copyBox || hostBox.width === 0 || hostBox.height === 0) {
        return { aspect, copy: preset.layout.fallbackCopy };
      }

      return {
        aspect,
        copy: {
          left: ((copyBox.left - hostBox.left) / hostBox.width) * 2 - 1,
          right: ((copyBox.right - hostBox.left) / hostBox.width) * 2 - 1,
          top: 1 - ((copyBox.top - hostBox.top) / hostBox.height) * 2,
          bottom: 1 - ((copyBox.bottom - hostBox.top) / hostBox.height) * 2,
        },
      };
    };

    const seedOverride = getHeroSeedOverride();
    const seedPlan = resolveHeroSeedPlan(preset, seedOverride, getDocumentSeed);
    const primarySteps = 160;
    const lightSteps = 16;

    // Prefer one density channel when tier-one formats allow storage writes, otherwise use RGBA
    const densityStorageFormat: DensityStorageFormat = device.features.has('texture-formats-tier1')
      ? 'r8unorm'
      : 'rgba8unorm';

    const scenePlan = buildHeroScenePlan(preset, seedPlan);

    // Independent modules keep calm art-direction changes from altering storm density generation
    const createDensityPipelineSet = async (
      kind: CloudKind,
      subgroups = false,
    ): Promise<DensityPipelineSet> => {
      const composition = createDensityShader(kind, densityStorageFormat, subgroups);
      const module = device.createShaderModule({
        label: `hero ${kind} density synthesis`,
        code: composition.code,
      });

      await assertShaderModule(module, `Hero ${kind} density WGSL`, composition);
      ensureInitializationEligible();

      const [base, synthesis] = await Promise.all([
        device.createComputePipelineAsync({
          label: `hero ${kind} macro and noise pass`,
          layout: 'auto',
          compute: { module, entryPoint: 'generate_base' },
        }),
        device.createComputePipelineAsync({
          label: `hero ${kind} density erosion pass`,
          layout: 'auto',
          compute: { module, entryPoint: 'synthesize_density' },
        }),
      ]);

      return { base, synthesis };
    };

    const createDensityPipelines = async (kind: CloudKind) => {
      if (device.features.has('subgroups')) {
        try {
          return await createDensityPipelineSet(kind, true);
        } catch {
          // A driver can accept subgroups and still reject this shader or one of its pipelines
          ensureInitializationEligible();
        }
      }

      return createDensityPipelineSet(kind);
    };

    const createBoundsPipeline = async () => {
      const module = device.createShaderModule({
        label: 'hero density bounds',
        code: densityBoundsShader.code,
      });

      await assertShaderModule(module, 'Hero density bounds WGSL', densityBoundsShader);
      ensureInitializationEligible();

      return device.createComputePipelineAsync({
        label: 'hero density bounds',
        layout: 'auto',
        compute: { module, entryPoint: 'measure_density_bounds' },
      });
    };

    const [calmDensityPipelines, stormDensityPipelines, boundsPipeline] = await Promise.all([
      createDensityPipelines('calm'),
      createDensityPipelines('storm'),
      createBoundsPipeline(),
    ]);
    ensureInitializationEligible();

    await waitForVisibleInitialization();

    const createGeneratedVolume = (
      label: string,
      pipelines: DensityPipelineSet,
      seed: number,
      dimensions: readonly [number, number, number],
      size: {
        readonly width: number;
        readonly height: number;
        readonly depthOrArrayLayers: number;
      },
      encoder: GPUCommandEncoder,
    ): GeneratedVolume => {
      // Dawn can clear render attachments in place. On D3D12, padding each row of the calm
      // RGBA texture would otherwise push the staging buffer past WebGPU's 256 MiB default.
      const volumeUsage =
        GPUTextureUsage.STORAGE_BINDING |
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.RENDER_ATTACHMENT;

      // Base fields retain macro shape and erosion noise only until final density synthesis completes
      const baseTexture = device.createTexture({
        label: `${label} procedural base fields`,
        size,
        dimension: '3d',
        format: 'rgba8unorm',
        usage: volumeUsage,
      });
      textures.add(baseTexture);

      const boundsBuffer = device.createBuffer({
        label: `${label} occupied bounds`,
        size: 32,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.UNIFORM,
      });
      buffers.add(boundsBuffer);

      const densityTexture = device.createTexture({
        label: `${label} procedural density`,
        size,
        dimension: '3d',
        format: densityStorageFormat,
        usage: volumeUsage,
      });
      textures.add(densityTexture);

      const generationBuffer = device.createBuffer({
        label: `${label} generation parameters`,
        size: 16,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });

      buffers.add(generationBuffer);

      device.queue.writeBuffer(generationBuffer, 0, new Float32Array([seed]));

      const baseBindGroup = device.createBindGroup({
        label: `${label} macro and noise bindings`,
        layout: pipelines.base.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: generationBuffer } },
          { binding: 1, resource: baseTexture.createView({ dimension: '3d' }) },
        ],
      });
      const synthesisBindGroup = device.createBindGroup({
        label: `${label} density erosion bindings`,
        layout: pipelines.synthesis.getBindGroupLayout(0),
        entries: [
          { binding: 2, resource: baseTexture.createView({ dimension: '3d' }) },
          { binding: 3, resource: densityTexture.createView({ dimension: '3d' }) },
        ],
      });

      const dispatch: [number, number, number] = [
        // Compute entry points use 4x4x4 workgroups across the complete 3D texture
        Math.ceil(dimensions[0] / 4),
        Math.ceil(dimensions[1] / 4),
        Math.ceil(dimensions[2] / 4),
      ];

      const basePass = encoder.beginComputePass({
        label: `${label} macro and noise pass`,
      });
      basePass.setPipeline(pipelines.base);
      basePass.setBindGroup(0, baseBindGroup);
      basePass.dispatchWorkgroups(...dispatch);
      basePass.end();

      const synthesisPass = encoder.beginComputePass({
        label: `${label} density erosion pass`,
      });
      synthesisPass.setPipeline(pipelines.synthesis);
      synthesisPass.setBindGroup(0, synthesisBindGroup);
      synthesisPass.dispatchWorkgroups(...dispatch);
      synthesisPass.end();

      const densityView = densityTexture.createView({ dimension: '3d' });
      const boundsPass = encoder.beginComputePass({ label: `${label} occupied bounds` });
      boundsPass.setPipeline(boundsPipeline);
      boundsPass.setBindGroup(
        0,
        device.createBindGroup({
          layout: boundsPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: densityView },
            { binding: 1, resource: { buffer: boundsBuffer } },
          ],
        }),
      );
      boundsPass.dispatchWorkgroups(
        Math.ceil(dimensions[0] / 8),
        Math.ceil(dimensions[1] / 8),
        Math.ceil(dimensions[2] / 8),
      );
      boundsPass.end();

      return {
        baseTexture,
        densityView,
        boundsBuffer,
        generationBuffer,
      };
    };

    const destroyGenerationIntermediates = (volume: GeneratedVolume) => {
      volume.baseTexture.destroy();
      textures.delete(volume.baseTexture);

      volume.generationBuffer.destroy();
      buffers.delete(volume.generationBuffer);
    };
    const generateVolume = async (
      label: string,
      pipelines: DensityPipelineSet,
      seed: number,
      dimensions: readonly [number, number, number],
      size: {
        readonly width: number;
        readonly height: number;
        readonly depthOrArrayLayers: number;
      },
    ) => {
      await waitForVisibleInitialization();

      const encoder = device.createCommandEncoder({ label: `${label} on-load density generation` });
      const volume = await checkAllocation(() =>
        createGeneratedVolume(label, pipelines, seed, dimensions, size, encoder),
      );
      ensureInitializationEligible();

      device.queue.submit([encoder.finish()]);

      // The GPU still needs the intermediate texture and seed buffer until generation completes
      await device.queue.onSubmittedWorkDone();
      ensureInitializationEligible();

      destroyGenerationIntermediates(volume);

      return {
        densityView: volume.densityView,
        boundsBuffer: volume.boundsBuffer,
      } satisfies CloudVolume;
    };

    // Profile-specific modules share transport while retaining independent lighting and effects
    const createCloudPipelineSet = async (
      kind: CloudKind,
      composition: ComposedWgsl,
      qualities: readonly CloudQuality[],
    ): Promise<CloudPipelineSet> => {
      const module = device.createShaderModule({
        label: `hero ${kind} volumetric transport`,
        code: composition.code,
      });

      await assertShaderModule(module, `Hero ${kind} cloud WGSL`, composition);
      ensureInitializationEligible();

      const [pipelineEntries, bolt] = await Promise.all([
        Promise.all(
          qualities.map(async (quality) => {
            // Background instances use fewer ray steps but share the exact generated volume
            const background = quality === 'background';
            const pipeline = await device.createRenderPipelineAsync({
              label: `hero ${kind} ${quality} linear HDR cloud pipeline`,
              layout: 'auto',
              vertex: { module, entryPoint: 'vertex_main' },
              fragment: {
                module,
                entryPoint: 'fragment_main',
                constants: {
                  PRIMARY_STEPS: background ? BACKGROUND_PRIMARY_STEPS : primarySteps,
                  LIGHT_STEPS: background ? BACKGROUND_LIGHT_STEPS : lightSteps,
                  CLOUD_DEBUG_ACTIVE: 0,
                },

                // Lightning emission lands in its own target so history can hold it apart from steady light
                targets: [
                  { format: HDR_FORMAT, blend: HDR_BLEND },
                  { format: HDR_FORMAT, blend: HDR_BLEND },
                ],
              },
              primitive: { topology: 'triangle-list' },
            });

            return [quality, pipeline] as const;
          }),
        ),

        // The storm module also draws its bolt, which never enters history
        kind === 'storm' && preset.lightning
          ? device.createRenderPipelineAsync({
              label: 'hero lightning bolt pipeline',
              layout: 'auto',
              vertex: { module, entryPoint: 'vertex_main' },
              fragment: {
                module,
                entryPoint: 'bolt_fragment_main',
                targets: [{ format: HDR_FORMAT, blend: HDR_BLEND }],
              },
              primitive: { topology: 'triangle-list' },
            })
          : null,
      ]);

      return { byQuality: new Map(pipelineEntries), bolt };
    };

    const qualitiesForKind = (kind: CloudKind) => [
      ...new Set(
        scenePlan.scenes.filter((scene) => scene.kind === kind).map((scene) => scene.quality),
      ),
    ];
    const cloudPipelinesPromise = Promise.all([
      createCloudPipelineSet('calm', calmCloudShader, qualitiesForKind('calm')),
      createCloudPipelineSet('storm', stormCloudShader, qualitiesForKind('storm')),
    ]);

    const createAtmosphereResources = async (): Promise<AtmosphereResources> => {
      const module = device.createShaderModule({
        label: 'hero layered storm atmosphere',
        code: stormAtmosphereShader.code,
      });

      await assertShaderModule(module, 'Hero storm atmosphere WGSL', stormAtmosphereShader);
      ensureInitializationEligible();

      const pipeline = await device.createRenderPipelineAsync({
        label: 'hero storm linear HDR atmosphere pipeline',
        layout: 'auto',
        vertex: { module, entryPoint: 'vertex_main' },
        fragment: {
          module,
          entryPoint: 'atmosphere_fragment_main',
          targets: [{ format: HDR_FORMAT }],
        },
        primitive: { topology: 'triangle-list' },
      });

      ensureInitializationEligible();
      const uniformBuffer = device.createBuffer({
        label: 'hero storm atmosphere uniforms',
        size: STORM_ATMOSPHERE_UNIFORM_BYTES,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });

      buffers.add(uniformBuffer);

      return {
        pipeline,
        uniformBuffer,
        bindGroup: device.createBindGroup({
          label: 'hero storm atmosphere bindings',
          layout: pipeline.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: { buffer: uniformBuffer } }],
        }),
        uniforms: new Float32Array(STORM_ATMOSPHERE_UNIFORM_FLOATS),
      };
    };

    const createCompositeResources = async (): Promise<CompositeResources> => {
      const module = device.createShaderModule({
        label: 'hero HDR display composite',
        code: compositeShader.code,
      });

      await assertShaderModule(module, 'Hero composite WGSL', compositeShader);
      ensureInitializationEligible();

      const pipeline = await device.createRenderPipelineAsync({
        label: 'hero HDR canvas composite pipeline',
        layout: 'auto',
        vertex: { module, entryPoint: 'vertex_main' },
        fragment: {
          module,
          entryPoint: 'composite_fragment_main',
          targets: [{ format: runtime.format }],
        },
        primitive: { topology: 'triangle-list' },
      });

      ensureInitializationEligible();
      const uniformBuffer = device.createBuffer({
        label: 'hero composite uniforms',
        size: COMPOSITE_UNIFORM_BYTES,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });

      buffers.add(uniformBuffer);

      return {
        pipeline,
        uniformBuffer,
        uniforms: new Float32Array(COMPOSITE_UNIFORM_FLOATS),
      };
    };

    const createHistoryResources = async (): Promise<HistoryResources> => {
      const createPipeline = async (
        label: string,
        composition: ComposedWgsl,
        entryPoint: string,
        targets: GPUColorTargetState[],
      ) => {
        const module = device.createShaderModule({ label, code: composition.code });

        await assertShaderModule(module, `Hero ${label} WGSL`, composition);
        ensureInitializationEligible();

        return device.createRenderPipelineAsync({
          label: `hero ${label} pipeline`,
          layout: 'auto',
          vertex: { module, entryPoint: 'vertex_main' },
          fragment: { module, entryPoint, targets },
          primitive: { topology: 'triangle-list' },
        });
      };

      const [accumulatePipeline, resolvePipeline] = await Promise.all([
        createPipeline(
          'cloud history accumulation',
          cloudAccumulateShader,
          'accumulate_fragment_main',
          [
            { format: HDR_FORMAT, blend: HISTORY_BLEND },
            { format: HDR_FORMAT, blend: HISTORY_BLEND },
          ],
        ),
        createPipeline('cloud history resolve', cloudResolveShader, 'resolve_fragment_main', [
          { format: HDR_FORMAT },
        ]),
      ]);

      ensureInitializationEligible();

      const resolveUniformBuffer = device.createBuffer({
        label: 'hero cloud history resolve uniforms',
        size: RESOLVE_UNIFORM_BYTES,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });

      buffers.add(resolveUniformBuffer);

      // The flash timeline is fixed for the document, so only its time changes between frames
      device.queue.writeBuffer(
        resolveUniformBuffer,
        0,
        packResolveUniforms(new Float32Array(RESOLVE_UNIFORM_FLOATS), {
          time: 0,
          lightningEnabled: preset.lightning,
          lightningSeed: seedPlan.documentSeed,
        }),
      );

      return { accumulatePipeline, resolvePipeline, resolveUniformBuffer };
    };

    // Pipeline compilation overlaps generation, large generation temporaries remain sequential
    const generatedVolumesPromise = (async () => {
      const calmVolume = await generateVolume(
        'hero calm cloud',
        calmDensityPipelines,
        seedPlan.calmShapeSeed,
        CALM_GENERATED_DIMENSIONS,
        CALM_GENERATED_SIZE,
      );

      const stormVolume = await generateVolume(
        'hero storm cloud',
        stormDensityPipelines,
        seedPlan.stormShapeSeed,
        STORM_GENERATED_DIMENSIONS,
        STORM_GENERATED_SIZE,
      );

      return [calmVolume, stormVolume] as const;
    })();

    const finalResourcesPromise = Promise.all([
      createAtmosphereResources(),
      createCompositeResources(),
      createHistoryResources(),
    ]);

    const [
      [calmVolume, stormVolume],
      [calmCloudPipelines, stormCloudPipelines],
      [atmosphere, composite, history],
    ] = await Promise.all([generatedVolumesPromise, cloudPipelinesPromise, finalResourcesPromise]);

    ensureInitializationEligible();

    const atmosphereSampler = device.createSampler({
      label: 'hero atmosphere sampler',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
      magFilter: 'linear',
      minFilter: 'linear',
    });

    const densitySampler = device.createSampler({
      label: 'hero trilinear density sampler',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
      addressModeW: 'clamp-to-edge',
      magFilter: 'linear',
      minFilter: 'linear',
    });

    // Build an orthonormal camera basis once because every scene and scissor uses the same view
    const camera = preset.camera;
    const cameraPosition: MutableVec3 = [
      Math.cos(camera.yaw) * Math.sin(camera.pitch) * camera.distance + camera.target[0],
      Math.cos(camera.pitch) * camera.distance + camera.target[1],
      Math.sin(camera.yaw) * Math.sin(camera.pitch) * camera.distance + camera.target[2],
    ];
    const cameraForward = normalize([
      camera.target[0] - cameraPosition[0],
      camera.target[1] - cameraPosition[1],
      camera.target[2] - cameraPosition[2],
    ]);
    const cameraRight = normalize(cross(cameraForward, [0, 1, 0]));
    const cameraUp = normalize(cross(cameraRight, cameraForward));
    const sunDirection = normalize(camera.sunDirection);

    const atmosphereFov = (preset.storm.fov * Math.PI) / 180;

    const createOffset = (
      horizontal: number,
      vertical: number,
      distanceMultiplier: number,
    ): MutableVec3 => {
      // Convert authored screen and depth controls into the world-space center expected by WGSL
      const lateralOffset = scaleVector(cameraRight, horizontal);
      const forwardOffset = scaleVector(cameraForward, camera.distance * (distanceMultiplier - 1));
      const offset = addVectors(lateralOffset, forwardOffset);

      offset[1] += vertical * distanceMultiplier;

      return offset;
    };

    const pipelineForDefinition = (definition: CloudSceneDefinition) => {
      const pipelines = definition.kind === 'calm' ? calmCloudPipelines : stormCloudPipelines;

      const pipeline = pipelines.byQuality.get(definition.quality);

      if (!pipeline) {
        throw new Error(
          `A ${definition.kind} ${definition.quality} scene was requested without a matching pipeline`,
        );
      }

      return pipeline;
    };

    const createScene = (definition: CloudSceneDefinition): HeroScene => {
      const pipeline = pipelineForDefinition(definition);
      const volume = definition.kind === 'calm' ? calmVolume : stormVolume;
      const uniformBuffer = device.createBuffer({
        label: `${definition.label} uniforms`,
        size: CLOUD_UNIFORM_BYTES,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });

      buffers.add(uniformBuffer);

      // Many scene instances reuse one calm or storm density view with independent transforms
      return {
        definition,
        pipeline,
        uniformBuffer,
        bindGroup: device.createBindGroup({
          label: `${definition.label} bindings`,
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: uniformBuffer } },
            { binding: 1, resource: volume.densityView },
            { binding: 2, resource: densitySampler },
            { binding: 3, resource: { buffer: volume.boundsBuffer } },
          ],
        }),

        // The bolt reads cloud density to hide behind it, but never the occupied bounds
        boltBindGroup:
          definition.lightning && stormCloudPipelines.bolt
            ? device.createBindGroup({
                label: `${definition.label} bolt bindings`,
                layout: stormCloudPipelines.bolt.getBindGroupLayout(0),
                entries: [
                  { binding: 0, resource: { buffer: uniformBuffer } },
                  { binding: 1, resource: volume.densityView },
                  { binding: 2, resource: densitySampler },
                ],
              })
            : null,
        uniforms: new Float32Array(CLOUD_UNIFORM_FLOATS),
        scissor: EMPTY_SCISSOR,
        boltScissor: EMPTY_SCISSOR,
      };
    };

    // A bounded scene pool lets responsive layouts change active instances without reallocating per frame
    const scenes = scenePlan.scenes.map(createScene);
    const scenesByLabel = new Map(scenes.map((scene) => [scene.definition.label, scene]));

    // Freshly marched clouds and their running history each hold color plus emission
    let cloudTargets: GPUTexture[] = [];
    let freshViews: GPUTextureView[] = [];
    let historyViews: GPUTextureView[] = [];
    let accumulateBindGroup: GPUBindGroup | null = null;
    let resolveBindGroup: GPUBindGroup | null = null;
    const cloudHistory = createCloudHistory();

    let hdrTexture: GPUTexture | null = null;
    let hdrView: GPUTextureView | null = null;
    let hdrWidth = 0;
    let hdrHeight = 0;
    let atmosphereTexture: GPUTexture | null = null;
    let atmosphereView: GPUTextureView | null = null;
    let atmosphereResolution: Vec2 = [1, 1];
    let compositeBindGroup: GPUBindGroup | null = null;
    let layoutWidth = 0;
    let layoutHeight = 0;
    let activeScenes: readonly HeroScene[] = [];

    // Physical resize requires a matching HDR texture and a bind group that views the replacement
    const resizeTargets = (width: number, height: number) => {
      if (hdrTexture) {
        hdrTexture.destroy();
        textures.delete(hdrTexture);
      }

      hdrTexture = device.createTexture({
        label: 'hero resize-aware linear HDR scene',
        size: { width, height },
        format: HDR_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });

      textures.add(hdrTexture);

      hdrView = hdrTexture.createView();
      hdrWidth = width;
      hdrHeight = height;
      compositeBindGroup = device.createBindGroup({
        label: 'hero HDR composite bindings',
        layout: composite.pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: composite.uniformBuffer } },
          { binding: 1, resource: hdrView },
        ],
      });

      if (atmosphereTexture) {
        atmosphereTexture.destroy();
        textures.delete(atmosphereTexture);
      }

      atmosphereResolution = [
        Math.max(1, Math.ceil(width * ATMOSPHERE_RESOLUTION_SCALE)),
        Math.max(1, Math.ceil(height * ATMOSPHERE_RESOLUTION_SCALE)),
      ];
      atmosphereTexture = device.createTexture({
        label: 'hero atmosphere',
        size: { width: atmosphereResolution[0], height: atmosphereResolution[1] },
        format: HDR_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });

      textures.add(atmosphereTexture);

      atmosphereView = atmosphereTexture.createView();

      for (const texture of cloudTargets) {
        texture.destroy();
        textures.delete(texture);
      }

      cloudTargets = ['fresh color', 'fresh emission', 'history color', 'history emission'].map(
        (role) => {
          const texture = device.createTexture({
            label: `hero cloud ${role}`,
            size: { width, height },
            format: HDR_FORMAT,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
          });

          textures.add(texture);

          return texture;
        },
      );

      const views = cloudTargets.map((texture) => texture.createView());

      freshViews = views.slice(0, 2);
      historyViews = views.slice(2);
      accumulateBindGroup = device.createBindGroup({
        label: 'hero cloud history accumulation bindings',
        layout: history.accumulatePipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: freshViews[0]! },
          { binding: 1, resource: freshViews[1]! },
        ],
      });
      resolveBindGroup = device.createBindGroup({
        label: 'hero cloud history resolve bindings',
        layout: history.resolvePipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: history.resolveUniformBuffer } },
          { binding: 1, resource: historyViews[0]! },
          { binding: 2, resource: historyViews[1]! },
          { binding: 3, resource: atmosphereView },
          { binding: 4, resource: atmosphereSampler },
        ],
      });

      // New targets hold nothing yet
      cloudHistory.reset();
    };

    // Only allocation needs a round trip. Steady frames stay synchronous.
    let pendingTargets: Promise<void> | null = null;
    const ensureHdrTarget = () => {
      if (pendingTargets) return pendingTargets;

      const { width, height } = surface!.size;
      if (hdrTexture && width === hdrWidth && height === hdrHeight) return null;

      pendingTargets = checkAllocation(() => resizeTargets(width, height))
        .catch(() => fail(readyNotified ? 'render-error' : 'initialization-failed'))
        .finally(() => {
          pendingTargets = null;
        });
      return pendingTargets;
    };

    let productionFrameIndex = 0;
    const sceneOffsetFor = (definition: CloudSceneDefinition, width: number, height: number) => {
      const fov = (definition.fov * Math.PI) / 180;
      const distance = camera.distance * definition.distanceMultiplier;

      // screenX remains normalized across aspect ratios while localX preserves fixed world spacing
      const horizontal =
        (definition.screenX * (width / height) + definition.localX) * distance * Math.tan(fov / 2);

      return createOffset(horizontal, definition.vertical, definition.distanceMultiplier);
    };

    // The sun break follows the copy and sits at the depth of the bank behind it
    const sunBreakCenterFor = (frame: HeroFrame): Vec3 => {
      const [horizontal, vertical] = placeSunBreak(preset.sunBreak, frame);
      const reach = camera.distance * Math.tan((preset.calmAnchor.fov * Math.PI) / 360);

      return addVectors(
        addVectors(cameraPosition, scaleVector(cameraForward, camera.distance)),
        addVectors(
          scaleVector(cameraRight, horizontal * reach * frame.aspect),
          scaleVector(cameraUp, vertical * reach),
        ),
      );
    };

    const writeCloudLayoutUniforms = (
      scene: HeroScene,
      resolution: Vec2,
      sceneOffset: Vec3,
      sunBreakCenter: Vec3,
    ) => {
      const definition = scene.definition;
      const fov = (definition.fov * Math.PI) / 180;

      packCloudUniforms(scene.uniforms, {
        resolution,
        time: 0,
        seed: definition.seed,
        cameraPosition,
        fov,
        cameraRight,
        exposure: definition.exposure,
        cameraUp,
        densityScale: definition.density,
        cameraForward,
        lightningEnabled: definition.lightning,
        lightningLayer: 'all',
        sunDirection,
        sunStrength: camera.sunStrength,
        coordinateWarp: preset.animation.coordinateWarp,
        windStrength: preset.animation.windStrength,
        rayJitter: preset.animation.rayJitter,
        sceneOffset,
        motionScale: preset.animation.motionScale * definition.motionScale,
        sceneScale: definition.scale,
        yaw: definition.yaw,
        opacity: definition.opacity,
        aerialPerspective: definition.aerialPerspective,
        shapeVariant: definition.shapeVariant,
        shapeShear: definition.shapeShear,
        debugMode: 'normal',
        debugScale: 1,
        lightningSeed: seedPlan.documentSeed,

        // Storm clouds stay in their own cold light
        sunBreak:
          definition.kind === 'calm' ? { center: sunBreakCenter, preset: preset.sunBreak } : null,
      });

      device.queue.writeBuffer(scene.uniformBuffer, 0, scene.uniforms);
    };

    const writeAtmosphereLayoutUniforms = (
      resolution: Vec2,
      atmospherePreset: StormAtmospherePreset,
    ) => {
      packAtmosphereUniforms(atmosphere.uniforms, {
        resolution,
        time: 0,
        seed: preset.productionSeed,
        cameraForward,
        cameraRight,
        cameraUp,
        fov: atmosphereFov,
        sunDirection,
        sunStrength: camera.sunStrength,
        preset: atmospherePreset,
        lightningEnabled: preset.lightning,
        rainEnabled: preset.rain,
        layer: 'all',
        atmosphereLayer: 'all',
        lightningSeed: seedPlan.documentSeed,
      });

      device.queue.writeBuffer(atmosphere.uniformBuffer, 0, atmosphere.uniforms);
    };

    const writeCompositeLayoutUniforms = (resolution: Vec2) => {
      packCompositeUniforms(composite.uniforms, {
        resolution,
        exposure: preset.compositeExposure,
        frameIndex: 0,
        seed: seedOverride === null ? preset.productionSeed : seedPlan.documentSeed,
        ditherStrength: 0.72,
        gamma: 2.2,
        grade: preset.grade,
      });

      device.queue.writeBuffer(composite.uniformBuffer, 0, composite.uniforms);
    };

    const frameUniform = new Float32Array(1);

    const writeFrameFloat = (buffer: GPUBuffer, index: number, value: number) => {
      // Time and frame index occupy isolated floats, avoiding full uniform repacks every frame
      frameUniform[0] = value;

      device.queue.writeBuffer(buffer, index * Float32Array.BYTES_PER_ELEMENT, frameUniform);
    };

    const ensureSceneLayout = () => {
      const width = surface!.size.width;
      const height = surface!.size.height;

      if (!layoutDirty && width === layoutWidth && height === layoutHeight) return;

      layoutDirty = false;
      layoutWidth = width;
      layoutHeight = height;

      const resolution: Vec2 = [width, height];
      const frame = measureFrame(width / height);
      const layout = scenePlan.layout(frame);
      const sunBreakCenter = sunBreakCenterFor(frame);

      // Select from the preallocated pool only when the canvas or the copy changes
      activeScenes = layout.scenes.map((definition) => {
        const scene = scenesByLabel.get(definition.label)!;

        scene.definition = definition;

        return scene;
      });

      for (const scene of activeScenes) {
        const definition = scene.definition;
        const fov = (definition.fov * Math.PI) / 180;
        const sceneOffset = sceneOffsetFor(definition, width, height);

        const profileScale = CLOUD_PROFILE_SCALE[definition.kind];
        const [horizontalDrift, verticalDrift] = cloudMotionEnvelope(
          preset.animation,
          definition.motionScale,
        );

        writeCloudLayoutUniforms(scene, resolution, sceneOffset, sunBreakCenter);

        scene.scissor = projectCloudScissor({
          resolution,
          cameraPosition,
          cameraForward,
          cameraRight,
          cameraUp,
          fov,
          sceneOffset,
          motionEnvelope: [horizontalDrift, verticalDrift],
          volumeBounds: [
            CLOUD_AABB_SCALE[0] * profileScale[0] * definition.scale[0],
            CLOUD_AABB_SCALE[1] * profileScale[1] * definition.scale[1],
            CLOUD_AABB_SCALE[2] * profileScale[2] * definition.scale[2],
          ],
        });

        if (definition.lightning) {
          // Analytical bolts may leave the density AABB, so union their own conservative bounds
          const boltTop = LIGHTNING_BOLT_TOP * profileScale[1] * definition.scale[1];
          scene.boltScissor = unionScissorRects(
            scene.scissor,
            projectCloudScissor({
              resolution,
              cameraPosition,
              cameraForward,
              cameraRight,
              cameraUp,
              fov,
              sceneOffset: [
                sceneOffset[0],
                sceneOffset[1] + boltTop - LIGHTNING_BOLT_LENGTH * 0.5,
                sceneOffset[2],
              ],
              motionEnvelope: [horizontalDrift, verticalDrift],
              volumeBounds: [0.6, LIGHTNING_BOLT_LENGTH * 0.5 + 0.12, 0.6],
              marginPixels: 12,
            }),
          );
        }
      }

      writeAtmosphereLayoutUniforms(atmosphereResolution, layout.atmosphere);
      writeCompositeLayoutUniforms(resolution);

      // Moved clouds would ghost against their old positions
      cloudHistory.reset();
    };

    const writeFrameUniforms = (time: number, frameIndex: number, refresh: CloudRefresh) => {
      for (const scene of activeScenes) {
        writeFrameFloat(scene.uniformBuffer, 2, time);

        // Every region steps through the ray starts at its own pace, however often it is marched
        writeFrameFloat(scene.uniformBuffer, 27, refresh.sample % JITTER_CYCLE_MARCHES);
      }

      writeFrameFloat(atmosphere.uniformBuffer, 2, time);
      writeFrameFloat(history.resolveUniformBuffer, 0, time);
      writeFrameFloat(composite.uniformBuffer, 4, frameIndex);
    };

    // March part of every cloud and fold it into history
    const refreshClouds = (encoder: GPUCommandEncoder, { region, weight }: CloudRefresh) => {
      const freshPass = encoder.beginRenderPass({
        label: 'hero freshly marched clouds',
        colorAttachments: freshViews.map((view) => ({
          view,
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear' as const,
          storeOp: 'store' as const,
        })),
      });

      for (const scene of activeScenes) {
        const scissor = intersectScissorRects(scene.scissor, region);

        if (scissor.width === 0 || scissor.height === 0) continue;

        freshPass.setScissorRect(scissor.x, scissor.y, scissor.width, scissor.height);
        freshPass.setPipeline(scene.pipeline);
        freshPass.setBindGroup(0, scene.bindGroup);
        freshPass.draw(3);
      }

      freshPass.end();

      const historyPass = encoder.beginRenderPass({
        label: 'hero cloud history accumulation',
        colorAttachments: historyViews.map((view) => ({
          view,
          loadOp: 'load' as const,
          storeOp: 'store' as const,
        })),
      });

      historyPass.setPipeline(history.accumulatePipeline);
      historyPass.setBindGroup(0, accumulateBindGroup!);
      historyPass.setBlendConstant({ r: weight, g: weight, b: weight, a: weight });
      historyPass.setScissorRect(region.x, region.y, region.width, region.height);
      historyPass.draw(3);
      historyPass.end();
    };

    const submitProductionFrame = (time: number, frameIndex: number) => {
      if (disposed || !surface) return;
      surface.configureIfNeeded();
      if (ensureHdrTarget()) return;
      ensureSceneLayout();

      const refresh = cloudHistory.refreshNext(hdrWidth, hdrHeight);

      writeFrameUniforms(time, frameIndex, refresh);

      // A single encoder preserves cloud history, atmosphere, and final composite ordering
      const encoder = device.createCommandEncoder({ label: 'hero HDR frame' });

      refreshClouds(encoder, refresh);

      const atmospherePass = encoder.beginRenderPass({
        label: 'hero atmosphere',
        colorAttachments: [
          {
            view: atmosphereView!,
            clearValue: { r: 0, g: 0, b: 0, a: 0 },
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
      });

      atmospherePass.setPipeline(atmosphere.pipeline);
      atmospherePass.setBindGroup(0, atmosphere.bindGroup);
      atmospherePass.draw(3);
      atmospherePass.end();

      const scenePass = encoder.beginRenderPass({
        label: 'hero sky, cloud history, and lightning',
        colorAttachments: [
          {
            view: hdrView!,
            clearValue: { r: 0, g: 0, b: 0, a: 0 },
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
      });

      // The resolve lays the stretched sky under the clouds and covers every pixel
      scenePass.setPipeline(history.resolvePipeline);
      scenePass.setBindGroup(0, resolveBindGroup!);
      scenePass.draw(3);

      // A bolt is over within a few frames, so it marches live over the resolved clouds
      for (const scene of activeScenes) {
        const scissor = scene.boltScissor;

        if (!scene.boltBindGroup || scissor.width === 0 || scissor.height === 0) continue;

        scenePass.setScissorRect(scissor.x, scissor.y, scissor.width, scissor.height);
        scenePass.setPipeline(stormCloudPipelines.bolt!);
        scenePass.setBindGroup(0, scene.boltBindGroup);
        scenePass.draw(3);
      }

      scenePass.end();

      const compositePass = encoder.beginRenderPass({
        label: 'hero linear HDR canvas composite',
        colorAttachments: [
          {
            view: surface.context.getCurrentTexture().createView(),
            clearValue: { r: 0, g: 0, b: 0, a: 0 },
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
      });
      compositePass.setPipeline(composite.pipeline);
      compositePass.setBindGroup(0, compositeBindGroup!);
      compositePass.draw(3);
      compositePass.end();

      device.queue.submit([encoder.finish()]);
      // Exclude the hidden benchmark and the first frame prepared before activation
      if (readyNotified) options.onFrameSubmitted?.();
    };

    if (options.benchmark !== false) {
      await waitForVisibleInitialization();
      surface.configureIfNeeded();
      await ensureHdrTarget();
      ensureInitializationEligible();

      // Benchmark each representative weather phase through the same encoder used by animation
      const benchmark = await benchmarkProductionRenderer({
        benchmarkPhaseCount: STORM_BENCHMARK_TIMES.length,
        submitProductionFrame: (benchmarkFrameIndex, benchmarkPhaseIndex) =>
          submitProductionFrame(STORM_BENCHMARK_TIMES[benchmarkPhaseIndex]!, benchmarkFrameIndex),
        waitForSubmittedWork: () => device.queue.onSubmittedWorkDone(),
        preparePhase: waitForVisibleInitialization,
        onPhaseComplete: (phase, average) => {
          if (!disposed) options.onBenchmarkPhase?.(phase === 0 ? 'quiet' : 'lightning', average);
        },
      });

      ensureInitializationEligible();

      if (!benchmark.passed) {
        fail('benchmark-failed');
        return null;
      }
    }

    // Only reveal the starting frame once its cloud history has settled
    await waitForVisibleInitialization();

    try {
      surface.configureIfNeeded();
      await ensureHdrTarget();
      ensureInitializationEligible();
      ensureSceneLayout();
      cloudHistory.reset();

      for (let pass = 0; pass < HISTORY_WARMUP_PASSES; pass += 1) {
        const encoder = device.createCommandEncoder({ label: 'hero cloud history warm-up' });
        const refresh = cloudHistory.refreshAll(hdrWidth, hdrHeight);

        writeFrameUniforms(0, pass, refresh);
        refreshClouds(encoder, refresh);

        // Each pass needs its own submission because it rewrites the uniforms the last one read
        device.queue.submit([encoder.finish()]);
      }

      submitProductionFrame(0, productionFrameIndex);
      productionFrameIndex = (productionFrameIndex + 1) % 65536;

      await device.queue.onSubmittedWorkDone();
    } catch {
      fail('render-error');

      return null;
    }

    ensureInitializationEligible();

    const activate = () => {
      // Activation is reversible for layout changes, unlike terminal initialization failures
      if (!rendererEligible || disposed || mode === 'webgpu') return;

      setMode('webgpu');

      if (!readyNotified) {
        readyNotified = true;
        options.onReady?.();
      }

      options.onActivated?.();
    };

    loop = createFrameLoop(
      (_nowMs, _activeDeltaMs, activeAnimationTimeMs) => {
        submitProductionFrame(activeAnimationTimeMs / 1000, productionFrameIndex);
        productionFrameIndex = (productionFrameIndex + 1) % 65536;
      },
      {
        visibility,
        enabled: rendererEligible,
        maxFps: MAX_RENDER_FPS,
        onError: () => fail('render-error'),
      },
    );

    const setEligible = (eligible: boolean, _reason: HeroFallbackReason = 'layout') => {
      if (disposed || rendererEligible === eligible) return;

      rendererEligible = eligible;
      loop?.setEnabled(eligible);

      if (eligible) {
        activate();
        return;
      }

      // Preserve initialized GPU resources so a temporary media-query change can recover cheaply
      canvas.style.display = 'none';
      setMode('fallback');
    };

    // The completed production starting frame gates the existing fade
    activate();
    options.signal?.removeEventListener('abort', destroy);

    return { setEligible, destroy };
  } catch (error) {
    if (error instanceof HeroInitializationCancelled) {
      destroy();

      return null;
    }
    fail('initialization-failed');

    return null;
  }
}
