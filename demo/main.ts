export {};

const shader = new URLSearchParams(location.search).get('shader');

if (shader === null) {
  await import('./sky.ts');
} else {
  // Reading the source works without requesting a GPU or running the animation
  const template = document.querySelector<HTMLTemplateElement>('#viewer')!;
  const download = template.content.querySelector<HTMLAnchorElement>('.get')!;
  if (location.protocol === 'file:') download.remove();
  else if (!document.body.hasAttribute('data-standalone')) download.href = './clouds.html';
  document.body.className = 'viewer';
  document.body.replaceChildren(template.content);
  const { showShader } = await import('./viewer.ts');
  await showShader(shader);
}
