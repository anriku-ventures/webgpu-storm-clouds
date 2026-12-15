type Cleanup = () => void;

// Cap tab-resume deltas so animation state cannot jump after a suspended frame loop
export const MAX_FRAME_DELTA_MS = 50;
// Browser frame timestamps can be rounded to the nearest millisecond
const FRAME_INTERVAL_TOLERANCE_MS = 1;
const SCROLL_SETTLE_MS = 120;

export interface FrameLoopVisibility {
  isVisible: () => boolean;
  subscribe: (listener: () => void) => Cleanup;
  waitUntilVisible: (signal?: AbortSignal) => Promise<boolean>;
  destroy: () => void;
}

export interface FramePacingState {
  previousRafTimeMs: number | null;
  previousRenderedActiveTimeMs: number | null;
  renderAccumulatorMs: number;
  activeAnimationTimeMs: number;
}

export interface FramePacingResult {
  shouldRender: boolean;
  activeAnimationTimeMs: number;
  activeDeltaMs: number;
}

export interface FrameLoopOptions {
  visibilityTarget?: Element;
  visibility?: FrameLoopVisibility;
  enabled?: boolean;
  onError?: (error: unknown) => void;
  maxFps?: number;
}

export interface FrameLoop {
  setEnabled: (enabled: boolean) => void;
  destroy: () => void;
}

const notifyListeners = (listeners: ReadonlySet<() => void>) => {
  for (const listener of listeners) listener();
};

/**
 * One visibility source can be shared by mutually exclusive renderers for the
 * same host, avoiding duplicate observers while retaining independent loops.
 */
