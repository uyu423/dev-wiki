import type { PostStrings } from '../components/PostPage.astro';

const $ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => from.querySelector<T>(selector);
const $$ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => [
  ...from.querySelectorAll<T>(selector),
];
const root = document.documentElement;
const strings = JSON.parse($('#_strings')?.textContent ?? '{}') as PostStrings;

const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

// ---- Copy code ----
for (const button of $$('.md .copy')) {
  button.addEventListener('click', async () => {
    const lines = $$('.line', button.closest('.code') ?? document).map((line) => line.textContent);
    button.textContent = (await copyText(lines.join('\n'))) ? strings.copyOk : strings.copyFailed;
    setTimeout(() => (button.textContent = strings.copy), 1600);
  });
}

// ---- Share ----
const shareGroup = $('.share');
const shareStatus = $('.share [role=status]');
const address = (): string => location.href.split('#')[0] ?? '';
const title = (): string => $('h1')?.textContent.trim() ?? '';
let copiedTimer = 0;
const shareBy: Record<string, () => unknown> = {
  copy: async () => {
    const isCopied = await copyText(address());
    const button = $('[data-share=copy]');
    clearTimeout(copiedTimer);
    button?.classList.toggle('ok', isCopied);
    if (shareStatus) {
      // A failure is shown and stays, because the reader has to do something
      shareStatus.classList.toggle('sr', isCopied);
      shareStatus.textContent = isCopied ? strings.linkCopied : strings.linkFailed;
    }
    copiedTimer = window.setTimeout(() => {
      button?.classList.remove('ok');
      if (isCopied && shareStatus) shareStatus.textContent = '';
    }, 3000);
  },
  // Rejected when the reader closes the sheet
  native: () => navigator.share({ title: title(), url: address() }).catch(() => undefined),
  x: () => open(`https://x.com/intent/post?text=${encodeURIComponent(title())}&url=${encodeURIComponent(address())}`, '_blank', 'noopener'),
  linkedin: () => open(`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(address())}`, '_blank', 'noopener'),
};
for (const button of $$('[data-share]')) button.addEventListener('click', () => void shareBy[button.dataset.share ?? '']?.());
// On phones and tablets the sheet of the system knows the apps of the reader. It replaces the two sites.
if ('share' in navigator && matchMedia('(pointer:coarse)').matches) {
  for (const button of $$('[data-share]', shareGroup ?? document)) {
    if (button.dataset.share !== 'copy') button.hidden = button.dataset.share !== 'native';
  }
}

// ---- Table of contents panel on narrow screens ----
const side = $('#_side');
const sideButton = $('[data-side-toggle]');
const setSide = (isOpen: boolean): void => {
  if (!side || !sideButton) return;
  side.classList.toggle('open', isOpen);
  sideButton.setAttribute('aria-expanded', String(isOpen));
  document.body.style.overflow = isOpen ? 'hidden' : '';
  const label = $('span', sideButton);
  if (label) label.textContent = isOpen ? strings.close : strings.toc;
};
sideButton?.addEventListener('click', () => setSide(!side?.classList.contains('open')));
side?.addEventListener('click', (event) => {
  if ((event.target as Element).closest('a')) setSide(false);
});
addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && side?.classList.contains('open')) {
    setSide(false);
    sideButton?.focus();
  }
});
// The panel only exists on narrow screens: do not leave the page locked after turning a tablet.
matchMedia('(max-width:900px)').addEventListener('change', () => setSide(false));

// The button hides while reading down and comes back when scrolling up.
let lastY = scrollY;
addEventListener(
  'scroll',
  () => {
    if (Math.abs(scrollY - lastY) < 8) return;
    sideButton?.classList.toggle('away', scrollY > lastY && !side?.classList.contains('open'));
    lastY = scrollY;
  },
  { passive: true },
);

// ---- Code, tables and diagrams that are wider than the column ----
const markEdge = (box: HTMLElement): void => {
  const isWide = box.scrollWidth - box.clientWidth > 1;
  box.classList.toggle('more', isWide && box.scrollLeft < box.scrollWidth - box.clientWidth - 2);
  if (isWide) box.tabIndex = 0;
  const figure = box.closest('.code');
  if (!figure) return;
  let button = $('.wrap-btn', figure);
  if (isWide && !button) {
    button = document.createElement('button');
    button.setAttribute('type', 'button');
    button.className = 'wrap-btn';
    button.textContent = strings.wrap;
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      button?.setAttribute('aria-pressed', String(figure.classList.toggle('folded')));
      markEdge(box);
    });
    $('.copy', figure)?.before(button);
  }
  if (button) button.hidden = !isWide && !figure.classList.contains('folded');
};
const resized = new ResizeObserver((entries) => {
  for (const { target } of entries) markEdge(target as HTMLElement);
});
const boxes = $$('.md .code pre, .md .table-wrap, .md .mermaid-fig');
for (const box of boxes) {
  box.addEventListener('scroll', () => markEdge(box), { passive: true });
  resized.observe(box);
}
// A font that arrives late changes the width of the text, but not the size of the box.
document.fonts.addEventListener('loadingdone', () => boxes.forEach(markEdge));

// ---- The section being read ----
const headings = $$('.md h2[id]:not(.fn-title), .md h3[id]');
const items = $$('[data-toc] li');
let current: HTMLElement | undefined;
const spy = (): void => {
  // Just below a heading that was jumped to. Lower, and an h3 right after its h2 would win.
  const line = parseInt(getComputedStyle(root).scrollPaddingTop) + 30;
  let heading = headings[0];
  for (const h of headings) if (h.getBoundingClientRect().top <= line) heading = h;
  if (innerHeight + scrollY >= root.scrollHeight - 4) heading = headings.at(-1);
  if (!heading || heading === current) return;
  current = heading;
  const idOf = (item: HTMLElement) => decodeURIComponent($<HTMLAnchorElement>('a', item)?.hash.slice(1) ?? '');
  const parent = items.find((item) => idOf(item) === heading.id)?.dataset.parent;
  for (const item of items) {
    const id = idOf(item);
    item.classList.toggle('in', id === parent);
    item.classList.toggle('open', item.dataset.parent === parent);
    const link = $('a', item);
    if (id === heading.id) link?.setAttribute('aria-current', 'location');
    else link?.removeAttribute('aria-current');
  }
};
if (items.length) {
  addEventListener('scroll', () => requestAnimationFrame(spy), { passive: true });
  addEventListener('resize', () => requestAnimationFrame(spy));
  void document.fonts.ready.then(spy);
  spy();
}

// ---- Diagrams: the library is large, so only a page with a diagram loads it ----
const figures = $$('.mermaid-fig');
if (figures.length) {
  void import('./mermaid.ts').then(({ drawDiagrams }) => {
    const draw = () => drawDiagrams(figures).then(() => figures.forEach(markEdge));
    addEventListener('themechange', () => void draw());
    return draw();
  });
}
