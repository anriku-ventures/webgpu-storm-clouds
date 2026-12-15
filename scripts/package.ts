import { $ } from 'bun';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { bundle } from 'typack';
import {
  name,
  version,
  description,
  keywords,
  homepage,
  repository,
  license,
  author,
  exports as sourceExports,
} from '../package.json';

const output = resolve('build/webgpu-storm-clouds.tgz');
const work = mkdtempSync(join(tmpdir(), 'webgpu-storm-clouds-'));
const types = join(work, 'types');
const pkg = join(work, 'package');

try {
  // The default import needs only the browser's built-in types
  await $`bun run tsc -p tsconfig.json --noEmit false --declaration --emitDeclarationOnly --rootDir . --outDir ${types}`;
  const result = bundle({ cwd: types, input: [join(types, 'src/storm/renderer.d.ts')] });
  const declarations = result.output[0]?.code;
  if (!declarations || result.warnings.length) {
    throw new Error(
      `Could not bundle renderer types: ${result.warnings.map((w) => w.message).join('\n')}`,
    );
  }

  // Keep the source imports available to builds that process WGSL themselves
  const manifest = {
    name,
    version,
    description,
    keywords,
    homepage,
    repository,
    license,
    author,
    type: 'module',
    main: './clouds.js',
    types: './clouds.d.ts',
    exports: { ...sourceExports, '.': { types: './clouds.d.ts', default: './clouds.js' } },
  };
  mkdirSync(pkg);
  await Bun.write(join(pkg, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
  await Bun.write(join(pkg, 'clouds.d.ts'), declarations);
  copyFileSync('dist/clouds.js', join(pkg, 'clouds.js'));
  copyFileSync('LICENSE', join(pkg, 'LICENSE'));
  copyFileSync('README.md', join(pkg, 'README.md'));

  for (const file of new Bun.Glob('src/**/*.{ts,wgsl}').scanSync()) {
    if (file.endsWith('.test.ts')) continue;
    const target = join(pkg, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(file, target);
  }

  mkdirSync('build', { recursive: true });
  await $`bun pm pack --ignore-scripts --filename ${output}`.cwd(pkg);
} finally {
  rmSync(work, { recursive: true, force: true });
}
