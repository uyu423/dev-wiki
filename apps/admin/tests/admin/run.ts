// The whole admin in Chrome, with a GitHub, an Access and a model that only pretend: `pnpm build`, then `pnpm test:admin`.
// `CHROME_PATH` must point to Chrome. Names as arguments run only the tests that contain one of them.
import assert from 'node:assert/strict';
import type { Page } from 'puppeteer-core';
import { launch, login, visit, type View } from './browser.ts';
import { flowTests } from './flows.ts';
import { stage, type Stage, type StageOptions } from './stage.ts';
import { safetyTests } from './safety.ts';
import { screenTests } from './screens.ts';

export interface Opened {
  on: Stage;
  page: Page;
}
export interface Play extends Opened {
  /** Another visitor of the same server, with a storage of its own */
  visit: (view?: View) => Promise<Page>;
}
/** A server of its own for each test. Logs in, unless `isOutside`. */
export type Open = (options?: StageOptions & View & { place?: string; isOutside?: boolean }) => Promise<Play>;
export type Tests = Record<string, (open: Open) => Promise<void>>;

const LIMIT = 50_000;
const only = process.argv.slice(2);
const queue = Object.entries({ ...flowTests, ...safetyTests, ...screenTests }).filter(([name]) => !only.length || only.some((part) => name.includes(part)));
const total = queue.length;
let failed = 0;

async function worker(): Promise<void> {
  const browser = await launch();
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [name, run] = next;
    const pages: { page: Page; problems: string[] }[] = [];
    const stages: Stage[] = [];
    const open: Open = async ({ place, isOutside, ...options } = {}) => {
      const on = await stage(options);
      stages.push(on);
      const enter = async (view: View = options): Promise<Page> => {
        const one = await visit(browser, on, view);
        pages.push(one);
        if (!isOutside) await login(one.page, on, place);
        return one.page;
      };
      return { on, page: await enter(), visit: enter };
    };
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`took longer than ${LIMIT / 1000} seconds`)), LIMIT);
    });
    const from = performance.now();
    try {
      await Promise.race([run(open), limit]);
      for (const { problems } of pages) assert.deepEqual(problems, []);
      console.log('ok  ', name, `${Math.round(performance.now() - from)}ms`);
    } catch (error) {
      failed++;
      console.log('FAIL', name, '\n', error instanceof Error ? error.stack?.replace(/\n.*node_modules.*/g, '') : error, '\n', pages.flatMap(({ problems }) => problems.map((text) => text.slice(0, 200))).join('\n'));
    }
    clearTimeout(timer);
    for (const { page } of pages) await page.browserContext().close().catch(() => undefined);
    for (const on of stages) await on.close();
  }
  await browser.close();
}
await Promise.all(Array.from({ length: Math.min(5, Math.max(1, total)) }, worker));
console.log(failed ? `${failed} of ${total} failed` : `all ${total} passed`);
process.exit(failed ? 1 : 0);
