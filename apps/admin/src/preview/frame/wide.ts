// Code, tables and diagrams that are wider than the column. The wiki does this in src/scripts/post.ts, which runs
// once for a finished page. Sharing `markEdge` would change the built script of every post page, so a change of one
// has to be made in the other too.
import type { Ui } from '../../../../../src/i18n/ui.ts';

const BOXES = '.code pre, .table-wrap, .mermaid-fig';
let ui: Ui;

function markEdge(box: HTMLElement): void {
  const isWide = box.scrollWidth - box.clientWidth > 1;
  if (box.clientWidth) box.classList.toggle('wide', isWide);
  box.classList.toggle('more', isWide && box.scrollLeft < box.scrollWidth - box.clientWidth - 2);
  if (isWide) box.tabIndex = 0;
  const figure = box.closest('.code');
  if (!figure) return;
  let button = figure.querySelector<HTMLButtonElement>('.wrap-btn');
  if (isWide && !button) {
    button = Object.assign(document.createElement('button'), { type: 'button', className: 'wrap-btn', textContent: ui.wrap });
    button.setAttribute('aria-pressed', 'false');
    figure.querySelector('.copy')?.before(button);
  }
  if (button) button.hidden = !isWide && !figure.classList.contains('folded');
}

const resized = new ResizeObserver((entries) => {
  for (const { target } of entries) markEdge(target as HTMLElement);
});

export function watchWide(nodes: Node[], strings: Ui): void {
  ui = strings;
  for (const node of nodes) {
    if (!(node instanceof Element)) continue;
    for (const box of [...(node.matches(BOXES) ? [node] : []), ...node.querySelectorAll(BOXES)]) {
      box.addEventListener('scroll', () => markEdge(box as HTMLElement), { passive: true });
      resized.observe(box);
    }
  }
}

export function markAll(): void {
  for (const box of document.querySelectorAll<HTMLElement>(`.md :is(${BOXES})`)) markEdge(box);
}

/** The buttons in the head of a code block */
export function onCodeButton(button: Element): void {
  const figure = button.closest('.code');
  const box = figure?.querySelector<HTMLElement>('pre');
  if (!figure || !box) return;
  if (button.matches('.wrap-btn')) {
    button.setAttribute('aria-pressed', String(figure.classList.toggle('folded')));
    markEdge(box);
    return;
  }
  // navigator.clipboard needs HTTPS and an origin
  const area = Object.assign(document.createElement('textarea'), {
    value: [...figure.querySelectorAll('.line')].map((line) => line.textContent).join('\n'),
  });
  area.style.cssText = 'position:fixed;opacity:0';
  document.body.append(area);
  area.select();
  const isCopied = document.execCommand('copy');
  area.remove();
  button.textContent = isCopied ? ui.copyOk : ui.copyFailed;
  setTimeout(() => (button.textContent = ui.copy), 1600);
}
