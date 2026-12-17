import { initHeroRenderer, type HeroRendererOptions } from '@anriku-ventures/webgpu-storm-clouds';
import { createFrameLoopVisibility } from '@anriku-ventures/webgpu-storm-clouds/gpu/frame-loop';
import { getGpuRuntime } from '@anriku-ventures/webgpu-storm-clouds/gpu/runtime';
import {
  MAX_AVERAGE_FRAME_COST_MS,
  type HeroFallbackReason,
} from '@anriku-ventures/webgpu-storm-clouds/policy';

const canvas = document.querySelector('canvas')!;
const status = document.querySelector<HTMLElement>('[role="status"]')!;
const benchmark = document.querySelector<HTMLElement>('#benchmark')!;
const timings = document.querySelector<HTMLElement>('#timings')!;
const average = document.querySelector<HTMLElement>('#average')!;
const slowest = document.querySelector<HTMLElement>('#slowest')!;
const wait = document.querySelector<HTMLElement>('#wait')!;
const fps = document.querySelector<HTMLElement>('#fps')!;
const playback = document.querySelector<HTMLButtonElement>('#playback')!;
const shuffle = document.querySelector<HTMLButtonElement>('#shuffle')!;
const fullscreen = document.querySelector<HTMLButtonElement>('#fullscreen')!;
const check = document.querySelector<HTMLInputElement>('#check')!;
const speedCheck = document.querySelector<HTMLLabelElement>('.speed-check')!;

const label = (button: HTMLButtonElement, text: string) => {
  button.title = text;
  button.setAttribute('aria-label', text);
};

if (document.fullscreenEnabled) {
  fullscreen.hidden = false;
  let idleTimer: number;
  const showControls = () => {
    document.body.removeAttribute('data-idle');
    clearTimeout(idleTimer);
    if (document.fullscreenElement) {
      idleTimer = window.setTimeout(() => document.body.setAttribute('data-idle', ''), 2000);
    }
  };
  fullscreen.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      fullscreen.hidden = true;
    }
  });
  document.addEventListener('fullscreenchange', () => {
    label(fullscreen, document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen');
    showControls();
  });
  document.addEventListener('pointermove', showControls);
  document.addEventListener('pointerdown', showControls);
  document.addEventListener('keydown', showControls);
}

const stillReason: Record<HeroFallbackReason, string> = {
  'reduced-motion': 'Reduced motion',
  'no-webgpu': 'WebGPU unavailable',
  'no-adapter': 'No GPU available',
  'fallback-adapter': 'Hardware acceleration unavailable',
  'unsupported-capability': 'GPU limits exceeded',
  'initialization-failed': 'Couldn’t start the renderer',
  'benchmark-failed': 'GPU check failed',
  'device-lost': 'GPU connection lost',
  'render-error': 'Rendering stopped',
  layout: 'Screen too small',
};

const page = createFrameLoopVisibility();
let paused = false;
let showResultsUntil = 0;
let queue: GPUQueue | undefined;
let sampleStart: number | undefined;
let previousFrame = 0;
let longestGap = 0;
let frames = 0;

const resetTimings = () => {
  sampleStart = undefined;
  frames = 0;
  longestGap = 0;
  fps.textContent = '';
  average.textContent = slowest.textContent = wait.textContent = '…';
};
page.subscribe(resetTimings);

const showReadings = (startup: boolean) => {
  benchmark.hidden = !startup;
  timings.hidden = startup;
  if (paused) status.textContent = startup ? 'Paused · Startup check' : 'Paused';
  else status.textContent = startup ? 'GPU check passed' : 'Live render';
};

