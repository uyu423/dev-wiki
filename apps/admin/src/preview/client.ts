// The editor's side of the preview: a worker that converts and a sandboxed frame that shows.
import { LIVE_SITE_URL } from '../../../../site.config.ts';
import type { Lang } from '../../../../src/i18n/langs.ts';
import { asset, type WikiData } from '../wiki-data.ts';
import { frameDocument } from './document.ts';
import { linkTarget } from './links.ts';
import type { FontFace, FromFrame, Hello, PageHead, Place, Theme, ToFrame } from './protocol.ts';
import type { FromWorker, ToWorker } from './worker.ts';

export interface PreviewInput {
  markdown: string;
  lang: Lang;
  head: PageHead;
}

export interface PreviewEvents {
  /** `ms` from the request to the changed page, `convert` of it in the worker */
  rendered: (times: { ms: number; convert: number }) => void;
  failed: (message: string) => void;
  /** Number of diagrams that could not be drawn; negative when the library did not load */
  diagrams: (failed: number) => void;
  scrolled: (place: Place) => void;
}

/** Long enough to take a few keys together, short enough to seem immediate */
const DELAY = 60;

const fontFaces = async (name: string): Promise<{ css: string; faces: FontFace[] }> => {
  const url = asset(`fonts/${name}.css`);
  const css = await (await fetch(url)).text();
  const faces: FontFace[] = [];
  // What is left are the stand-ins from the system, which need no file.
  const rest = css.replace(/@font-face\s*{[^}]*}/g, (rule) => {
    const file = /url\(["']?([^"')]+)["']?\)/.exec(rule)?.[1];
    if (!file) return rule;
    const value = (property: string): string => new RegExp(`${property}:\\s*([^;}]+)`).exec(rule)?.[1]?.trim() ?? '';
    faces.push({
      family: value('font-family').replace(/["']/g, ''),
      weight: value('font-weight') || '400',
      range: value('unicode-range') || 'U+0-10FFFF',
      url: new URL(file, url).href,
    });
    return '';
  });
  return { css: rest, faces };
};

export class Preview {
  readonly #worker: Worker;
  readonly #events: PreviewEvents;
  readonly #container: HTMLElement;
  #frame: HTMLIFrameElement | undefined;
  #port: MessagePort | undefined;
  #theme: Theme;
  #lang: Lang | undefined;
  #images = new Map<string, Blob>();

  #timer = 0;
  #asked = 0;
  #next: PreviewInput | undefined;
  #running: (PreviewInput & { id: number; asked: number; convert: number }) | undefined;
  #shown: { html: string; input: PreviewInput } | undefined;
  #id = 0;

  constructor(container: HTMLElement, data: WikiData, theme: Theme, events: PreviewEvents) {
    this.#container = container;
    this.#theme = theme;
    this.#events = events;
    this.#worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.#tell({ type: 'setup', origin: new URL(LIVE_SITE_URL).origin, base: '', lines: true, sizes: data.sizes });
    this.#worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => this.#converted(data));
    this.#worker.addEventListener('error', (event) => events.failed(event.message || '변환 코드를 불러오지 못했습니다'));
    this.#open();
  }

  #tell(message: ToWorker): void {
    this.#worker.postMessage(message);
  }

  #send(message: ToFrame, transfer: Transferable[] = []): void {
    this.#port?.postMessage(message, transfer);
  }

  #open(): void {
    const frame = document.createElement('iframe');
    frame.title = '미리보기';
    // Never add allow-same-origin: the HTML of a post would reach the editor and its storage.
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.srcdoc = frameDocument(asset('preview-frame.js'));
    let isOpen = false;
    frame.addEventListener('load', () => {
      if (isOpen) {
        // A post led the frame to another page. That page has no port; start again with a new frame.
        this.#open();
        return;
      }
      isOpen = true;
      this.#connect(frame);
    });
    this.#port?.close();
    this.#port = undefined;
    this.#frame?.remove();
    this.#frame = frame;
    this.#container.append(frame);
  }

  #connect(frame: HTMLIFrameElement): void {
    const { port1, port2 } = new MessageChannel();
    this.#port = port1;
    port1.addEventListener('message', ({ data }: MessageEvent<FromFrame>) => this.#heard(data));
    port1.start();
    const hello: Hello = { wiki: asset('wiki'), mermaid: asset('preview-mermaid.js'), theme: this.#theme };
    // '*': a sandboxed frame has no origin to name
    frame.contentWindow?.postMessage(hello, '*', [port2]);
    for (const [address, blob] of this.#images) this.#send({ type: 'image', address, blob });
    this.#lang = undefined;
    if (this.#shown) this.#show(this.#shown.html, this.#shown.input, 0);
    // What the last frame was to confirm is on its way to this one.
    if (this.#running?.convert) this.#running = undefined;
    this.#convert();
  }

  #heard(message: FromFrame): void {
    if (message.type === 'need-fonts') {
      for (const url of message.urls) {
        void fetch(url)
          .then((response) => (response.ok ? response.arrayBuffer() : new ArrayBuffer(0)), () => new ArrayBuffer(0))
          .then((data) => this.#send({ type: 'font', url, data }, [data]));
      }
    } else if (message.type === 'rendered') {
      const done = this.#running;
      if (message.id && done?.id === message.id) {
        this.#running = undefined;
        this.#events.rendered({ ms: performance.now() - done.asked, convert: done.convert });
        this.#convert();
      }
    } else if (message.type === 'diagrams') this.#events.diagrams(message.failed);
    else if (message.type === 'scroll') this.#events.scrolled({ line: message.line, ratio: message.ratio });
    else if (message.type === 'link') openLink(message.href);
  }

  /** Shows this text soon. While one conversion runs, only the newest text waits. */
  update(input: PreviewInput): void {
    if (!this.#next) this.#asked = performance.now();
    this.#next = input;
    // Not put off by the next key: the preview follows while a key is held down.
    this.#timer ||= window.setTimeout(() => {
      this.#timer = 0;
      this.#convert();
    }, DELAY);
  }

  #convert(): void {
    if (this.#running || this.#timer || !this.#next) return;
    const input = this.#next;
    this.#next = undefined;
    this.#running = { ...input, id: ++this.#id, asked: this.#asked, convert: 0 };
    this.#tell({ type: 'render', id: this.#id, markdown: input.markdown, lang: input.lang });
  }

  #converted(result: FromWorker): void {
    const running = this.#running;
    if (running?.id !== result.id) return;
    if ('error' in result) {
      this.#running = undefined;
      this.#events.failed(result.error);
      this.#convert();
      return;
    }
    running.convert = result.ms;
    this.#shown = { html: result.html, input: running };
    if (this.#port) this.#show(result.html, running, running.id);
    else this.#running = undefined; // shown when the frame is open
  }

  #show(html: string, { lang, head, markdown }: PreviewInput, id: number): void {
    if (lang !== this.#lang) {
      this.#lang = lang;
      void Promise.all([fontFaces(lang), fontFaces('code')]).then(([text, code]) => {
        if (lang === this.#lang) this.#send({ type: 'fonts', css: text.css, faces: [...text.faces, ...code.faces] });
      }, () => {
        // Without a connection the fonts of the system do. The next change asks again.
        if (lang === this.#lang) this.#lang = undefined;
      });
    }
    this.#send({ type: 'render', id, html, lang, head, lines: markdown.split('\n').length });
  }

  setTheme(theme: Theme): void {
    this.#theme = theme;
    this.#send({ type: 'theme', theme });
  }

  addImage(address: string, blob: Blob, size: readonly [number, number]): void {
    this.#images.set(address, blob);
    this.#tell({ type: 'size', address, size });
    this.#send({ type: 'image', address, blob });
  }

  forgetImages(): void {
    this.#images.clear();
    this.#send({ type: 'forget-images' });
  }

  scrollTo(mode: 'align' | 'reveal', place: Place): void {
    this.#send({ type: 'scroll', mode, ...place });
  }

  close(): void {
    clearTimeout(this.#timer);
    this.#worker.terminate();
    this.#port?.close();
    this.#frame?.remove();
  }
}

function openLink(href: string): void {
  const target = linkTarget(href);
  if (target) window.open(target, '_blank', 'noopener,noreferrer');
}
