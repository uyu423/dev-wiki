// Screenshots of the built editor for a look with human eyes, in tmp/shots.
import fs from 'node:fs';
import path from 'node:path';
import { foldersReady, openExample, press, previewOf, start, wait } from './browser.ts';

const out = path.resolve(import.meta.dirname, '../../tmp/shots');
fs.mkdirSync(out, { recursive: true });
const editor = await start();
const all: string[] = [];

await Promise.all(
  (['light', 'dark'] as const).flatMap((theme) =>
    [1440, 1024, 390, 320].map(async (width) => {
      const isNarrow = width < 900;
      const { page, problems } = await editor.open({ width, height: isNarrow ? 844 : 900, theme, touch: isNarrow });
      const shot = (name: string): Promise<unknown> => page.screenshot({ path: path.join(out, `${name}-${width}-${theme}.png`) as `${string}.png` });
      await previewOf(page);
      await wait(300);
      await shot('empty');
      if (isNarrow) await press(page, '미리보기');
      const frame = await openExample(page, 'Git, GitHub, GitLab flow');
      await frame.waitForSelector('.mermaid-fig svg');
      await wait(600);
      await shot('mermaid');
      await frame.$eval('.mermaid-fig', (e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await wait(200);
      await shot('diagram');
      await openExample(page, 'MongoDB ordered bulk write');
      await wait(900);
      await shot('long-preview');
      if (isNarrow) await press(page, '편집');
      await wait(200);
      await shot('long');
      await page.focus('.cm-content');
      await page.keyboard.down('Control');
      await page.keyboard.press('End');
      await page.keyboard.up('Control');
      await page.keyboard.type('\n\n/');
      await page.waitForSelector('.cm-tooltip-autocomplete');
      await wait(300);
      await shot('slash');
      await page.keyboard.press('Escape');
      if (isNarrow) await page.click('.fold');
      await wait(100);
      await shot('form');
      await foldersReady(page);
      await page.focus('.field.path input');
      await page.keyboard.press('ArrowDown');
      for (const name of ['path-in', 'path-dev', 'path-top']) {
        await wait(100);
        await shot(name);
        await page.keyboard.press('ArrowLeft');
      }
      await page.keyboard.press('Escape');
      await page.keyboard.press('End');
      await page.keyboard.down('Shift');
      await page.keyboard.press('Home');
      await page.keyboard.up('Shift');
      await page.keyboard.type('자바');
      await wait(100);
      await shot('path-search');
      await page.keyboard.press('Escape');
      if (isNarrow) await page.click('.fold');
      await press(page, isNarrow ? '넣기' : '알림', '.toolbar');
      await wait(100);
      await shot('menu');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await page.focus('.cm-content');
      await page.keyboard.down('Control');
      await page.keyboard.down('Shift');
      await page.keyboard.press('KeyK');
      await page.keyboard.up('Shift');
      await page.keyboard.up('Control');
      await page.waitForSelector('dialog input');
      await page.keyboard.type('kafka');
      await wait(100);
      await shot('post-link');
      await page.keyboard.press('Escape');
      await wait(100);
      await page.evaluate(async () => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 1800, height: 1000 });
        const context = canvas.getContext('2d')!;
        context.fillStyle = '#3b6ea5';
        context.fillRect(200, 200, 1400, 600);
        const blob = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!)));
        const transfer = new DataTransfer();
        transfer.items.add(new File([blob], 'lag-chart.png', { type: 'image/png' }));
        document.querySelector('.cm-content')!.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }));
      });
      await page.waitForSelector('dialog .picture img');
      await page.keyboard.press('Enter');
      await wait(150);
      await shot('image');
      for (const problem of problems) all.push(`${width} ${theme}: ${problem}`);
    }),
  ),
);
await editor.close();
console.log([...all, `screenshots in ${out}`].join('\n'));
