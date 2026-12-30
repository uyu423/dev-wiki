// Menus are plain <details>. This adds what readers expect from a menu:
// Escape, a click elsewhere or moving on with Tab closes it.
const menus = document.querySelectorAll<HTMLDetailsElement>('[data-menu]');

for (const menu of menus) {
  menu.addEventListener('focusout', (event) => {
    if (event.relatedTarget && !menu.contains(event.relatedTarget as Node)) menu.open = false;
  });
}
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  for (const menu of menus) {
    if (!menu.open) continue;
    const inside = menu.contains(document.activeElement);
    menu.open = false;
    if (inside) menu.querySelector('summary')?.focus();
  }
});
document.addEventListener('pointerdown', (event) => {
  for (const menu of menus) if (!menu.contains(event.target as Node)) menu.open = false;
});
// The browser may show this page again, as it was left, after "Back"
addEventListener('pagehide', () => {
  for (const menu of menus) menu.open = false;
});

export {};
