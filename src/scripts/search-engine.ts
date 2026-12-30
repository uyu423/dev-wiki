// One Pagefind index in the browser: loading it, and asking it in a way that suits Korean.
import type { Lang } from '../i18n/langs.ts';
import { foundPart, joinedQuery, searchTerms, stripParticle, type Section } from '../lib/search-query.ts';

/** The part of a Pagefind fragment that the dialog uses */
export interface PostHit {
  url: string;
  content: string;
  excerpt: string;
  meta: { title: string; subtitle?: string; tags?: string; topic?: string };
  filters: { category?: string[]; date?: string[]; tag?: string[] };
  sub_results: Section[];
}
type Filters = Record<string, string>;
interface Result {
  results: { data: () => Promise<PostHit> }[];
  filters: Record<string, Record<string, number>>;
}
interface Pagefind {
  options: (options: Record<string, unknown>) => Promise<void>;
  preload: (term: string | null, options: { filters: Filters }) => Promise<void>;
  search: (term: string | null, options: { filters: Filters }) => Promise<Result>;
  filters: () => Promise<Record<string, Record<string, number>>>;
}

export interface Answer {
  hits: Result['results'];
  /** Number of posts per category, whatever category is chosen */
  counts: Record<string, number>;
  /** The words that were really found; shorter than the query when no post contains it */
  used: string[];
  isExact: boolean;
}

const NOTHING: Answer = { hits: [], counts: {}, used: [], isExact: true };

export class SearchEngine {
  readonly #pagefind: Pagefind;
  readonly #lang: Lang;
  readonly #filters: Filters;

  private constructor(pagefind: Pagefind, lang: Lang, filters: Filters) {
    this.#pagefind = pagefind;
    this.#lang = lang;
    this.#filters = filters;
  }

  /**
   * @param folder  address of the folder with one index per language
   * @param missing only posts without a translation into this language
   */
  static async load(folder: string, lang: Lang, missing?: Lang): Promise<SearchEngine> {
    // Each index comes with its own script: two indexes in one script overwrite each other's memory.
    const pagefind = (await import(/* @vite-ignore */ `${folder}/${lang}/pagefind.js`)) as Pagefind;
    await pagefind.options({ excerptLength: 24, excerptEllipsis: '…' });
    // Pagefind counts categories only once their filter is loaded. This also shows early that all files are there.
    await pagefind.preload(null, { filters: { category: '' } });
    return new SearchEngine(pagefind, lang, missing ? { missing } : {});
  }

  async #ask(query: string, words: string[]): Promise<Answer & { query: string }> {
    const { results, filters } = await this.#pagefind.search(query, { filters: this.#filters });
    const first = await results[0]?.data();
    if (!first) return { ...NOTHING, query };
    const text = [first.content, ...Object.values(first.meta)].join(' ');
    const used = words.map((word) => foundPart(word, text, this.#lang));
    if (!used.every((word) => word !== undefined)) return { ...NOTHING, query };
    return { hits: results, counts: filters.category ?? {}, used, isExact: used.join() === words.join(), query };
  }

  /** Takes the particle off a word, if posts use the rest as a word or if there is no other answer. */
  async #stem(word: string): Promise<string> {
    const stem = stripParticle(word);
    if (stem === word) return word;
    // In quotes: exactly this word, not words that begin with it
    const { results } = await this.#pagefind.search(`"${stem}"`, { filters: {} });
    if (results.length) return stem;
    const whole = await this.#ask(word, [word]);
    return whole.isExact && whole.hits.length ? word : stem;
  }

  async find(typed: string[], category: string): Promise<Answer> {
    const words = await Promise.all(typed.map((word) => this.#stem(word)));
    let answer = await this.#ask(words.join(' '), searchTerms(words, this.#lang));

    const joined = joinedQuery(words);
    if (joined) {
      const other = await this.#ask(joined, [joined]);
      if (other.isExact && other.hits.length > answer.hits.length) answer = other;
    }
    // A wrong last syllable: `코루팀` is no beginning of any word, `코루` is.
    const [word = ''] = words;
    if (!answer.hits.length && words.length === 1 && /^[\uac00-\ud7a3]{3,}$/.test(word)) {
      for (let n = word.length - 1; n >= Math.max(2, word.length / 2) && !answer.hits.length; n--) {
        const other = await this.#ask(word.slice(0, n), [word.slice(0, n)]);
        if (other.isExact) answer = { ...other, isExact: false };
      }
    }
    if (!category || !answer.hits.length) return answer;
    const { results } = await this.#pagefind.search(answer.query, { filters: { ...this.#filters, category } });
    return { ...answer, hits: results };
  }

  async tags(): Promise<string[]> {
    return Object.keys((await this.#pagefind.filters()).tag ?? {});
  }
}
