import { readFileSync } from 'node:fs';
import { programs } from '../demo/programs.ts';
import { buildStandaloneDemo } from './standalone.ts';

const license = readFileSync('LICENSE', 'utf8');
const renderer = await Bun.build({
  entrypoints: ['src/storm/renderer.ts'],
  target: 'browser',
  banner: `/*!\n${license}*/`,
});
if (renderer.outputs.length !== 1) throw new Error('Expected one renderer module');

const standalone = await buildStandaloneDemo();
await Bun.write('dist/index.html', standalone);
await Bun.write('dist/clouds.html', standalone);
await Bun.write('dist/clouds.js', renderer.outputs[0]!);
await Bun.write('dist/LICENSE', license);
for (const { name, source } of programs) await Bun.write(`dist/${name}.wgsl`, source.code);
console.log(`Built the demo, browser module and ${programs.length} WGSL shaders in dist/`);
