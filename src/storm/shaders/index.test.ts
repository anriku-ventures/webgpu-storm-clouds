import { describe, expect, test } from 'bun:test';
import { createDensityShader, type DensityStorageFormat } from './index';

describe('density storage format specialization', () => {
  for (const kind of ['calm', 'storm'] as const) {
    for (const storageFormat of [
      'r8unorm',
      'rgba8unorm',
    ] as const satisfies readonly DensityStorageFormat[]) {
      test(`specializes ${kind} density storage as ${storageFormat}`, () => {
        const { code } = createDensityShader(kind, storageFormat);

        expect(code).toContain(`texture_storage_3d<${storageFormat}, write>`);
        expect(code).not.toContain('DENSITY_STORAGE_FORMAT');
      });
    }
  }
});
