# WebGPU storm clouds

[![npm version](https://img.shields.io/npm/v/@anriku-ventures/webgpu-storm-clouds?logo=npm)](https://www.npmjs.com/package/@anriku-ventures/webgpu-storm-clouds)

When we started [Anriku](https://anriku.com), we expected to spend a fair bit of time working with
Google Cloud. We underestimated how much time we'd spend on the other kind.

![Sunlit clouds on the left and a fork of lightning below a dark storm cloud on the right](clouds.jxl)

[Try the demo](https://anriku-ventures.github.io/webgpu-storm-clouds/) or
[download clouds.html](https://github.com/anriku-ventures/webgpu-storm-clouds/releases/latest/download/clouds.html)
and open it in your browser. The demo and the WGSL viewer both work offline.

If you've seen a painting on our homepage, your graphics card may already have drawn the same
lightning bolt seven times.

We [test the same sky](src/storm/policy.ts) in quiet weather and again 2.413 seconds into the
animation, just as the lightning strikes a second time. In each case we give the GPU two frames to
warm up and time the next five. If either run averages more than 15 ms per frame, we stick with the
painting.

We're quite fond of the clouds. Hopefully you'll scroll past them, though.

## Try the demo

The demo runs the same check. If your GPU misses the 15 ms cutoff, turn off _Speed check_ to try the
same sky anyway. _New sky_ changes the weather and remembers your setting.

For the first four seconds of the animation, you can see how long each frame took on average with
and without lightning. Pause to see those numbers again.

After that, the numbers in the bottom left update twice a second. _Frame avg_ and _Slowest_ show the
average and longest gaps between frames we sent to the GPU. _Queue wait_ measures the time from
submitting a frame until the browser tells us the GPU has finished the work in its queue. That can
include several frames.

Go fullscreen and leave the mouse alone for two seconds to hide the UI.

## Read the WGSL

Choose _View WGSL_ to read, copy or download the shaders we send to the GPU. The viewer works even
if your browser doesn't support WebGPU.

To see how we draw the lightning, open
[`storm-cloud.wgsl`](https://anriku-ventures.github.io/webgpu-storm-clouds/?shader=storm-cloud) and
choose `cloud/lightning.wgsl` under _Jump to source_. We
[assemble each shader](src/storm/shaders/assembly.ts) from [smaller files](src/storm/shaders/).

## Use the renderer

[Download clouds.js](https://github.com/anriku-ventures/webgpu-storm-clouds/releases/latest/download/clouds.js)
and save it next to your HTML file. It includes the shaders. Add this where you want the clouds to
appear.

```html
<canvas aria-hidden="true" style="display: block; width: 100%; height: 100dvh"></canvas>
<script type="module">
  import { initHeroRenderer } from './clouds.js';

  const canvas = document.querySelector('canvas');
  const clouds = await initHeroRenderer(canvas);
</script>
```

Serve the page over HTTPS or on localhost. Put a background image behind the canvas. We hide the
canvas if the visitor prefers reduced motion, WebGPU is unavailable, the GPU runs out of memory or
the speed check fails.

To skip the speed check, pass `{ benchmark: false }` as the second argument to `initHeroRenderer`.
We still check what the GPU supports and respect the visitor's reduced motion setting.

Call `clouds?.destroy()` when you remove the canvas.

### With npm

```sh
npm install @anriku-ventures/webgpu-storm-clouds
```

The package includes the shaders and TypeScript definitions. You don't need a WGSL loader.

```js
import { initHeroRenderer } from '@anriku-ventures/webgpu-storm-clouds';

const clouds = await initHeroRenderer(document.querySelector('canvas'));
```

### If you process WGSL yourself

We optimize the shaders when we build [anriku.com](https://anriku.com). The npm package includes the
original TypeScript and WGSL files. If your build handles TypeScript and loads `.wgsl` files as
text, import `/source`.

```ts
import { initHeroRenderer } from '@anriku-ventures/webgpu-storm-clouds/source';
```

Use `/shaders/assembly` to assemble the shaders yourself. The canvas, animation loop and WebGPU
device helpers live under `/gpu/canvas`, `/gpu/frame-loop` and `/gpu/runtime`. We share one device
across several effects on [anriku.com](https://anriku.com).

## How it works

We use WebGPU to draw the clouds in real time. The GPU generates two 3D textures, one for the
[white clouds](src/storm/shaders/density/calm-profile.wgsl) and one for the
[storm](src/storm/shaders/density/storm-profile.wgsl). Each stores the density of the cloud at
different points inside it. To shade a pixel, we follow a ray through the cloud and work out how
much light reaches us along the way.

That's expensive, and the clouds barely move between frames. We split the view into
[six vertical strips](src/storm/cloud-history.ts), redraw one per frame, and blend it with what we
drew there last time.

A lightning bolt can come and go before we get back to the first strip. We
[draw it separately](src/storm/shaders/cloud/bolt-entry.wgsl) on every frame.

## Build from source

If you have Node.js and npm, you can run [Bun](https://bun.com) through `npx` without installing it
globally. From the repository root, install the dependencies and start the demo.

```sh
npx --allow-scripts=bun bun@latest install --frozen-lockfile
npx --allow-scripts=bun bun@latest run demo
```

Open the local URL Bun prints. If you only want the standalone files, run this in place of the
second command.

```sh
npx --allow-scripts=bun bun@latest run build
```

The build writes `clouds.html`, `clouds.js` and a separate `.wgsl` file for each shader to `dist/`.

npm 12 skips Bun's install script unless you allow it, which is what `--allow-scripts=bun` does.
Older versions of npm don't need the flag, and some warn that they don't know it.

If you already have Bun installed or use `nix develop path:.`, replace
`npx --allow-scripts=bun bun@latest` with `bun`.

## License

If you use the clouds on your site, please link back to [anriku.com](https://anriku.com). You don't
have to, but we'd love to see where the clouds drift to.

[MIT](LICENSE) © 2026 Anriku Ventures OÜ

The demo uses [Anriku Sans Wordmark](demo/fonts/NOTICE.txt) under the
[SIL Open Font License 1.1](demo/fonts/OFL.txt).
