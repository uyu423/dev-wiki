// Opens the built editor in Chrome the way its owner does: over HTTP and by name, so without the APIs that need HTTPS.
import puppeteer, { type Browser, type Frame, type Page } from 'puppeteer-core';
import { serveEditor } from '../../scripts/preview.ts';

export const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface Opened {
  page: Page;
  /** Everything that the page and the preview asked for */
  requests: string[];
  /** Errors and messages of the console */
  problems: string[];
}
export interface Options {
  width?: number;
  height?: number;
  theme?: 'light' | 'dark';
  touch?: boolean;
  /** Runs before the page, with the storage of an earlier visit for example */
  before?: string;
}

export interface Editor {
  browser: Browser;
  url: string;
  sent: { pathname: string; bytes: number }[];
  open: (options?: Options) => Promise<Opened>;
  close: () => Promise<void>;
}

export async function start(): Promise<Editor> {
  const executablePath = process.env['CHROME_PATH'];
  if (!executablePath) throw new Error('Set CHROME_PATH to the Chrome executable');
  const sent: Editor['sent'] = [];
  const server = await serveEditor('127.0.0.1', 0, (pathname, bytes) => void sent.push({ pathname, bytes }));
  const browser = await puppeteer.launch({ executablePath, args: ['--no-sandbox', '--host-resolver-rules=MAP wiki.test 127.0.0.1'] });
  const url = `http://wiki.test:${server.port}/wiki-editor/`;
  return {
    browser,
    url,
    sent,
    async open({ width = 1440, height = 900, theme = 'light', touch = false, before } = {}) {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      const requests: string[] = [];
      const problems: string[] = [];
      page.on('request', (request) => void requests.push(request.url()));
      page.on('pageerror', (error) => void problems.push(String(error)));
      page.on('console', (message) => void (['error', 'warn'].includes(message.type()) && problems.push(message.text())));
      await page.setViewport({ width, height, isMobile: touch, hasTouch: touch });
      await page.evaluateOnNewDocument((t) => void (window === top && localStorage.setItem('wiki-editor-theme', t)), theme);
      if (before) await page.evaluateOnNewDocument(before);
      await page.goto(url, { waitUntil: 'load' });
      await page.waitForSelector('.cm-content');
      return { page, requests, problems };
    },
    async close() {
      await browser.close();
      server.close();
    },
  };
}

/** The sandboxed frame of the preview, when its script runs */
export async function previewOf(page: Page): Promise<Frame> {
  page.setDefaultTimeout(8000);
  const handle = await page.waitForSelector('.frame iframe');
  const frame = await handle?.contentFrame();
  if (!frame) throw new Error('no preview');
  await frame.waitForSelector('html[data-cat]');
  return frame;
}

/** The list of posts is loaded, which the folders of the path field are made of. */
export const foldersReady = async (page: Page): Promise<void> => void (await page.waitForSelector('.path-picker[data-folders]'));

/** Button or menu item by its text */
export const press = (page: Page, text: string, scope = 'body'): Promise<void> =>
  page.evaluate(
    (t, s) => {
      const all = [...document.querySelectorAll<HTMLElement>(`${s} button`)].filter((b) => b.checkVisibility({ visibilityProperty: true }));
      const found = all.find((b) => b.textContent?.trim() === t || b.getAttribute('aria-label') === t) ?? all.find((b) => b.querySelector('span')?.textContent === t);
      if (!found) throw new Error(`no button "${t}" in ${s}`);
      found.click();
    },
    text,
    scope,
  );

export const textOf = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const content = document.querySelector('.cm-content') as HTMLElement & { cmTile?: { view: { state: { doc: object } } } };
    const view = content.cmTile?.view;
    if (!view) throw new Error('CodeMirror keeps its view in another place now');
    return String(view.state.doc);
  });

/** A script that leaves a saved draft behind, as from an earlier visit */
export const draftOf = (body: string): string => {
  const draft = { lang: 'ko', path: '', title: '', description: '', tags: [], source: '', body };
  return `if(window===top&&!localStorage.getItem('wiki-editor-draft'))localStorage.setItem('wiki-editor-draft',${JSON.stringify(JSON.stringify({ draft, savedAt: 1 }))})`;
};

export async function chord(page: Page, modifier: 'Control' | 'Shift', key: Parameters<Page['keyboard']['press']>[0]): Promise<void> {
  await page.keyboard.down(modifier);
  await page.keyboard.press(key);
  await page.keyboard.up(modifier);
}

export async function openExample(page: Page, title: string): Promise<Frame> {
  if ((page.viewport()?.width ?? 0) < 900) await press(page, '파일');
  await press(page, '예시 글 열기');
  await page.waitForSelector('dialog .choices');
  await press(page, title, 'dialog');
  const frame = await previewOf(page);
  await frame.waitForFunction(() => document.querySelector('#_content')!.childElementCount > 1);
  return frame;
}
