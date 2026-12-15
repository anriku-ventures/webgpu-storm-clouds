import { expect, spyOn, test } from 'bun:test';
import * as canvasSurface from '../gpu/canvas';
import * as gpu from '../gpu/runtime';
import { initHeroRenderer } from './renderer';

const canvas = { closest: () => null, style: {} } as unknown as HTMLCanvasElement;
const visibility = {
  isVisible: () => true,
  waitUntilVisible: async () => true,
  subscribe: () => () => {},
  destroy() {},
};

function installDevice(device: GPUDevice) {
  const runtime = spyOn(gpu, 'getGpuRuntimeResult').mockResolvedValue({
    runtime: { device, format: 'bgra8unorm', onDeviceLost: () => () => {} },
    reason: null,
  });
  const surface = spyOn(canvasSurface, 'createCanvasSurface').mockReturnValue({
    destroy() {},
  } as canvasSurface.CanvasSurface);

  return () => {
    surface.mockRestore();
    runtime.mockRestore();
  };
}

test('cancelling pending shader validation starts no further GPU compilation', async () => {
  const standalone = {
    closest: () => null,
    style: { display: 'block', visibility: '' },
  } as unknown as HTMLCanvasElement;
  const started = Promise.withResolvers<void>();
  const validation = Promise.withResolvers<{ messages: [] }>();
  const requests: string[] = [];

  const device = {
    features: new Set(['subgroups']),
    limits: { maxTextureDimension3D: 2048 },
    createShaderModule: ({ label }: GPUShaderModuleDescriptor) => {
      requests.push(label!);
      started.resolve();
      return { getCompilationInfo: () => validation.promise };
    },
    createComputePipelineAsync: async ({ label }: GPUComputePipelineDescriptor) => {
      requests.push(label!);
      return {};
    },
  } as unknown as GPUDevice;
  const restore = installDevice(device);

  try {
    const controller = new AbortController();
    const initializing = initHeroRenderer(standalone, {
      visibility,
      signal: controller.signal,
    });

    await started.promise;
    // The canvas itself is the observer target until a host is supplied
    expect(standalone.style.display).toBe('block');
    expect(standalone.style.visibility).toBe('hidden');
    requests.length = 0;

    controller.abort();
    validation.resolve({ messages: [] });

    expect(await initializing).toBeNull();
    expect(standalone.style.visibility).toBe('');
    expect(requests).toEqual([]);
  } finally {
    restore();
  }
});

test('a failed volume leaves no scene allocations when pending pipelines finish', async () => {
  const live = new Set<string>();
  const created: string[] = [];

  const allocate = ({ label }: { label: string }) => {
    created.push(label);
    if (label.endsWith('generation parameters')) throw new Error('Volume allocation failed');
    live.add(label);
    return { destroy: () => live.delete(label) };
  };

  const compilation = Promise.withResolvers<{ getBindGroupLayout: () => object }>();
  const device = {
    features: new Set(),
    limits: { maxTextureDimension3D: 2048 },
    pushErrorScope() {},
    popErrorScope: async () => null,
    createTexture: allocate,
    createBuffer: allocate,
    createCommandEncoder: () => ({}),
    createShaderModule: () => ({ getCompilationInfo: async () => ({ messages: [] }) }),
    createComputePipelineAsync: async () => ({}),
    createRenderPipelineAsync: () => compilation.promise,
    createBindGroup: () => ({}),
  } as unknown as GPUDevice;
  const restore = installDevice(device);

  const originalTextureUsage = globalThis.GPUTextureUsage;
  const originalBufferUsage = globalThis.GPUBufferUsage;
  Object.assign(globalThis, { GPUTextureUsage: {}, GPUBufferUsage: {} });

  try {
    const reasons: string[] = [];
    const renderer = await initHeroRenderer(canvas, {
      visibility,
      onFallback: (reason) => reasons.push(reason),
    });

    expect(renderer).toBeNull();
    expect(reasons).toEqual(['initialization-failed']);
    expect(created).toContain('hero calm cloud generation parameters');

    compilation.resolve({ getBindGroupLayout: () => ({}) });
    await Bun.sleep(0);

    expect([...live]).toEqual([]);
  } finally {
    compilation.resolve({ getBindGroupLayout: () => ({}) });
    if (originalTextureUsage) globalThis.GPUTextureUsage = originalTextureUsage;
    else Reflect.deleteProperty(globalThis, 'GPUTextureUsage');
    if (originalBufferUsage) globalThis.GPUBufferUsage = originalBufferUsage;
    else Reflect.deleteProperty(globalThis, 'GPUBufferUsage');
    restore();
  }
});

