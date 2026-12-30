// What the search does around Pagefind: Korean particles, checking an answer, marking words.
// Plain functions without a browser, so that they can be tested on their own.
import type { Lang } from '../i18n/langs.ts';

const HANGUL_END = /[\uac00-\ud7a3]$/;
const JAMO = /[\u1100-\u11ff\u3130-\u318f]+/g;

// Longest first. Pagefind finds `코루틴을` from `코루틴`, but not the other way round.
// `c` follows a final consonant, `v` a vowel, so that `전문가` keeps its last syllable.
const PARTICLES: [string, 'c' | 'v' | ''][] = [
  ['으로부터', 'c'], ['에서부터', ''], ['이라는', 'c'], ['에서는', ''], ['에서도', ''], ['에서의', ''], ['으로는', 'c'], ['으로도', 'c'],
  ['까지는', ''], ['로부터', 'v'], ['에게서', ''], ['이라고', 'c'], ['이란', 'c'], ['에서', ''], ['에게', ''], ['에는', ''], ['에도', ''],
  ['으로', 'c'], ['까지', ''], ['부터', ''], ['처럼', ''], ['보다', ''], ['마다', ''], ['라는', 'v'], ['라고', 'v'], ['이나', 'c'],
  ['로는', ''], ['로도', ''], ['과의', 'c'], ['와의', 'v'], ['을', 'c'], ['를', 'v'], ['은', 'c'], ['는', 'v'], ['이', 'c'], ['가', 'v'],
  ['과', 'c'], ['와', 'v'], ['의', ''], ['에', ''], ['도', ''], ['만', ''], ['로', ''],
];
const hasFinal = (syllable: string): boolean => (syllable.charCodeAt(0) - 0xac00) % 28 !== 0;

/**
 * `샤드키를` -> `샤드키`, `MongoDB는` -> `MongoDB`. This is a guess: `재시도` also ends like a particle,
 * so the caller has to look up whether the rest is a word.
 */
export function stripParticle(word: string): string {
  if (!HANGUL_END.test(word)) return word;
  for (const [particle, after] of PARTICLES) {
    if (!word.endsWith(particle)) continue;
    const stem = word.slice(0, -particle.length);
    const isHangul = HANGUL_END.test(stem);
    // One syllable is only safe before an object marker: `락을`, but not `회의`.
    if (stem.length < 2 && !(isHangul && /^[을를]$/.test(particle))) continue;
    // ㄹ takes 로 like a vowel. Behind Latin letters the sound is unknown.
    if (isHangul && after && (after === 'c') !== hasFinal(stem.at(-1) ?? '')) continue;
    return stem;
  }
  return word;
}

