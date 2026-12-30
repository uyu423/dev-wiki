/** Runs inside the page: text contrast, overflow, duplicate ids. Returns one line per problem. */
export function audit(): string[] {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', {
    willReadFrequently: true,
  });
  if (!context) return ['no canvas'];
  type Color = [number, number, number, number];
  const rgb = (value: string): Color => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 0] = context.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const luminance = (color: Color): number => {
    const [r = 0, g = 0, b = 0] = color.slice(0, 3).map((v) => {
      const x = v / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  const problems = new Set<string>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    if (!element || !node.textContent?.trim() || element.closest('svg,script,style,math,.anchor')) continue;
    if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    let background: Color = [255, 255, 255, 1];
    for (let e: Element | null = element; e; e = e.parentElement) {
      const color = rgb(getComputedStyle(e).backgroundColor);
      if (color[3] > 0.95) {
        background = color;
        break;
      }
    }
    const a = luminance(rgb(getComputedStyle(element).color));
    const b = luminance(background);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 4.5) problems.add(`contrast ${ratio.toFixed(2)}: ${element.tagName}.${element.className}`);
  }

  const width = document.documentElement.clientWidth;
  const over = document.documentElement.scrollWidth - width;
  if (over > 0) problems.add(`page is ${over}px too wide`);
  for (const element of document.querySelectorAll('body *')) {
    if (element.closest('pre,.table-wrap,.langs,.nav,.mermaid-fig,.side,math,.sr')) continue;
    if (element.getBoundingClientRect().right > width + 1) problems.add(`sticks out: ${element.tagName}.${element.className}`);
  }
  // Boxes that should fit their column: long category names next to the title
  for (const element of document.querySelectorAll('.c1 a,.c2 a')) {
    if (element.checkVisibility() && element.scrollWidth > element.clientWidth + 1) {
      problems.add(`cut off: ${element.textContent?.trim()}`);
    }
  }

  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
  for (const id of ids) if (ids.indexOf(id) !== ids.lastIndexOf(id)) problems.add(`duplicate id: ${id}`);
  return [...problems];
}
