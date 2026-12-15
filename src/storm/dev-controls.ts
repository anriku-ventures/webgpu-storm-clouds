export const getHeroSeedOverride = () => {
  if (!import.meta.env?.DEV) return null;

  // One development-only seed is enough to reproduce a random composition
  const value = Number.parseFloat(
    new URLSearchParams(window.location.search).get('hero-seed') ?? '',
  );

  return Number.isFinite(value) ? value : null;
};