/** The words to search for. Half-typed syllables at the end of a word (`코루ㅌ`) are left out. */
export function queryWords(text: string): string[] {
  return text
    .normalize('NFC')
    .split(/\s+/)
    .map((word) => word.replace(/^#+/, '').replace(JAMO, ''))
    .filter((word) => /[\p{L}\p{N}]/u.test(word));
}

/** `샤드 키` is also written `샤드키`. Undefined when joining makes no sense. */
export const joinedQuery = (words: string[]): string | undefined =>
  words.length === 2 && words.every((w) => /^[\uac00-\ud7a3]+$/.test(w)) ? words.join('') : undefined;

/** The form in which Pagefind compares words: lower case, no accents, no punctuation except `#` and `_`. */
export const foldText = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/(?![\u3099\u309a])\p{M}/gu, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/(?!#)[\p{Pd}\p{Pe}\p{Pf}\p{Pi}\p{Po}\p{Ps}]/gu, '');

/** Pagefind cuts Japanese and Chinese queries into words with the same segmenter. */
export function searchTerms(words: string[], lang: Lang): string[] {
  if (lang !== 'ja' && lang !== 'zh') return words;
  const segmenter = new Intl.Segmenter(lang, { granularity: 'word' });
  return words.flatMap((w) => [...segmenter.segment(w)].filter((s) => s.isWordLike).map((s) => s.segment));
}

/**
 * For a word that no post contains, Pagefind silently takes the longest indexed word that it starts
 * with: `corutine` finds posts with `co`. This tells what was really found, from the text of one hit.
 * @returns the word itself, a shorter word that is still a fair answer, or undefined
 */
export function foundPart(word: string, hit: string, lang: Lang): string | undefined {
  const wanted = foldText(word);
  const text = foldText(hit);
  if (!wanted || text.includes(wanted)) return word;
  let length = 0;
  for (const other of new Set(text.split(/[\s\u200b]+/))) {
    let n = 0;
    while (n < wanted.length && wanted[n] === other[n]) n++;
    length = Math.max(length, n);
  }
  // English and Spanish words are compared by their stem: `retries` finds `retry`.
  const isStemmed = (lang === 'en' || lang === 'es') && /^[a-z]+$/.test(wanted);
  if (isStemmed && length >= 3 && length >= wanted.length - 4) return word;
  const least = /^[\x00-\x7f]*$/.test(wanted) ? 4 : 2;
  return length >= least && length >= wanted.length / 2 ? wanted.slice(0, length) : undefined;
}

/** Number of typing mistakes between two words; two swapped letters are one. */
export function typos(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)));
  const at = (i: number, j: number): number => rows[i]?.[j] ?? Infinity;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      let best = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) best = Math.min(best, at(i - 2, j - 2) + 1);
      (rows[i] ?? [])[j] = best;
    }
  }
  return at(a.length, b.length);
}

/** The tag that was probably meant: `corutine` -> `coroutine` */
export function nearestTag(word: string, tags: string[]): string | undefined {
  const wanted = foldText(word);
  const limit = wanted.length < 4 ? 0 : wanted.length < 8 ? 1 : 2;
  let best: { tag: string; n: number } | undefined;
  for (const tag of tags) {
    if (Math.abs(tag.length - wanted.length) > limit) continue;
    const n = typos(wanted, tag);
    if (n > 0 && n <= limit && n < (best?.n ?? Infinity)) best = { tag, n };
  }
  return best?.tag;
}

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

/** Plain text -> HTML with the words in `<mark>` */
export function highlight(text: string, words: string[]): string {
  const parts = words.filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!parts.length) return escapeHtml(text);
  return text
    .split(new RegExp(`(${parts.sort((a, b) => b.length - a.length).join('|')})`, 'gi'))
    .map((part, i) => (i % 2 ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part)))
    .join('');
}

/** Pagefind starts the excerpt of a section with its heading, which is shown above it already. */
export function withoutHeading(excerpt: string, heading: string): string {
  const parts = excerpt.match(/<\/?mark>|&lt;|&gt;|[\s\S]/g) ?? [];
  const wanted = [...heading.replace(/\s+/g, '')];
  let i = 0;
  while (wanted.length && i < parts.length) {
    const part = parts[i++] ?? '';
    if (/^<\/?mark>$/.test(part) || !part.trim()) continue;
    if (part.replace('&lt;', '<').replace('&gt;', '>') !== wanted.shift()) return excerpt;
  }
  return parts.slice(i).join('').replace(/^(?:\s|\.|<\/mark>)+/, '');
}

export interface Section {
  title: string;
  url: string;
  excerpt: string;
  plain_excerpt: string;
}

/** Up to 3 sections of a post: those with the most words of the query, in the order of the post. */
export function bestSections(sections: Section[], words: string[], max = 3): Section[] {
  const wanted = words.map(foldText);
  return sections
    .filter((s) => s.url.includes('#'))
    .map((section, order) => {
      const title = foldText(section.title);
      const text = foldText(section.plain_excerpt);
      const score = wanted.reduce((n, w) => n + (title.includes(w) ? 2 : 0) + (text.includes(w) ? 1 : 0), 0);
      return { section, order, score };
    })
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, max)
    .sort((a, b) => a.order - b.order)
    .map((s) => s.section);
}
