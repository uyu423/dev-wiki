// Measures what a screen owes to everybody: contrast, room for a finger, names, and nothing that sticks out.
import type { Page } from 'puppeteer-core';

export const audit = (page: Page, isNarrow: boolean): Promise<string[]> =>
  page.evaluate((hasFingers) => {
    const problems = new Set<string>();
    const root = document.querySelector('dialog[open]') ?? document.body;
    const nameOf = (e: Element): string => `<${e.tagName.toLowerCase()} class="${e.className}"> ${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 40)}`;
    const isSeen = (e: Element): boolean => e.checkVisibility({ visibilityProperty: true, opacityProperty: true });

    // ---- Contrast, by painting the colours: they are oklch and color-mix ----
    const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
    const pen = canvas.getContext('2d', { willReadFrequently: true })!;
    const paint = (colors: string[]): [number, number, number] => {
      pen.clearRect(0, 0, 1, 1);
      for (const color of colors) {
        pen.fillStyle = color;
        pen.fillRect(0, 0, 1, 1);
      }
      const [r = 0, g = 0, b = 0] = pen.getImageData(0, 0, 1, 1).data;
      return [r, g, b];
    };
    const light = (rgb: number[]): number => {
      const [r = 0, g = 0, b = 0] = rgb.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const grounds = (e: Element): string[] => {
      const all: string[] = [];
      for (let at: Element | null = e; at; at = at.parentElement) all.unshift(getComputedStyle(at).backgroundColor);
      return ['white', ...all];
    };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    while (walker.nextNode()) {
      const e = walker.currentNode.parentElement!;
      if (seen.has(e) || !walker.currentNode.textContent?.trim() || !isSeen(e) || e.closest('.sr,.skip,[disabled],script,style,option')) continue;
      seen.add(e);
      const style = getComputedStyle(e);
      const ground = grounds(e);
      const [a, b] = [light(paint([...ground, style.color])), light(paint(ground))];
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (ratio < 4.5) problems.add(`contrast ${ratio.toFixed(2)} ${nameOf(e)}`);
      if (parseFloat(style.fontSize) < 12) problems.add(`font of ${style.fontSize} ${nameOf(e)}`);
    }

    // ---- Nothing sticks out sideways ----
    if (document.documentElement.scrollWidth > innerWidth) problems.add(`the page is ${document.documentElement.scrollWidth} wide`);
    for (const e of root.querySelectorAll('*')) {
      const { left, right, width } = e.getBoundingClientRect();
      if (!width || !isSeen(e) || e.closest('.cm-editor,pre,.sr,.skip,svg')) continue;
      if (right > innerWidth + 1 || left < -1) problems.add(`sticks out to ${Math.round(left)}..${Math.round(right)} ${nameOf(e)}`);
    }

    // ---- Every control has a name, and room for a finger ----
    for (const e of root.querySelectorAll<HTMLElement>('button,a[href],input,select,textarea,summary,[role=tab]')) {
      if (!isSeen(e) || e.closest('.cm-editor,.skip') || e.matches('[type=file]')) continue;
      const label = e.getAttribute('aria-label') ?? (e as HTMLInputElement).labels?.[0]?.textContent ?? e.textContent;
      if (!label?.trim()) problems.add(`no name ${nameOf(e)}`);
      if (!hasFingers) continue;
      // The label around a box is pressed too.
      const box = (e.matches('input[type=radio],input[type=checkbox]') ? (e.closest('label') ?? e) : e).getBoundingClientRect();
      // A link in a sentence is as high as its line.
      const isInline = e.matches('a') && getComputedStyle(e).display === 'inline';
      if (!isInline && (box.height < 43.5 || box.width < 43.5)) problems.add(`only ${Math.round(box.width)}x${Math.round(box.height)} ${nameOf(e)}`);
    }
    const ids = [...document.querySelectorAll('[id]')].map(({ id }) => id);
    for (const id of new Set(ids.filter((one, i) => ids.indexOf(one) !== i))) problems.add(`two elements with the id ${id}`);
    return [...problems];
  }, isNarrow);
