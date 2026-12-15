import type { GpuRuntime } from './runtime';

// Cap internal pixels independently of CSS size
export const DEFAULT_DPR_CAP = 1.75;

export interface CanvasSize {
  width: number;
  height: number;
  cssWidth: number;
  cssHeight: number;
  dpr: number;
}

export interface CanvasSurfaceOptions {
  sizeSource?: HTMLElement;
  dprCap?: number;
  maxPixels?: number;
  alphaMode?: GPUCanvasAlphaMode;
  onResize?: (size: Readonly<CanvasSize>) => void;
}

export interface CanvasSurface {
  context: GPUCanvasContext;
  size: Readonly<CanvasSize>;
  configureIfNeeded: () => boolean;
  destroy: () => void;
}

// A pixel budget can lower the ratio below one, leaving CSS to stretch the smaller canvas
export const resolveCanvasPixelRatio = (
  cssWidth: number,
  cssHeight: number,
  devicePixelRatio: number,
  dprCap: number,
  maxPixels = Number.POSITIVE_INFINITY,
) => Math.min(devicePixelRatio, dprCap, Math.sqrt(maxPixels / (cssWidth * cssHeight)));

/**
 * Keep WebGPU canvas synchronized with a host element through an explicit,
 * frame-loop-friendly configure step rather than mutating GPU state in observers.
 */
export const createCanvasSurface = (
  runtime: GpuRuntime,
  canvas: HTMLCanvasElement,
  options: CanvasSurfaceOptions = {},
): CanvasSurface | null => {
  const context = canvas.getContext('webgpu');

  if (!context) return null;

  // A host can own layout even when its canvas is absolutely positioned
  const sizeSource = options.sizeSource ?? canvas;
  const dprCap = Math.max(1, options.dprCap ?? DEFAULT_DPR_CAP);
  const alphaMode = options.alphaMode ?? 'premultiplied';
  const size: CanvasSize = { width: 0, height: 0, cssWidth: 0, cssHeight: 0, dpr: 1 };

  let configured = false;
  let dirty = true;
  let destroyed = false;

  const invalidate = () => {
    dirty = true;
  };

  // Observers invalidate immediately while the renderer chooses when GPU state may change
  const resizeObserver = new ResizeObserver(invalidate);
  resizeObserver.observe(sizeSource);

  let dprQuery: MediaQueryList | null = null;
  const onDprChange = () => {
    invalidate();
    observeDpr();
  };

  const observeDpr = () => {
    // Resolution queries describe one DPR and must be re-armed after that DPR stops matching
    dprQuery?.removeEventListener('change', onDprChange);
    dprQuery = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    dprQuery.addEventListener('change', onDprChange, { once: true });
  };
  observeDpr();

  window.addEventListener('resize', invalidate, { passive: true });
  window.addEventListener('orientationchange', invalidate);

  const configureIfNeeded = () => {
    // Pull-based configuration coalesces resize, orientation, and DPR events into one update
    if (!dirty || destroyed) return false;

    dirty = false;

    const cssWidth = Math.max(1, sizeSource.clientWidth || canvas.clientWidth || 1);
    const cssHeight = Math.max(1, sizeSource.clientHeight || canvas.clientHeight || 1);
    const dpr = resolveCanvasPixelRatio(
      cssWidth,
      cssHeight,
      window.devicePixelRatio || 1,
      dprCap,
      options.maxPixels,
    );

    // Floor physical dimensions so canvas attributes and attachment sizes remain identical
    const width = Math.max(1, Math.floor(cssWidth * dpr));
    const height = Math.max(1, Math.floor(cssHeight * dpr));

    // CSS and DPR changes still notify owners when rounding preserves physical dimensions
    const changed =
      !configured ||
      width !== size.width ||
      height !== size.height ||
      cssWidth !== size.cssWidth ||
      cssHeight !== size.cssHeight ||
      dpr !== size.dpr;

    if (!changed) return false;

    size.width = width;
    size.height = height;
    size.cssWidth = cssWidth;
    size.cssHeight = cssHeight;
    size.dpr = dpr;

    // Reconfigure only when the presentation attachment size actually changes
    if (!configured || canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      context.configure({
        device: runtime.device,
        format: runtime.format,
        alphaMode,
      });
      configured = true;
    }

    options.onResize?.(size);

    return true;
  };

  const destroy = () => {
    if (destroyed) return;

    destroyed = true;
    resizeObserver.disconnect();
    dprQuery?.removeEventListener('change', onDprChange);
    window.removeEventListener('resize', invalidate);
    window.removeEventListener('orientationchange', invalidate);

    // Unconfigure presentation resources without destroying the page-wide shared device
    if (configured) context.unconfigure();
  };

  return { context, size, configureIfNeeded, destroy };
};
