import { describe, expect, test } from 'bun:test';
import {
  advanceFramePacing,
  createFrameLoop,
  createFrameLoopVisibility,
  createFramePacingState,
  pauseFramePacing,
  type FrameLoopVisibility,
} from './frame-loop';

const simulateRafCadence = (refreshRate: number) => {
  const pacing = createFramePacingState(120);
  const intervalMs = 1000 / refreshRate;
  let submissions = 0;
  let activeAnimationTimeMs = 0;

  for (let callback = 0; callback < refreshRate; callback += 1) {
    const frame = advanceFramePacing(pacing, callback * intervalMs, 120);
    activeAnimationTimeMs = frame.activeAnimationTimeMs;
    if (frame.shouldRender) submissions += 1;
  }

  return { submissions, activeAnimationTimeMs };
};

describe('frame pacing', () => {
  test('renders every browser callback through 120 Hz without treating cadence as failure', () => {
    for (const refreshRate of [60, 75, 90, 120]) {
      expect(simulateRafCadence(refreshRate).submissions).toBe(refreshRate);
    }
  });

  test('caps high-refresh presentation near 120 submissions per second', () => {
    for (const refreshRate of [144, 165, 240]) {
      expect(simulateRafCadence(refreshRate).submissions).toBeWithin(119, 121);
    }
  });

  test('keeps evenly spaced submissions when the browser rounds frame timestamps', () => {
    for (const [refreshRate, cap] of [
      [60, 60],
      [120, 60],
      [120, 120],
      [240, 120],
    ] as const) {
      const pacing = createFramePacingState(cap);
      const rendered: number[] = [];

      for (let frame = 0; frame < refreshRate; frame += 1) {
        const timestamp = Math.round((frame * 1000) / refreshRate);
        if (advanceFramePacing(pacing, timestamp, cap).shouldRender) rendered.push(frame);
      }

      expect(rendered).toEqual(
        Array.from({ length: cap }, (_, frame) => frame * (refreshRate / cap)),
      );
    }
  });

  test('keeps animation time cadence-independent', () => {
    for (const refreshRate of [60, 90, 120, 144, 165, 240]) {
      const { activeAnimationTimeMs } = simulateRafCadence(refreshRate);
      expect(activeAnimationTimeMs).toBeCloseTo(1000 - 1000 / refreshRate, 5);
    }
  });

  test('preserves active time across a pause and renders immediately after resume', () => {
    const pacing = createFramePacingState(120);
    advanceFramePacing(pacing, 0, 120);
    advanceFramePacing(pacing, 16, 120);
    const activeBeforePause = pacing.activeAnimationTimeMs;

    pauseFramePacing(pacing, 120);
    const resumed = advanceFramePacing(pacing, 10_000, 120);

    expect(resumed.shouldRender).toBe(true);
    expect(resumed.activeDeltaMs).toBe(0);
    expect(resumed.activeAnimationTimeMs).toBe(activeBeforePause);
  });
});

