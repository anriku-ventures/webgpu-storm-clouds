import { describe, expect, test } from 'bun:test';
import { requestGpuAdapter } from './runtime';

const adapter = (fallback = false) =>
  ({ info: { isFallbackAdapter: fallback } }) as unknown as GPUAdapter;

describe('WebGPU adapter selection', () => {
  test('uses no forced power preference', async () => {
    const calls: unknown[][] = [];
    const selectedAdapter = adapter();
    const gpu = {
      requestAdapter: (...args: unknown[]) => {
        calls.push(args);
        return Promise.resolve(selectedAdapter);
      },
    } as unknown as GPU;

    expect(await requestGpuAdapter(gpu)).toEqual({ adapter: selectedAdapter, reason: null });
    expect(calls).toEqual([[]]);
  });

  test('reports missing WebGPU and missing adapters', async () => {
    expect(await requestGpuAdapter()).toEqual({ adapter: null, reason: 'no-webgpu' });

    const gpu = {
      requestAdapter: () => Promise.resolve(null),
    } as unknown as GPU;

    expect(await requestGpuAdapter(gpu)).toEqual({ adapter: null, reason: 'no-adapter' });
  });

  test('rejects software fallback adapters', async () => {
    const gpu = {
      requestAdapter: () => Promise.resolve(adapter(true)),
    } as unknown as GPU;

    expect(await requestGpuAdapter(gpu)).toEqual({
      adapter: null,
      reason: 'fallback-adapter',
    });
  });

  test('fails safely when adapter selection throws', async () => {
    const gpu = {
      requestAdapter: () => Promise.reject(new Error('adapter failed')),
    } as unknown as GPU;

    expect(await requestGpuAdapter(gpu)).toEqual({
      adapter: null,
      reason: 'initialization-failed',
    });
  });
});
