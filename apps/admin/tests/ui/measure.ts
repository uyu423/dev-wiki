// Times of typing and of the preview in the long example, and what the first visit loads: `pnpm build`, `pnpm measure`.
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { chord, openExample, previewOf, start, textOf, wait } from './browser.ts';

const KEYS = 80;
const DIST = path.resolve(import.meta.dirname, '../../dist');
const editor = await start();
const at = (values: number[], part: number): string => `${(values.toSorted((a, b) => a - b)[Math.floor((values.length - 1) * part)] ?? NaN).toFixed(0)}`;
const line = (name: string, values: number[]): void =>
  console.log(`${name}: median ${at(values, 0.5)} ms, 95% ${at(values, 0.95)} ms, longest ${at(values, 1)} ms (${values.length} times)`);

// ---- The first visit ----
const begin = performance.now();
const { page } = await editor.open();
console.log(`text can be written after ${Math.round(performance.now() - begin)} ms`);
const frame = await previewOf(page);
await wait(1500);
const size = (names: string[]): string => {
  let raw = 0;
  let small = 0;
  for (const name of names) {
    const content = fs.readFileSync(path.join(DIST, decodeURIComponent(name.replace('/wiki-editor/', '')) || 'index.html'));
    raw += content.length;
    small += name.endsWith('.woff2') ? content.length : gzipSync(content).length;
  }
  return `${names.length} files, ${Math.round(raw / 1024)} KB, ${Math.round(small / 1024)} KB with gzip`;
};
const first = [...new Set(editor.sent.map(({ pathname }) => pathname))];
console.log(`first visit: ${size(first)}`);
for (const [name, pattern] of [['scripts', /\.js$/], ['fonts', /\.woff2$/]] as const) console.log(`  ${name}: ${size(first.filter((f) => pattern.test(f)))}`);

// ---- Typing ----
await openExample(page, 'MongoDB ordered bulk write');
await wait(1500);
const all = [...new Set(editor.sent.map(({ pathname }) => pathname))];
console.log(`opening the long example adds: ${size(all.filter((f) => !first.includes(f)))}`);
console.log(`characters: ${(await textOf(page)).length}`);
await page.evaluate(() => {
  const times: number[] = [];
  Object.assign(window, { times });
  document.addEventListener('keydown', () => {
    const start = performance.now();
    // After the frame with the letter is drawn
    requestAnimationFrame(() => setTimeout(() => times.push(performance.now() - start)));
  }, true);
});
const client = await page.createCDPSession();
for (const rate of [1, 4]) {
  await client.send('Emulation.setCPUThrottlingRate', { rate });
  await page.focus('.cm-content');
  await chord(page, 'Control', 'Home');
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await wait(600);
  await page.evaluate(() => {
    (window as unknown as { times: number[] }).times.length = 0;
    performance.clearMeasures();
  });
  // Ten letters a second, as a fast writer
  for (let i = 0; i < KEYS; i++) {
    await page.keyboard.press('KeyA');
    await wait(90);
  }
  await wait(1500);
  const [keys, updates, converts] = await page.evaluate(() => {
    const measures = performance.getEntriesByName('preview') as PerformanceMeasure[];
    return [(window as unknown as { times: number[] }).times, measures.map((m) => m.duration), measures.map((m) => m.detail as number)] as const;
  });
  const name = rate === 1 ? 'this computer' : 'a computer 4 times slower';
  line(`key to letter, ${name}`, keys);
  line(`key to changed preview, ${name}`, updates);
  line(`  of it the conversion, ${name}`, converts);
}
void frame;
await editor.close();