function installVolumeDevice(outOfMemory = false) {
  const submitted: string[] = [];
  const volumeTextures: GPUTextureDescriptor[] = [];
  const firstVolume = Promise.withResolvers<void>();
  const volumeComplete = Promise.withResolvers<void>();
  const scopes: GPUErrorFilter[] = [];

  const resource = () => ({ destroy() {}, createView: () => ({}) });
  const pipeline = () => ({ getBindGroupLayout: () => ({}) });
  const device = {
    features: new Set(),
    limits: { maxTextureDimension3D: 2048 },
    pushErrorScope: (filter: GPUErrorFilter) => scopes.push(filter),
    popErrorScope: async () =>
      scopes.pop() === 'out-of-memory' && outOfMemory
        ? { message: 'Texture allocation failed' }
        : null,
    createTexture: (descriptor: GPUTextureDescriptor) => {
      if (descriptor.dimension === '3d') volumeTextures.push(descriptor);
      return resource();
    },
    createBuffer: resource,
    createBindGroup: () => ({}),
    createShaderModule: () => ({ getCompilationInfo: async () => ({ messages: [] }) }),
    createComputePipelineAsync: async () => pipeline(),
    createRenderPipelineAsync: async () => pipeline(),
    createCommandEncoder: ({ label }: GPUCommandEncoderDescriptor) => ({
      beginComputePass: () => ({
        setPipeline() {},
        setBindGroup() {},
        dispatchWorkgroups() {},
        end() {},
      }),
      finish: () => label,
    }),
    queue: {
      writeBuffer() {},
      submit: (commands: string[]) => {
        submitted.push(...commands);
        firstVolume.resolve();
      },
      onSubmittedWorkDone: () => volumeComplete.promise,
    },
  } as unknown as GPUDevice;
  const restore = installDevice(device);

  const textureUsage = globalThis.GPUTextureUsage;
  const bufferUsage = globalThis.GPUBufferUsage;
  Object.assign(globalThis, {
    GPUTextureUsage: { TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 },
    GPUBufferUsage: {},
  });
  return {
    submitted,
    volumeTextures,
    firstVolume,
    volumeComplete,
    scopes,
    cleanup() {
      volumeComplete.resolve();
      if (textureUsage) globalThis.GPUTextureUsage = textureUsage;
      else Reflect.deleteProperty(globalThis, 'GPUTextureUsage');
      if (bufferUsage) globalThis.GPUBufferUsage = bufferUsage;
      else Reflect.deleteProperty(globalThis, 'GPUBufferUsage');
      restore();
    },
  };
}

test('Dawn can clear both calm cloud textures in place with RGBA density', async () => {
  const { firstVolume, volumeTextures, cleanup } = installVolumeDevice();
  const controller = new AbortController();
  const initializing = initHeroRenderer(canvas, { visibility, signal: controller.signal });

  try {
    await firstVolume.promise;
    expect(volumeTextures).toHaveLength(2);
    for (const texture of volumeTextures) {
      expect(texture.format).toBe('rgba8unorm');
      expect(texture.usage & GPUTextureUsage.RENDER_ATTACHMENT).toBeTruthy();
    }
  } finally {
    controller.abort();
    cleanup();
    await initializing;
  }
});

test.each([true, false])(
  'a GPU allocation error stops submission with benchmark=%s',
  async (benchmark) => {
    const { submitted, scopes, cleanup } = installVolumeDevice(true);
    const reasons: string[] = [];
    try {
      const renderer = await initHeroRenderer(canvas, {
        benchmark,
        visibility,
        onFallback: (reason) => reasons.push(reason),
      });

      expect(renderer).toBeNull();
      expect(reasons).toEqual(['initialization-failed']);
      expect(submitted).toEqual([]);
      expect(scopes).toEqual([]);
    } finally {
      cleanup();
    }
  },
);

test('leaving the hero between volume generations defers the storm submission', async () => {
  const { submitted, firstVolume, volumeComplete, cleanup } = installVolumeDevice();
  const visibleAgain = Promise.withResolvers<boolean>();
  let visible = true;
  const controller = new AbortController();

  try {
    const initializing = initHeroRenderer(canvas, {
      signal: controller.signal,
      visibility: {
        ...visibility,
        isVisible: () => visible,
        waitUntilVisible: () => (visible ? Promise.resolve(true) : visibleAgain.promise),
      },
    });

    await firstVolume.promise;
    visible = false;
    volumeComplete.resolve();
    await Bun.sleep(0);

    expect(submitted).toEqual(['hero calm cloud on-load density generation']);

    controller.abort();
    visibleAgain.resolve(false);

    expect(await initializing).toBeNull();
  } finally {
    controller.abort();
    visibleAgain.resolve(false);
    cleanup();
  }
});
