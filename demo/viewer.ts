import { createHighlighterCore } from '@shikijs/core';
import { createJavaScriptRegexEngine } from '@shikijs/engine-javascript';
import wgsl from '@shikijs/langs/wgsl';
import theme from '@shikijs/themes/github-dark-default';
import { version } from '../package.json';
import { programs } from './programs.ts';

const highlight = async (source: string) => {
  const highlighter = await createHighlighterCore({
    themes: [theme],
    langs: [wgsl],
    engine: createJavaScriptRegexEngine(),
  });
  const html = highlighter.codeToHtml(source, { lang: 'wgsl', theme: theme.name! });
  highlighter.dispose();
  return html;
};

export async function showShader(name: string) {
  const selected =
    programs.find((program) => program.name === name) ??
    programs.find((program) => program.name === 'storm-cloud')!;
  const { code, ranges } = selected.source;
  const filename = `${selected.name}.wgsl`;
  document.title = `${filename} · WebGPU storm clouds`;
  document.querySelector('.version')!.textContent = `v${version}`;
  document.querySelector('h1')!.textContent = filename;
  document.querySelector('.info p')!.textContent = selected.description;

  const nav = document.querySelector('nav')!;
  const mobile = document.querySelector<HTMLSelectElement>('#mobile')!;
  for (const [title, items] of Object.entries(Object.groupBy(programs, (item) => item.group))) {
    const section = document.createElement('section');
    const heading = document.createElement('h2');
    heading.textContent = title;
    section.append(heading);
    const group = document.createElement('optgroup');
    group.label = title;
    for (const item of items!) {
      const link = document.createElement('a');
      link.textContent = item.label;
      link.href = `?shader=${item.name}`;
      if (item === selected) link.setAttribute('aria-current', 'page');
      section.append(link);
      group.append(new Option(`${item.name}.wgsl`, link.href, false, item === selected));
    }
    nav.append(section);
    mobile.append(group);
  }
  mobile.onchange = () => location.assign(mobile.value);
  const current = nav.querySelector<HTMLElement>('[aria-current]')!;
  if (current.getBoundingClientRect().bottom > innerHeight) {
    document.querySelector('aside')!.scrollTop = current.offsetTop - 70;
  }

  const download = document.querySelector<HTMLAnchorElement>('.download')!;
  download.download = filename;
  download.href = URL.createObjectURL(new Blob([code], { type: 'text/wgsl' }));
  const copy = document.querySelector<HTMLButtonElement>('#copy')!;
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code);
      copy.textContent = 'Copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(document.querySelector('code')!);
      getSelection()?.removeAllRanges();
      getSelection()?.addRange(range);
      copy.textContent = 'Selected';
    }
    setTimeout(() => {
      copy.textContent = 'Copy';
    }, 1600);
  };

  const listing = document.querySelector<HTMLElement>('.listing')!;
  // Shiki adds an empty row for a trailing newline. Keep that newline in the copied source.
  listing.innerHTML = await highlight(code.replace(/\n$/, ''));
  const lines = listing.querySelectorAll('.line');
  lines.forEach((line, index) => {
    const number = index + 1;
    const link = document.createElement('a');
    line.id = `L${number}`;
    link.href = `#${line.id}`;
    link.dataset.n = String(number);
    link.tabIndex = -1;
    link.ariaLabel = `Line ${number}`;
    line.prepend(link);
  });
  listing.querySelector('code')!.append('\n');
  document.querySelector('.count')!.textContent = `${lines.length.toLocaleString('en-US')} lines`;

  const jump = document.querySelector<HTMLSelectElement>('#sections')!;
  for (const part of ranges) jump.add(new Option(part.name, `L${part.firstLine - 1}`));
  jump.onchange = () => {
    if (!jump.value) return;
    location.hash = jump.value;
    document.getElementById(jump.value)?.scrollIntoView();
    jump.selectedIndex = 0;
  };
  document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
