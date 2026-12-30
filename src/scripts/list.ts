// On narrow screens the categories scroll sideways. Bring the current one into view.
for (const item of document.querySelectorAll<HTMLElement>('.nav [aria-current]')) {
  const row = item.closest('ul');
  if (row && row.scrollWidth > row.clientWidth) {
    row.scrollLeft = item.offsetLeft - row.offsetLeft - (row.clientWidth - item.offsetWidth) / 2;
  }
}
