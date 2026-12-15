import demo from '../demo/index.html';
import { buildStandaloneDemo } from './standalone.ts';

const server = Bun.serve({
  hostname: '127.0.0.1',
  routes: {
    '/': demo,
    '/clouds.html': async () =>
      new Response(await buildStandaloneDemo(), {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Disposition': 'attachment; filename="clouds.html"',
          'Cache-Control': 'no-store',
        },
      }),
  },
});

console.log(`WebGPU storm clouds at ${server.url}`);
