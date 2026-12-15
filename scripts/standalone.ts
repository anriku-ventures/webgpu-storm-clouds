import { readdirSync, readFileSync } from 'node:fs';

export async function buildStandaloneDemo() {
  const demo = await Bun.build({
    entrypoints: ['demo/index.html'],
    target: 'browser',
    minify: true,
    metafile: true,
  });

  // Include the wordmark and syntax highlighter notices in the standalone file
  const notices = new Set([
    readFileSync('LICENSE', 'utf8'),
    readFileSync('demo/fonts/NOTICE.txt', 'utf8'),
    readFileSync('demo/fonts/OFL.txt', 'utf8'),
  ]);
  const packages = new Set(
    Object.keys(demo.metafile!.inputs).map(
      (path) => path.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0],
    ),
  );
  for (const pkg of [...packages].sort()) {
    if (!pkg) continue;
    const name = readdirSync(pkg).find((file) => /^license(\.md|\.txt)?$/i.test(file));
    if (name) notices.add(readFileSync(`${pkg}/${name}`, 'utf8'));
  }

  const html = demo.outputs.find((file) => file.path.endsWith('.html'));
  const css = demo.outputs.find((file) => file.path.endsWith('.css'));
  const js = demo.outputs.find((file) => file.path.endsWith('.js'));
  if (!html || !css || !js || demo.outputs.length !== 3) {
    throw new Error('Expected one HTML file, one stylesheet and one script for the demo');
  }

  const styles = await css.text();
  const script = (await js.text()).replace(/<\/script/gi, '<\\/script');
  return new HTMLRewriter()
    .on('link[rel=stylesheet]', {
      element(tag) {
        tag.replace(`<style>${styles}</style>`, { html: true });
      },
    })
    .on('script[src]', {
      element(tag) {
        tag.replace(`<script type="module">${script}</script>`, { html: true });
      },
    })
    .on('body', {
      element(tag) {
        tag.setAttribute('data-standalone', '');
        tag.append(`<!--\n${[...notices].join('\n').replaceAll('-->', '--&gt;')}-->`, {
          html: true,
        });
      },
    })
    .transform(await html.text());
}
