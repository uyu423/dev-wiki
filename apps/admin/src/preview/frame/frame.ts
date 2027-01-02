// Runs inside the sandboxed frame of the preview. It is the only script there: the CSP of the frame asks for a
// nonce that is new each time the editor is opened, so nothing in a post can run.
import { UI } from '../../../../../src/i18n/ui.ts';
import { heightOf, lineAt, progress, rising, type Anchor } from '../places.ts';
import type { FromFrame, Hello, PageHead, ToFrame } from '../protocol.ts';
import { addFont, needFonts, setFaces } from './fonts.ts';
import { adopt, copyLines, patch } from './patch.ts';
import { markAll, onCodeButton, watchWide } from './wide.ts';

const nonce = (document.currentScript as HTMLScriptElement).nonce;
const root = document.documentElement;
const find = <T extends Element = HTMLElement>(selector: string): T => document.querySelector<T>(selector)!;

addEventListener('message', function hello(event: MessageEvent<Hello>) {
  const [port] = event.ports;
  if (event.source !== parent || !port) return;
  removeEventListener('message', hello);
  start(port, event.data);
});

function start(port: MessagePort, { wiki, mermaid, theme }: Hello): void {
  const send = (message: FromFrame): void => port.postMessage(message);
  const ask = (urls: string[]): void => send({ type: 'need-fonts', urls });
  const article = find('#_content');
  const images = new Map<string, string>();
  root.dataset.theme = theme;

  // ---- Diagrams ----
  let loading: Promise<void> | undefined;
  const loadMermaid = (): Promise<void> =>
    (loading ??= new Promise((resolve, reject) => {
      const script = Object.assign(document.createElement('script'), { src: mermaid, nonce, onload: () => resolve(), onerror: () => reject(new Error('mermaid')) });
      document.head.append(script);
    }));
  /** New diagram -> the old drawing that stands in its place until it is ready */
  const standIns = new Map<HTMLElement, Element>();
  let drawing = 0;
  const draw = async (all: boolean): Promise<void> => {
    const onPage = [...article.querySelectorAll<HTMLElement>('.mermaid-fig')];
    const hidden = new Map([...standIns].filter(([, old]) => old.isConnected).map(([figure, old]) => [old, figure]));
    const current = onPage.map((figure) => hidden.get(figure) ?? figure);
    const figures = all ? current : current.filter((figure) => !figure.querySelector('svg'));
    const id = ++drawing;
    if (figures.length) {
      await loadMermaid();
      if (id !== drawing) return;
      await window.drawDiagrams?.(figures);
      if (id !== drawing) return;
      for (const [figure, old] of standIns) {
        copyLines(old, figure);
        old.replaceWith(figure);
      }
      standIns.clear();
      markAll();
    }
    send({ type: 'diagrams', failed: current.filter((figure) => !figure.querySelector('svg')).length });
  };

  // ---- The page ----
  const showHead = ({ title, description, tags, folders, category }: PageHead): void => {
    root.dataset.cat = category;
    const item = (text: string): HTMLLIElement => {
      const li = document.createElement('li');
      li.append(Object.assign(document.createElement('a'), { textContent: text }));
      return li;
    };
    find('.path').hidden = !folders.length;
    find('.path ol').replaceChildren(...folders.map(item));
    find('h1').textContent = title || '제목 없음';
    find('.sub').textContent = description;
    find('.sub').hidden = !description;
    find('.tags').replaceChildren(...tags.map((tag) => item(`#${tag}`)));
  };
  /** Images of the draft are in the browser, those of the wiki beside the editor. */
  const address = (src: string): string => {
    if (!src.startsWith('/') || src.startsWith('//')) return src;
    const path = src.split(/[?#]/)[0] ?? '';
    let plain = path;
    try {
      plain = decodeURIComponent(path);
    } catch {
      // Not an escape, take it as it is
    }
    return images.get(plain) ?? wiki + path;
  };
  const prepare = (content: DocumentFragment): void => {
    for (const image of content.querySelectorAll('img')) image.setAttribute('src', address(image.getAttribute('src') ?? ''));
  };

  let html = '';
  let lines = 1;
  const render = (message: Extract<ToFrame, { type: 'render' }>): void => {
    html = message.html;
    lines = message.lines;
    if (root.lang !== message.lang) root.lang = message.lang;
    showHead(message.head);
    const { added, removed } = patch(article, html, prepare);
    for (const [figure, old] of standIns) if (removed.includes(old)) standIns.delete(figure);
    const old = removed.filter((e) => e.matches('.mermaid-fig') && e.querySelector('svg'));
    const fresh = added.filter((e): e is HTMLElement => e instanceof HTMLElement && e.matches('.mermaid-fig'));
    fresh.forEach((figure, i) => {
      const before = old[i];
      if (!before) return;
      for (const name of ['data-line', 'data-line-end']) before.setAttribute(name, figure.getAttribute(name) ?? '');
      adopt(before, figure);
      standIns.set(figure, before);
    });
    const ready = needFonts([find('.board'), ...added], ask);
    for (const [figure, before] of standIns) if (figure.isConnected) figure.replaceWith(before);
    watchWide(added, UI[message.lang]);
    anchors = undefined;
    if (added.length || removed.length) void ready.then(() => (markAll(), draw(false))).catch(() => send({ type: 'diagrams', failed: -1 }));
    requestAnimationFrame(() => send({ type: 'rendered', id: message.id }));
  };

  // ---- Scrolling ----
  let anchors: Anchor[] | undefined;
  new ResizeObserver(() => (anchors = undefined)).observe(document.body);
  const places = (): Anchor[] => {
    if (anchors) return anchors;
    const top = root.getBoundingClientRect().top;
    const found: Anchor[] = [{ line: 1, y: 0 }];
    for (const element of article.querySelectorAll<HTMLElement>('[data-line]')) {
      const box = element.getBoundingClientRect();
      found.push({ line: Number(element.dataset.line), y: box.top - top });
      if (element.dataset.lineEnd) found.push({ line: Number(element.dataset.lineEnd) + 1, y: box.bottom - top });
    }
    found.push({ line: lines + 1, y: root.scrollHeight });
    return (anchors = rising(found));
  };
  /** The pane that the reader moves leads; the other one follows and does not answer. */
  let isLeading = false;
  for (const name of ['wheel', 'pointermove', 'pointerdown', 'touchstart', 'keydown'] as const) {
    addEventListener(name, () => (isLeading = true), { passive: true });
  }
  let isQueued = false;
  addEventListener('scroll', () => {
    if (!isLeading || isQueued) return;
    isQueued = true;
    requestAnimationFrame(() => {
      isQueued = false;
      const ratio = progress(scrollY, innerHeight, root.scrollHeight);
      send({ type: 'scroll', line: lineAt(places(), scrollY + ratio * innerHeight), ratio });
    });
  });
  const follow = ({ line, ratio, mode }: Extract<ToFrame, { type: 'scroll' }>): void => {
    isLeading = false;
    const y = heightOf(places(), line);
    if (mode === 'reveal' && y > scrollY + innerHeight * 0.06 && y < scrollY + innerHeight * 0.9) return;
    scrollTo({ top: y - ratio * innerHeight, behavior: 'instant' });
  };

  // ---- Links lead nowhere by themselves: the frame must stay the preview ----
  const onClick = (event: MouseEvent): void => {
    const target = event.target as Element;
    const link = target.closest('a');
    if (link) {
      event.preventDefault();
      const href = link.getAttribute('href') ?? link.getAttribute('xlink:href') ?? '';
      if (href.startsWith('#')) {
        let id = href.slice(1);
        try {
          id = decodeURIComponent(id);
        } catch {
          // Not an escape, take it as it is
        }
        isLeading = true;
        document.getElementById(id)?.scrollIntoView({ behavior: 'instant' });
      } else if (href && event.button === 0) send({ type: 'link', href });
    }
    const button = target.closest('.md .code button');
    if (button) onCodeButton(button);
  };
  addEventListener('click', onClick);
  addEventListener('auxclick', onClick);
  // A file that is dropped here would open in place of the preview.
  for (const name of ['submit', 'dragover', 'drop']) addEventListener(name, (event) => event.preventDefault());

  port.addEventListener('message', ({ data }: MessageEvent<ToFrame>) => {
    if (data.type === 'render') render(data);
    else if (data.type === 'scroll') follow(data);
    else if (data.type === 'theme') {
      root.dataset.theme = data.theme;
      void draw(true);
    } else if (data.type === 'fonts') {
      setFaces(data.faces);
      find('#_fallbacks').textContent = data.css;
      void needFonts([document.body], ask).then(markAll);
    } else if (data.type === 'font') addFont(data.url, data.data);
    else if (data.type === 'image') {
      URL.revokeObjectURL(images.get(data.address) ?? '');
      images.set(data.address, URL.createObjectURL(data.blob));
    } else if (data.type === 'forget-images') {
      for (const url of images.values()) URL.revokeObjectURL(url);
      images.clear();
    }
  });
  port.start();
}
