import { cpSync, readFileSync } from 'node:fs';
import { programs } from '../demo/programs.ts';
import { buildDemo } from './standalone.ts';

const license = readFileSync('LICENSE', 'utf8');
const renderer = await Bun.build({
  entrypoints: ['src/storm/renderer.ts'],
  target: 'browser',
  banner: `/*!\n${license}*/`,
});
if (renderer.outputs.length !== 1) throw new Error('Expected one renderer module');

const { index, standalone } = await buildDemo();
cpSync('demo/icons', 'dist/icons', { recursive: true });
await Bun.write('dist/index.html', index);
await Bun.write('dist/clouds.html', standalone);
await Bun.write('dist/clouds.js', renderer.outputs[0]!);
await Bun.write('dist/LICENSE', license);
for (const { name, source } of programs) await Bun.write(`dist/${name}.wgsl`, source.code);
console.log(`Built the demo, browser module and ${programs.length} WGSL shaders in dist/`);
