export interface GpuRuntime {
  device: GPUDevice;
  format: GPUTextureFormat;
  onDeviceLost: (listener: (info: GPUDeviceLostInfo) => void) => () => void;
}

export type GpuRuntimeFailureReason =
  | 'no-webgpu'
  | 'no-adapter'
  | 'fallback-adapter'
  | 'initialization-failed';

export type GpuRuntimeResult =
  | { runtime: GpuRuntime; reason: null }
  | { runtime: null; reason: GpuRuntimeFailureReason };

export type AdapterRequestResult =
  | { adapter: GPUAdapter; reason: null }
  | { adapter: null; reason: GpuRuntimeFailureReason };

// One runtime and one in-flight promise deduplicate adapter requests across every scene
let activeRuntime: GpuRuntime | null = null;
let runtimePromise: Promise<GpuRuntimeResult> | null = null;

// Software adapters turn an ambient effect into sustained CPU work, so prefer lightweight fallback
export const isFallbackGpuAdapter = (adapter: GPUAdapter) =>
  adapter.info.isFallbackAdapter === true;

export const requestGpuAdapter = async (gpu?: GPU): Promise<AdapterRequestResult> => {
  if (!gpu) return { adapter: null, reason: 'no-webgpu' };

  try {
    // Let the browser choose power preference because it understands the active display and platform
    const adapter = await gpu.requestAdapter();

    if (!adapter) return { adapter: null, reason: 'no-adapter' };

    if (isFallbackGpuAdapter(adapter)) {
      return { adapter: null, reason: 'fallback-adapter' };
    }

    return { adapter, reason: null };
  } catch {
    // Adapter errors are terminal for this attempt but a later request may recover
    return { adapter: null, reason: 'initialization-failed' };
  }
};

const requestRenderingDevice = async (adapter: GPUAdapter, gpu: GPU): Promise<GPUDevice> => {
  const optionalFeatures = (['timestamp-query', 'texture-formats-tier1'] as const).filter(
    (feature) => adapter.features.has(feature),
  );
  const featureSets: GPUFeatureName[][] = [];

  // The density shaders share a 27-point neighborhood across the first 32-lane ballot word
  if (
    adapter.features.has('subgroups') &&
    (adapter.info.subgroupMinSize ?? 0) >= 32 &&
    gpu.wgslLanguageFeatures.has('subgroup_uniformity')
  ) {
    featureSets.push([...optionalFeatures, 'subgroups']);
  }
  if (optionalFeatures.length > 0) featureSets.push(optionalFeatures);

  for (const requiredFeatures of featureSets) {
    try {
      return await adapter.requestDevice({ requiredFeatures });
    } catch {
      // Some drivers reject a combination of individually advertised features
    }
  }
  return adapter.requestDevice();
};

const createRuntime = async (): Promise<GpuRuntimeResult> => {
  const gpu = typeof navigator === 'undefined' ? undefined : navigator.gpu;
  const adapterResult = await requestGpuAdapter(gpu);

  if (!adapterResult.adapter) return { runtime: null, reason: adapterResult.reason };

  // Track provisional ownership so partial initialization can release a created device
  let deviceToRelease: GPUDevice | null = null;

  try {
    const device = await requestRenderingDevice(adapterResult.adapter, gpu!);
    deviceToRelease = device;

    const lossListeners = new Set<(info: GPUDeviceLostInfo) => void>();
    let lossInfo: GPUDeviceLostInfo | null = null;

    const runtime: GpuRuntime = {
      device,
      format: gpu!.getPreferredCanvasFormat(),
      onDeviceLost: (listener) => {
        if (lossInfo) {
          // Late subscribers receive the cached reason just like listeners present at loss time
          queueMicrotask(() => {
            try {
              listener(lossInfo!);
            } catch {
              // Match the live fan-out below: one scene cannot break another
            }
          });

          return () => {};
        }

        lossListeners.add(listener);

        return () => lossListeners.delete(listener);
      },
    };

    void device.lost.then((info) => {
      lossInfo = info;

      // Device loss invalidates the singleton so future scenes can request a fresh runtime
      if (activeRuntime?.device === device) {
        activeRuntime = null;
        runtimePromise = null;
      }

      for (const listener of lossListeners) {
        try {
          listener(info);
        } catch {
          /**
           * A scene's loss handler must not prevent other scenes from falling back.
           * Renderers own their own diagnostics and cleanup paths.
           */
        }
      }

      lossListeners.clear();
    });

    // Publish only after every fallible runtime property has been resolved
    activeRuntime = runtime;
    deviceToRelease = null;

    return { runtime, reason: null };
  } catch {
    /**
     * Device creation can succeed even if a later runtime step, such as preferred-format
     * discovery, fails. Nothing else can own this device yet.
     */
    deviceToRelease?.destroy();

    return { runtime: null, reason: 'initialization-failed' };
  }
};

/**
 * Returns the page-wide WebGPU runtime. Renderers share this device so adding a
 * scene does not create another adapter/device pair.
 */
export const getGpuRuntimeResult = (): Promise<GpuRuntimeResult> => {
  if (activeRuntime) return Promise.resolve({ runtime: activeRuntime, reason: null });

  if (!runtimePromise) {
    runtimePromise = createRuntime().then((result) => {
      // Clear failed attempts so a transient browser or driver failure remains retryable
      if (!result.runtime) runtimePromise = null;

      return result;
    });
  }

  return runtimePromise;
};

export const getGpuRuntime = async (): Promise<GpuRuntime | null> =>
  (await getGpuRuntimeResult()).runtime;