describe('frame-loop lifecycle', () => {
  test('keeps one RAF, pauses submissions, resumes once, and removes its subscription', () => {
    let visible = true;
    const listeners = new Set<() => void>();

    const visibility: FrameLoopVisibility = {
      isVisible: () => visible,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      waitUntilVisible: async () => visible,
      destroy: () => {},
    };

    const callbacks = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;

    const originalRequest = globalThis.requestAnimationFrame;
    const originalCancel = globalThis.cancelAnimationFrame;

    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      configurable: true,
      value: (callback: FrameRequestCallback) => {
        const id = nextRafId;
        nextRafId += 1;
        callbacks.set(id, callback);
        return id;
      },
    });

    Object.defineProperty(globalThis, 'cancelAnimationFrame', {
      configurable: true,
      value: (id: number) => callbacks.delete(id),
    });

    try {
      let submissions = 0;
      let throwOnRender = false;
      const errors: unknown[] = [];

      const loop = createFrameLoop(
        () => {
          if (throwOnRender) throw new Error('render failed');
          submissions += 1;
        },
        { visibility, maxFps: 120, onError: (error) => errors.push(error) },
      );

      expect(callbacks.size).toBe(1);
      loop.setEnabled(true);
      expect(callbacks.size).toBe(1);

      const first = [...callbacks.entries()][0]!;

      callbacks.delete(first[0]);
      first[1](0);
      expect(submissions).toBe(1);
      expect(callbacks.size).toBe(1);

      visible = false;
      for (const listener of listeners) listener();
      expect(callbacks.size).toBe(0);

      visible = true;
      for (const listener of listeners) listener();
      expect(callbacks.size).toBe(1);

      for (const listener of listeners) listener();
      expect(callbacks.size).toBe(1);

      throwOnRender = true;
      const failing = [...callbacks.entries()][0]!;

      callbacks.delete(failing[0]);
      failing[1](16);
      expect(errors).toHaveLength(1);
      expect(callbacks.size).toBe(0);
      expect(listeners.size).toBe(0);

      loop.destroy();
      expect(callbacks.size).toBe(0);
      expect(listeners.size).toBe(0);
    } finally {
      Object.defineProperty(globalThis, 'requestAnimationFrame', {
        configurable: true,
        value: originalRequest,
      });

      Object.defineProperty(globalThis, 'cancelAnimationFrame', {
        configurable: true,
        value: originalCancel,
      });
    }
  });

  test('disconnects its observer, removes visibility handling, and settles pending waits', async () => {
    class FakeDocument extends EventTarget {
      visibilityState: DocumentVisibilityState = 'visible';
      visibilityListeners = 0;

      override addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        if (type === 'visibilitychange') this.visibilityListeners += 1;
        super.addEventListener(type, listener);
      }

      override removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        if (type === 'visibilitychange') this.visibilityListeners -= 1;
        super.removeEventListener(type, listener);
      }
    }

    let observerCallback: IntersectionObserverCallback = () => {};
    let observerDisconnected = false;

    class FakeIntersectionObserver {
      constructor(callback: IntersectionObserverCallback) {
        observerCallback = callback;
      }

      observe() {}

      disconnect() {
        observerDisconnected = true;
      }
    }

    const fakeDocument = new FakeDocument();
    const target = {} as Element;

    const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const originalObserver = Object.getOwnPropertyDescriptor(globalThis, 'IntersectionObserver');

    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: fakeDocument,
    });

    Object.defineProperty(globalThis, 'IntersectionObserver', {
      configurable: true,
      value: FakeIntersectionObserver,
    });

    try {
      const visibility = createFrameLoopVisibility(target, { pauseDuringScroll: true });

      expect(visibility.isVisible()).toBe(false);
      observerCallback(
        [
          { target, isIntersecting: false } as IntersectionObserverEntry,
          { target, isIntersecting: true } as IntersectionObserverEntry,
        ],
        {} as IntersectionObserver,
      );
      expect(visibility.isVisible()).toBe(true);

      fakeDocument.dispatchEvent(new Event('scroll'));
      expect(visibility.isVisible()).toBe(false);
      const settled = visibility.waitUntilVisible();
      fakeDocument.dispatchEvent(new Event('scrollend'));
      expect(visibility.isVisible()).toBe(false);
      fakeDocument.dispatchEvent(new Event('scroll'));
      expect(await settled).toBe(true);

      fakeDocument.visibilityState = 'hidden';
      fakeDocument.dispatchEvent(new Event('visibilitychange'));
      expect(visibility.isVisible()).toBe(false);

      observerCallback(
        [{ target, isIntersecting: false } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
      fakeDocument.visibilityState = 'visible';
      fakeDocument.dispatchEvent(new Event('visibilitychange'));
      expect(visibility.isVisible()).toBe(false);

      observerCallback(
        [{ target, isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
      expect(visibility.isVisible()).toBe(true);

      fakeDocument.visibilityState = 'hidden';
      fakeDocument.dispatchEvent(new Event('visibilitychange'));
      const pending = visibility.waitUntilVisible();

      visibility.destroy();

      expect(await pending).toBe(false);
      expect(observerDisconnected).toBe(true);
      expect(fakeDocument.visibilityListeners).toBe(0);
    } finally {
      if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
      else delete (globalThis as { document?: Document }).document;

      if (originalObserver) {
        Object.defineProperty(globalThis, 'IntersectionObserver', originalObserver);
      } else {
        delete (globalThis as { IntersectionObserver?: typeof IntersectionObserver })
          .IntersectionObserver;
      }
    }
  });
});
