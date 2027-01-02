// How fast the admin is with the real posts of this repository: `pnpm build`, then `pnpm measure:admin`.
// The list, its search and filters, and typing in the post that `pnpm measure` uses for the editor without a server.
import type { Page } from 'puppeteer-core';
import { chord, previewOf, textOf, wait } from '../ui/browser.ts';
import { goTo, launch, login, visit, words } from './browser.ts';
import { realFiles, stage } from './stage.ts';

const KEYS = 80;
const LONG = '#edit/ko/dev/MongoDB/ordered-bulk-hashed-shard-round-trips';
const at = (values: number[], part: number): string => (values.toSorted((a, b) => a - b)[Math.floor((values.length - 1) * part)] ?? NaN).toFixed(0);
const line = (name: string, values: number[]): void => console.log(`${name}: median ${at(values, 0.5)} ms, 95% ${at(values, 0.95)} ms, longest ${at(values, 1)} ms (${values.length} times)`);

const on = await stage({ files: realFiles(), timeout: 15_000 });
const browser = await launch();
const { page, problems } = await visit(browser, on);
await login(page, on);
const client = await page.createCDPSession();

/** From a key or a choice to the drawn frame after it */
const record = (one: Page): Promise<void> =>
  one.evaluate(() => {
    const times: number[] = [];
    Object.assign(window, { times });
    for (const type of ['keydown', 'change']) {
      document.addEventListener(type, () => {
        const start = performance.now();
        requestAnimationFrame(() => setTimeout(() => times.push(performance.now() - start)));
      }, true);
    }
  });
const taken = (): Promise<number[]> => page.evaluate(() => (window as unknown as { times: number[] }).times.splice(0));
const rows = (): Promise<number> => page.$$eval('.post-list>li', (all) => all.length);

for (const rate of [1, 4]) {
  const name = rate === 1 ? 'this computer' : 'a computer 4 times slower';
  await client.send('Emulation.setCPUThrottlingRate', { rate });
  await goTo(page, '#posts');
  await page.waitForSelector('.post-list>li').catch(async () => {
    throw new Error(`the list is not there:\n${(await words(page)).slice(0, 500)}`);
  });

  // ---- The list, from nothing and from a reload ----
  const first: number[] = [];
  for (let i = 0; i < 7; i++) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.post-list>li');
    first.push(await page.evaluate(() => new Promise<number>((resolve) => requestAnimationFrame(() => setTimeout(() => resolve(performance.now()))))));
  }
  line(`reload to the list of ${await rows()} posts, ${name}`, first);

  await record(page);
  await page.focus('.find input');
  for (let round = 0; round < 3; round++) {
    for (const word of ['kafka', 'mongo']) {
      for (const letter of word) {
        await page.keyboard.type(letter);
        await wait(90);
      }
      for (const _ of word) {
        await page.keyboard.press('Backspace');
        await wait(90);
      }
    }
  }
  line(`key to letter in the search, ${name}`, await taken());
  for (let round = 0; round < 5; round++) {
    for (const value of ['any', 'ja', '']) {
      await page.select('.pick:last-of-type select', value);
      await wait(200);
    }
  }
  line(`choosing a filter, ${name}`, await taken());

  // ---- Typing in the long post ----
  await goTo(page, LONG);
  const frame = await previewOf(page).catch(async () => {
    throw new Error(`the post is not open:\n${(await words(page)).slice(0, 500)}`);
  });
  await frame.waitForFunction(() => document.querySelector('#_content')!.childElementCount > 1);
  await wait(2500);
  if (rate === 1) console.log(`characters: ${(await textOf(page)).length}`);
  await page.focus('.cm-content');
  await chord(page, 'Control', 'Home');
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await wait(600);
  await taken();
  await page.evaluate(() => performance.clearMeasures());
  // Ten letters a second, as a fast writer
  for (let i = 0; i < KEYS; i++) {
    await page.keyboard.press('KeyA');
    await wait(90);
  }
  await wait(1500);
  line(`key to letter in the long post, ${name}`, await taken());
  line(`key to changed preview, ${name}`, await page.evaluate(() => performance.getEntriesByName('preview').map(({ duration }) => duration)));
}
if (problems.length) console.log(problems.join('\n'));
await browser.close();
await on.close();
