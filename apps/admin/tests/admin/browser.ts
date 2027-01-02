// Uses the admin in Chrome like its owner: by what can be read on the screen.
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { wait } from '../ui/browser.ts';
import type { Stage } from './stage.ts';

export interface View {
  width?: number;
  height?: number;
  theme?: 'light' | 'dark';
  before?: string;
}
export interface Visit {
  page: Page;
  problems: string[];
}

export const launch = (): Promise<Browser> => {
  const executablePath = process.env['CHROME_PATH'];
  if (!executablePath) throw new Error('Set CHROME_PATH to the Chrome executable');
  return puppeteer.launch({ executablePath, args: ['--no-sandbox'] });
};

/** Chrome reports every answer with an error, also those that a test asks for. They are not mistakes of the screens. */
const isAnswer = (text: string): boolean => text.startsWith('Failed to load resource');

export async function visit(browser: Browser, on: Stage, { width = 1440, height = width < 900 ? 844 : 900, theme = 'light', before }: View = {}): Promise<Visit> {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const problems: string[] = [];
  page.on('pageerror', (error) => void problems.push(String(error)));
  page.on('console', (message) => void (['error', 'warn'].includes(message.type()) && !isAnswer(message.text()) && problems.push(message.text())));
  await page.setViewport({ width, height, isMobile: width < 900, hasTouch: width < 900 });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
  await page.setExtraHTTPHeaders(on.headers());
  await page.evaluateOnNewDocument((t) => void (window === top && location.protocol === 'http:' && localStorage.setItem('wiki-editor-theme', t)), theme);
  if (before) await page.evaluateOnNewDocument(before);
  return { page, problems };
}
export async function login(page: Page, on: Stage, place = ''): Promise<void> {
  await page.goto(on.origin);
  await page.waitForSelector('a[href="/auth/login"]');
  await page.click('a[href="/auth/login"]');
  await page.waitForSelector('.post-row .post-title');
  if (place) await goTo(page, place);
}
export const goTo = (page: Page, place: string): Promise<void> => page.evaluate((hash) => void (location.hash = hash), place);

/** Waits until something with this text can be pressed, and presses it. */
export async function click(page: Page, text: string, scope = 'body'): Promise<void> {
  const found = await page.waitForFunction(
    (wanted, within) => {
      // While a dialog is open nothing behind it can be pressed.
      const root = document.querySelector('dialog[open]') ?? document;
      const all = [...root.querySelectorAll<HTMLElement>('button,a,label,summary,[role=menuitem]')].filter((e) => e.matches(`${within} *`) && e.getAttribute('aria-disabled') !== 'true' && e.checkVisibility({ visibilityProperty: true }));
      // `innerText`: without what is hidden at this width
      const textOf = (e: HTMLElement): string => e.innerText.replace(/\s+/g, ' ').trim();
      return all.find((e) => textOf(e) === wanted || e.getAttribute('aria-label') === wanted) ?? all.find((e) => textOf(e).startsWith(wanted));
    },
    { timeout: 12_000 }, text, scope,
  ).catch(async () => {
    throw new Error(`nothing to press with "${text}" in ${scope}:\n${await words(page)}`);
  });
  await (found.asElement() as unknown as { evaluate: (run: (e: HTMLElement) => void) => Promise<void> }).evaluate((e) => e.click());
}
/** Everything that can be read now */
export const words = (page: Page): Promise<string> => page.evaluate(() => (document.querySelector<HTMLElement>('dialog[open]') ?? document.body).innerText);
export async function sees(page: Page, text: string, timeout = 12_000): Promise<void> {
  await page.waitForFunction((wanted) => (document.querySelector<HTMLElement>('dialog[open]') ?? document.body).innerText.includes(wanted), { timeout }, text).catch(async () => {
    throw new Error(`"${text}" is not there:\n${await words(page)}`);
  });
}
/** What was said to screen readers since `listen` */
export const listen = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const heard: string[] = ((window as unknown as { heard: string[] }).heard = []);
    const said = document.querySelector('[data-said]')!;
    new MutationObserver(() => said.textContent && heard.push(said.textContent)).observe(said, { childList: true, characterData: true, subtree: true });
  });
export const heard = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { heard: string[] }).heard);

export async function fill(page: Page, field: 'title' | 'path' | 'description' | 'tags', text: string): Promise<void> {
  const input = `.field.${field} input`;
  await page.waitForSelector(input);
  await page.click(input, { count: 3 });
  await page.keyboard.press('Backspace');
  await page.type(input, text);
}
/** At the end of the text */
export async function write(page: Page, text: string): Promise<void> {
  await page.waitForSelector('.cm-content');
  await page.focus('.cm-content');
  await page.keyboard.down('Control');
  await page.keyboard.press('End');
  await page.keyboard.up('Control');
  // At once: the editor adds the signs of a list to every line that is typed.
  await page.evaluate((insert) => void document.execCommand('insertText', false, insert), text);
}
/** Marks a text in the editor like the mouse would. */
export const select = (page: Page, text: string): Promise<void> =>
  page.evaluate((wanted) => {
    const content = document.querySelector('.cm-content') as HTMLElement & { cmTile?: { view: { state: { doc: object }; dispatch: (change: object) => void; focus: () => void } } };
    const { view } = content.cmTile!;
    const from = String(view.state.doc).indexOf(wanted);
    if (from < 0) throw new Error(`no "${wanted}" in the editor`);
    view.focus();
    view.dispatch({ selection: { anchor: from, head: from + wanted.length } });
  }, text);

export async function until(what: string, check: () => unknown, timeout = 12_000): Promise<void> {
  const end = Date.now() + timeout;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`waited in vain: ${what}`);
    await wait(40);
  }
}