export const createFrameLoopVisibility = (
  target?: Element,
  { pauseDuringScroll = false } = {},
): FrameLoopVisibility => {
  let documentVisible = document.visibilityState === 'visible';
  let intersecting = target ? false : true;
  let scrolling = false;
  let scrollTimer: ReturnType<typeof setTimeout> | undefined;
  let destroyed = false;
  const listeners = new Set<() => void>();

  const isVisible = () => !destroyed && documentVisible && intersecting && !scrolling;

  // Notify subscribers only when the combined document and element state crosses a boundary
  const update = (
    nextDocumentVisible: boolean,
    nextIntersecting: boolean,
    nextScrolling = scrolling,
  ) => {
    const wasVisible = isVisible();

    documentVisible = nextDocumentVisible;
    intersecting = nextIntersecting;
    scrolling = nextScrolling;

    if (wasVisible !== isVisible()) notifyListeners(listeners);
  };

  const onVisibilityChange = () => {
    update(document.visibilityState === 'visible', intersecting);
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  const resumeAfterScroll = () => update(documentVisible, intersecting, false);
  const onScroll = () => {
    update(documentVisible, intersecting, true);
    clearTimeout(scrollTimer);
    // Wheel input can emit scrollend after every tick in a continuous gesture
    scrollTimer = setTimeout(resumeAfterScroll, SCROLL_SETTLE_MS);
  };
  if (pauseDuringScroll) {
    document.addEventListener('scroll', onScroll, { passive: true });
  }

  // IntersectionObserver prevents offscreen GPU work without giving every renderer an observer
  const intersectionObserver =
    target && typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(
          (entries) => {
            const entry = entries.at(-1);
            update(documentVisible, entry?.isIntersecting ?? false);
          },
          { root: null, threshold: 0 },
        )
      : null;
  if (target && intersectionObserver) intersectionObserver.observe(target);
  // Missing IntersectionObserver should not disable rendering on an otherwise supported browser
  else if (target) intersecting = true;

  const subscribe = (listener: () => void) => {
    if (destroyed) return () => {};

    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  const waitUntilVisible = (signal?: AbortSignal) => {
    if (destroyed || signal?.aborted) return Promise.resolve(false);
    if (isVisible()) return Promise.resolve(true);

    // One subscription handles visibility, destruction, and abort without leaking listeners
    return new Promise<boolean>((resolve) => {
      let settled = false;

      const finish = (visible: boolean) => {
        if (settled) return;

        settled = true;
        removeListener();
        signal?.removeEventListener('abort', onAbort);
        resolve(visible);
      };

      const onChange = () => {
        if (isVisible()) finish(true);
        else if (destroyed) finish(false);
      };

      const onAbort = () => finish(false);
      const removeListener = subscribe(onChange);

      signal?.addEventListener('abort', onAbort, { once: true });
    });
  };

  const destroy = () => {
    if (destroyed) return;

    destroyed = true;
    intersectionObserver?.disconnect();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    if (pauseDuringScroll) {
      document.removeEventListener('scroll', onScroll);
      clearTimeout(scrollTimer);
    }

    // Wake pending waits before clearing listeners so they can settle with false
    notifyListeners(listeners);
    listeners.clear();
  };

  return { isVisible, subscribe, waitUntilVisible, destroy };
};

/**
 * Tracks animation time separately from browser callback time so pauses and an
 * optional presentation cap cannot distort motion.
 */
export const createFramePacingState = (maxFps?: number): FramePacingState => ({
  previousRafTimeMs: null,
  previousRenderedActiveTimeMs: null,

  // Prefill one interval so a newly enabled loop can present immediately
  renderAccumulatorMs: maxFps ? 1000 / Math.max(1, maxFps) : 0,
  activeAnimationTimeMs: 0,
});

export const pauseFramePacing = (state: FramePacingState, maxFps?: number) => {
  // Preserve animation time while resetting wall-clock and rendered-frame anchors
  state.previousRafTimeMs = null;
  state.previousRenderedActiveTimeMs = null;
  state.renderAccumulatorMs = maxFps ? 1000 / Math.max(1, maxFps) : 0;
};

export const advanceFramePacing = (
  state: FramePacingState,
  nowMs: number,
  maxFps?: number,
): FramePacingResult => {
  const renderIntervalMs = maxFps ? 1000 / Math.max(1, maxFps) : 0;
  const rawDeltaMs =
    state.previousRafTimeMs === null ? 0 : Math.max(0, nowMs - state.previousRafTimeMs);

  // Clamping wall-clock gaps keeps active animation time monotonic without resume jumps
  const activeRafDeltaMs = Math.min(rawDeltaMs, MAX_FRAME_DELTA_MS);

  state.previousRafTimeMs = nowMs;
  state.activeAnimationTimeMs += activeRafDeltaMs;
  state.renderAccumulatorMs += activeRafDeltaMs;

  if (renderIntervalMs > 0) {
    const elapsedIntervals = Math.floor(
      (state.renderAccumulatorMs + FRAME_INTERVAL_TOLERANCE_MS) / renderIntervalMs,
    );
    if (elapsedIntervals < 1) {
      return {
        shouldRender: false,
        activeAnimationTimeMs: state.activeAnimationTimeMs,
        activeDeltaMs: 0,
      };
    }

    // Carry early frames as a small debt so rounding never drifts above the cap
    state.renderAccumulatorMs -= elapsedIntervals * renderIntervalMs;
  }

  // Skipped callbacks accumulate into the next rendered delta instead of slowing animation
  const activeDeltaMs =
    state.previousRenderedActiveTimeMs === null
      ? 0
      : Math.max(0, state.activeAnimationTimeMs - state.previousRenderedActiveTimeMs);
  state.previousRenderedActiveTimeMs = state.activeAnimationTimeMs;

  return {
    shouldRender: true,
    activeAnimationTimeMs: state.activeAnimationTimeMs,
    activeDeltaMs,
  };
};

/**
 * A requestAnimationFrame loop gated by explicit eligibility plus shared page
 * and element visibility. Active time excludes every paused interval.
 */
export const createFrameLoop = (
  render: (nowMs: number, activeDeltaMs: number, activeAnimationTimeMs: number) => void,
  options: FrameLoopOptions = {},
): FrameLoop => {
  // A supplied visibility source is borrowed while an implicit one belongs to this loop
  const ownedVisibility = options.visibility
    ? null
    : createFrameLoopVisibility(options.visibilityTarget);

  const visibility = options.visibility ?? ownedVisibility!;
  const pacing = createFramePacingState(options.maxFps);

  let rafId: number | null = null;
  let enabled = options.enabled ?? true;
  let destroyed = false;

  const shouldRender = () => enabled && visibility.isVisible() && !destroyed;

  const schedule = () => {
    // rafId is both the cancellation handle and the one-pending-frame guard
    if (rafId !== null || !shouldRender()) return;

    rafId = requestAnimationFrame(onAnimationFrame);
  };

  const stop = () => {
    if (rafId !== null) cancelAnimationFrame(rafId);

    rafId = null;

    // Reset pacing anchors so visibility pauses cannot leak wall-clock time into animation
    pauseFramePacing(pacing, options.maxFps);
  };

  const reconcile = () => {
    if (shouldRender()) schedule();
    else stop();
  };

  function onAnimationFrame(nowMs: number) {
    rafId = null;
    if (!shouldRender()) return;

    const frame = advanceFramePacing(pacing, nowMs, options.maxFps);
    if (frame.shouldRender) {
      try {
        render(nowMs, frame.activeDeltaMs, frame.activeAnimationTimeMs);
      } catch (error) {
        // Tear down scheduling before handing a render failure back to its owner
        destroy();
        options.onError?.(error);
        return;
      }
    }

    schedule();
  }

  const removeVisibilityListener = visibility.subscribe(reconcile);

  const setEnabled = (nextEnabled: boolean) => {
    if (destroyed || enabled === nextEnabled) return;

    enabled = nextEnabled;
    reconcile();
  };

  function destroy() {
    if (destroyed) return;

    destroyed = true;
    stop();
    removeVisibilityListener();

    // Shared visibility may serve another loop, so destroy only an implicitly owned source
    ownedVisibility?.destroy();
  }

  reconcile();

  return { setEnabled, destroy };
};