const recordFrame = () => {
  const now = performance.now();
  if (sampleStart === undefined) {
    sampleStart = previousFrame = now;
    return;
  }

  longestGap = Math.max(longestGap, now - previousFrame);
  previousFrame = now;
  frames++;
  const elapsed = now - sampleStart;
  if (elapsed < 500) return;

  // Sample one submission without making the animation wait for the GPU
  const completion = queue?.onSubmittedWorkDone();
  fps.textContent = `${Math.round((frames * 1000) / elapsed)} FPS`;
  average.textContent = `${(elapsed / frames).toFixed(1)} ms`;
  slowest.textContent = `${longestGap.toFixed(1)} ms`;
  if (!benchmark.hidden && now >= showResultsUntil) showReadings(false);
  sampleStart = now;
  longestGap = frames = 0;

  // Discard a late result if the page was hidden, paused or moved to another sample
  completion?.then(
    () => {
      if (sampleStart === now) wait.textContent = `${(performance.now() - now).toFixed(1)} ms`;
    },
    () => {
      if (sampleStart === now) wait.textContent = '—';
    },
  );
};

const showPlayback = () => {
  if (!paused || check.checked) resetTimings();
  else fps.textContent = '';
  document.body.dataset.state = paused ? 'paused' : 'live';
  showReadings(check.checked && (paused || performance.now() < showResultsUntil));
  label(playback, paused ? 'Resume' : 'Pause');
};

shuffle.addEventListener('click', () => location.reload());
document.querySelector('#limit')!.textContent = `${MAX_AVERAGE_FRAME_COST_MS} ms`;

const options: HeroRendererOptions = {
  // Pause the frame loop without hiding the canvas or regenerating the clouds
  visibility: {
    ...page,
    isVisible: () => !paused && page.isVisible(),
    subscribe(update) {
      const unsubscribe = page.subscribe(update);
      const toggle = () => {
        paused = !paused;
        showPlayback();
        update();
      };
      playback.addEventListener('click', toggle);
      return () => {
        playback.removeEventListener('click', toggle);
        unsubscribe();
      };
    },
  },
  onBenchmarkPhase(phase, average) {
    if (phase === 'quiet') status.textContent = 'Checking lightning';
    const reading = document.getElementById(phase)!;
    const slow = average > MAX_AVERAGE_FRAME_COST_MS;
    reading.toggleAttribute('data-slow', slow);
    // Keep a narrow miss distinguishable from a passing result at the limit
    const rounded = average.toFixed(1);
    const time = slow && Number(rounded) === MAX_AVERAGE_FRAME_COST_MS ? `>${rounded}` : rounded;
    reading.textContent = Number.isFinite(average) ? `${time} ms` : 'Unavailable';
  },
  onFrameSubmitted: recordFrame,
  onReady() {
    playback.hidden = false;
    shuffle.hidden = false;
    // Let people read both results while the first frames are already moving
    showResultsUntil = check.checked ? performance.now() + 4000 : 0;
    showPlayback();
  },
  onFallback(reason) {
    resetTimings();
    if (reason !== 'benchmark-failed') {
      speedCheck.hidden = true;
      page.destroy();
    }
    timings.hidden = true;
    benchmark.hidden = reason !== 'benchmark-failed';
    playback.hidden = true;
    shuffle.hidden = reason !== 'benchmark-failed';
    document.body.dataset.state = 'still';
    status.textContent = `Still image · ${stillReason[reason]}`;
  },
};

let session: AbortController | undefined;

async function startSky() {
  // Restart in this document to keep the same sky, even when retrying a failed check
  session?.abort();
  session = new AbortController();
  const { signal } = session;
  paused = false;
  resetTimings();
  delete document.body.dataset.state;
  playback.hidden = shuffle.hidden = timings.hidden = true;
  benchmark.hidden = !check.checked;
  for (const reading of benchmark.querySelectorAll('dd:not(#limit)')) {
    reading.textContent = '…';
    reading.removeAttribute('data-slow');
  }
  status.textContent = check.checked ? 'Checking WebGPU' : 'Preparing sky';

  const renderer = await initHeroRenderer(canvas, { ...options, signal, benchmark: check.checked });
  if (!renderer) return;
  signal.addEventListener('abort', renderer.destroy, { once: true });
  queue = (await getGpuRuntime())?.device.queue;
}

// Keep the choice across New sky reloads without changing another tab's defaults
check.checked = history.state?.speedCheck !== false;
speedCheck.hidden = false;
check.addEventListener('change', () => {
  history.replaceState({ speedCheck: check.checked }, '');
  void startSky();
});
await startSky();
