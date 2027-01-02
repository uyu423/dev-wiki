// Checks the built editor in Chrome: `pnpm build`, then `pnpm test:ui`.
// `CHROME_PATH` must point to Chrome. A name as argument runs only the tests that contain it.
import assert from 'node:assert/strict';
import { start, type Opened, type Options } from './browser.ts';
import { composingTests } from './composing.ts';
import { editingTests } from './editing.ts';
import { highlightTests } from './highlight.ts';
import { imageTests } from './images.ts';
import { lineTests } from './lines.ts';
import { pathTests } from './path.ts';
import { screenTests } from './screen.ts';
import { securityTests } from './security.ts';

export type Open = (options?: Options) => Promise<Opened>;
export type Tests = Record<string, (open: Open) => Promise<void>>;

const only = process.argv[2] ?? '';
const queue = Object.entries({ ...securityTests, ...composingTests, ...editingTests, ...lineTests, ...highlightTests, ...pathTests, ...imageTests, ...screenTests }).filter(([name]) => name.includes(only));
const total = queue.length;
let failed = 0;

async function worker(): Promise<void> {
  const editor = await start();
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [name, run] = next;
    const opened: Opened[] = [];
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('took longer than 30 seconds')), 30_000);
    });
    const from = performance.now();
    try {
      const open: Open = async (options) => {
        const result = await editor.open(options);
        opened.push(result);
        return result;
      };
      await Promise.race([run(open), limit]);
      for (const { problems } of opened) assert.deepEqual(problems, []);
      console.log('ok  ', name, `${Math.round(performance.now() - from)}ms`);
    } catch (error) {
      failed++;
      console.log('FAIL', name, '\n', error instanceof Error ? error.stack?.replace(/\n.*node_modules.*/g, '') : error, '\n', opened.flatMap((o) => o.problems.map((text) => text.slice(0, 160))).join('\n'));
    }
    clearTimeout(timer);
    for (const { page } of opened) await page.browserContext().close().catch(() => undefined);
  }
  await editor.close();
}
await Promise.all(Array.from({ length: Math.min(7, Math.max(1, total)) }, worker));
console.log(failed ? `${failed} of ${total} failed` : `all ${total} passed`);
process.exit(failed ? 1 : 0);
