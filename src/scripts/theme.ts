// The first value is set by the inline script in Base.astro, before the first paint.
const KEY = 'dev-wiki-theme';
const root = document.documentElement;
const system = matchMedia('(prefers-color-scheme:dark)');

const stored = (): string | null => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

const apply = (theme: string): void => {
  if (root.dataset.theme === theme) return;
  root.dataset.theme = theme;
  dispatchEvent(new Event('themechange'));
};

document.querySelector('[data-theme-toggle]')?.addEventListener('click', () => {
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Private mode: the choice lasts for this page.
  }
  apply(next);
});

system.addEventListener('change', () => {
  if (!stored()) apply(system.matches ? 'dark' : 'light');
});

// Another tab changed the theme.
addEventListener('storage', (event) => {
  if (event.key === KEY && event.newValue) apply(event.newValue);
});
