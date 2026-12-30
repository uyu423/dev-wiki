// The language menu is a plain <details>. This adds what readers expect from a menu:
// Escape, a click elsewhere or moving on with Tab closes it.
const menu = document.querySelector<HTMLDetailsElement>('[data-langs]');

if (menu) {
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !menu.open) return;
    const inside = menu.contains(document.activeElement);
    menu.open = false;
    if (inside) menu.querySelector('summary')?.focus();
  });
  document.addEventListener('pointerdown', (event) => {
    if (!menu.contains(event.target as Node)) menu.open = false;
  });
  menu.addEventListener('focusout', (event) => {
    if (event.relatedTarget && !menu.contains(event.relatedTarget as Node)) menu.open = false;
  });
  // The browser may show this page again, as it was left, after "Back"
  addEventListener('pagehide', () => {
    menu.open = false;
  });
}

export {};
