import demo from '../demo/index.html';
import { buildDemo } from './standalone.ts';

const server = Bun.serve({
  hostname: '127.0.0.1',
  routes: {
    '/': demo,
    // Bun serves the manifest here but doesn't bundle the icons it references.
    '/_bun/asset/web-app-manifest-192x192.png': Bun.file('demo/icons/web-app-manifest-192x192.png'),
    '/_bun/asset/web-app-manifest-512x512.png': Bun.file('demo/icons/web-app-manifest-512x512.png'),
    '/clouds.html': async () =>
      new Response((await buildDemo()).standalone, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Disposition': 'attachment; filename="clouds.html"',
          'Cache-Control': 'no-store',
        },
      }),
  },
});

console.log(`WebGPU storm clouds at ${server.url}`);
