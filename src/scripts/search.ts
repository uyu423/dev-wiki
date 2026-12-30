// The search dialog. Pagefind is loaded when it opens for the first time.
import type { SearchData } from '../components/SearchDialog.astro';
import { categoryName } from '../data/categories.ts';
import { fill } from '../i18n/ui.ts';
import { track } from '../lib/analytics.ts';
import { formatDate } from '../lib/dates.ts';
import { bestSections, highlight, nearestTag, queryWords, withoutHeading } from '../lib/search-query.ts';
import { SearchEngine, type Answer, type PostHit } from './search-engine.ts';

const PAGE = 10;

const setup = (dialog: HTMLDialogElement): void => {
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<T>(selector) as T;
  const input = $<HTMLInputElement>('input');
  const [status, maybe, chips, results, start] = [$('.s-status'), $('.s-maybe'), $('.s-chips'), $('.s-results'), $('.s-start')];
  const { lang, engines, folder, texts } = JSON.parse(dialog.dataset.search ?? '') as SearchData;

  let category = '';
  /** Goes up with every search. An answer that belongs to an older number is thrown away. */
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> = Promise.resolve();

  // ---- Loading ----
  let loading: Promise<SearchEngine[]> | undefined;
  const load = (): Promise<SearchEngine[]> => {
    loading ??= Promise.all(engines.map((l) => SearchEngine.load(folder, l, l === lang ? undefined : lang)));
    // Try again the next time.
    loading.catch(() => (loading = undefined));
    return loading;
  };
  const showError = (error: unknown): void => {
    console.warn('Search failed', error);
    status.textContent = import.meta.env.DEV
      ? 'The search index is made by `pnpm build`. Look at the search with `pnpm build && pnpm preview`.'
      : texts.error;
  };

  // ---- Results ----
  const item = (hit: PostHit, hitLang: string, words: string[]): string => {
    const { title, subtitle = '', topic = '' } = hit.meta;
    const other = hitLang === lang ? '' : ` lang="${hitLang}"`;
    const link = other && `${other} hreflang="${hitLang}"`;
    const sections = bestSections(hit.sub_results, words);
    const description = highlight(subtitle, words);
    // The sections bring their own excerpts. Without one, show where the text matches.
    const excerpt =
      description.includes('<mark>') || (!sections.length && !hit.excerpt.includes('<mark>'))
        ? description
        : sections.length
          ? ''
          : hit.excerpt;
    const date = hit.filters.date?.[0];
    const top = hit.filters.category?.[0];
    return `<li${top ? ` data-cat="${highlight(top, [])}"` : ''}>
      <a class="s-hit" href="${hit.url}"${link}>
        <span class="s-meta">${topic && `<span class="s-cat">${highlight(topic, [])}</span>`}${date ? `<time datetime="${date}" lang="${lang}">${formatDate(new Date(date), lang)}</time>` : ''}</span>
        <span class="s-title">${highlight(title, words)}</span>${excerpt && `<span class="s-ex">${excerpt}</span>`}
      </a>${sections
        .map((s) => {
          const text = withoutHeading(s.excerpt, s.title);
          return `<a class="s-sub" href="${s.url}"${link}><span class="s-title">${highlight(s.title, words)}</span>${text && `<span class="s-ex">${text}</span>`}</a>`;
        })
        .join('')}
    </li>`;
  };
  const items = async (answer: Answer, from: number, hitLang: string): Promise<string> => {
    const hits = await Promise.all(answer.hits.slice(from, from + PAGE).map((hit) => hit.data()));
    return hits.map((hit) => item(hit, hitLang, answer.used)).join('');
  };

  /** A list with a button for the rest */
  const group = (answer: Answer, html: string, hitLang: string, mine: number): HTMLElement[] => {
    const list = document.createElement('ul');
    list.className = 'plain';
    list.innerHTML = html;
    const parts: HTMLElement[] = [list];
    if (hitLang !== lang) {
      const heading = document.createElement('h2');
      heading.textContent = texts.inKorean;
      parts.unshift(heading);
    }
    if (answer.hits.length > PAGE) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 's-more';
      const label = () => (more.textContent = fill(texts.more, answer.hits.length - list.children.length));
      label();
      more.addEventListener('click', async () => {
        const from = list.children.length;
        try {
          const next = await items(answer, from, hitLang);
          // A second click while the first was loading, or a new query
          if (mine !== turn || list.children.length !== from) return;
          list.insertAdjacentHTML('beforeend', next);
          list.children[from]?.querySelector('a')?.focus();
          if (list.children.length < answer.hits.length) label();
          else more.remove();
        } catch (error) {
          showError(error);
        }
      });
      parts.push(more);
    }
    return parts;
  };

  const showChips = (answers: Answer[]): void => {
    const counts = new Map<string, number>();
    for (const answer of answers) {
      for (const [id, n] of Object.entries(answer.counts)) if (n) counts.set(id, (counts.get(id) ?? 0) + n);
    }
    chips.hidden = counts.size < 2;
    const all = [...counts.values()].reduce((a, b) => a + b, 0);
    const hadFocus = chips.contains(document.activeElement);
    chips.replaceChildren(
      ...[['', all] as const, ...[...counts].sort((a, b) => b[1] - a[1])].map(([id, n]) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.dataset.pick = id;
        chip.setAttribute('aria-pressed', String(id === category));
        chip.innerHTML = `${highlight(id ? categoryName(id, lang) : texts.all, [])} <b>${n}</b>`;
        return chip;
      }),
    );
    if (hadFocus) chips.querySelector<HTMLElement>('[aria-pressed=true]')?.focus();
  };

  const clear = (isStart: boolean): void => {
    status.textContent = '';
    maybe.hidden = chips.hidden = true;
    results.replaceChildren();
    start.hidden = !isStart;
  };

  const search = async (): Promise<void> => {
    const mine = ++turn;
    const text = input.value.trim();
    const words = queryWords(text);
    if (!words.length) return clear(true);
    const slow = setTimeout(() => {
      if (mine === turn) status.textContent = texts.loading;
    }, 400);
    try {
      const all = await load();
      const ask = (id: string) => Promise.all(all.map((engine) => engine.find(words, id)));
      let answers = await ask(category);
      if (mine !== turn) return;
      if (category && !answers.some((a) => a.counts[category])) {
        category = '';
        answers = await ask('');
      }
      // A page that contains the word is better than one with a similar word.
      if (answers.some((a) => a.isExact && a.hits.length)) answers = answers.map((a) => (a.isExact ? a : { ...a, hits: [], counts: {} }));
      const lists = await Promise.all(answers.map((answer, i) => items(answer, 0, engines[i] ?? lang)));
      const total = answers.reduce((n, a) => n + a.hits.length, 0);
      const tag = total || words.length > 1 ? undefined : nearestTag(words[0] ?? '', (await Promise.all(all.map((e) => e.tags()))).flat());
      if (mine !== turn) return;

      clear(false);
      results.replaceChildren(
        ...answers.flatMap((answer, i) => (answer.hits.length ? group(answer, lists[i] ?? '', engines[i] ?? lang, mine) : [])),
      );
      showChips(answers);
      const similar = answers.find((a) => !a.isExact && a.hits.length);
      const found = fill(texts.found, total);
      status.textContent = !total ? fill(texts.none, text) : similar ? `${fill(texts.instead, text, similar.used.join(' '))} ${found}` : found;
      if (tag) {
        maybe.hidden = false;
        const button = maybe.querySelector('button');
        if (button) button.textContent = tag;
      }
      $('.s-body').scrollTop = 0;
    } catch (error) {
      if (mine !== turn) return;
      clear(true);
      showError(error);
    } finally {
      clearTimeout(slow);
    }
  };
  const run = (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    return (running = search());
  };

  // ---- Opening and closing ----
  const open = (): void => {
    if (!dialog.open) dialog.showModal();
    input.focus();
    input.select();
    // Get ready while the reader is typing. Text from before a failed attempt is searched now,
    // but a search that has begun meanwhile must go on: Enter may be waiting for it.
    const before = turn;
    load().then(
      () => {
        if (turn === before && !timer && input.value.trim() && !results.childElementCount) void run();
      },
      (error: unknown) => {
        clear(true);
        showError(error);
      },
    );
  };
  for (const button of document.querySelectorAll('[data-search-open]')) button.addEventListener('click', open);
  $('.s-close').addEventListener('click', () => dialog.close());

  dialog.addEventListener('click', (event) => {
    const target = event.target as Element;
    if (target === dialog) dialog.close(); // the backdrop
    // A link that opens in a new tab leaves the dialog as it is.
    if (target.closest('a') && !event.metaKey && !event.ctrlKey && !event.shiftKey) dialog.close();
    const chip = target.closest<HTMLElement>('[data-pick]');
    if (chip) {
      category = chip.dataset.pick ?? '';
      void run();
    }
    if (target.closest('.s-maybe button')) {
      input.value = target.textContent ?? '';
      input.focus();
      void run();
    }
  });
  // One event for a finished search, not one for every letter
  let sent = '';
  dialog.addEventListener('close', () => {
    const term = input.value.trim();
    if (!queryWords(term).length || term === sent) return;
    sent = term;
    track({ name: 'search', search_term: term });
  });
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => void run(), 120);
  });

  // ---- Keyboard ----
  addEventListener('keydown', (event) => {
    const isTyping = (event.target as Element).closest?.('input,textarea,select,[contenteditable]');
    const hasModifier = event.metaKey || event.ctrlKey || event.altKey;
    // `code` is the same key when a Korean layout is active.
    const isK = (event.key.toLowerCase() === 'k' || event.code === 'KeyK') && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
    if (isK || (event.key === '/' && !hasModifier && !isTyping)) {
      event.preventDefault();
      open();
    }
  });
  dialog.addEventListener('keydown', (event) => {
    // The key belongs to the input method while it composes a syllable. Safari only tells by 229.
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      // By hand: the first Escape would only empty the field, and the page has panels of its own.
      event.preventDefault();
      event.stopPropagation();
      dialog.close();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const links = [...dialog.querySelectorAll<HTMLElement>('.s-body a, .s-more')].filter((a) => a.checkVisibility());
      const next = links.indexOf(document.activeElement as HTMLElement) + (event.key === 'ArrowDown' ? 1 : -1);
      event.preventDefault();
      if (next < 0) input.focus();
      else links[Math.min(next, links.length - 1)]?.focus();
    } else if (event.key === 'Enter' && event.target === input) {
      event.preventDefault();
      // The answer may still be on its way, or the last letters may not have been searched yet.
      const answer = timer ? run() : running;
      const mine = turn;
      void answer.then(() => {
        if (mine === turn && dialog.open) results.querySelector<HTMLElement>('.s-hit')?.click();
      });
    }
  });
};

const dialog = document.querySelector<HTMLDialogElement>('#_search');
if (dialog) setup(dialog);
