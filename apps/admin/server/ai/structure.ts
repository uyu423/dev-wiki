// What a text must keep when it is translated or refined: code, links, numbers, tables and headings. Compared by code,
// because the model says that it kept everything also when it did not.
import { analyze, type Markdown } from '../../../../scripts/authoring/markdown.ts';
import type { Lang } from '../../../../src/i18n/langs.ts';

// ---- Code blocks ----

const MARKS = [['⟦', '⟧'], ['⟪', '⟫'], ['⦃', '⦄'], ['⧼', '⧽']] as const;

export interface Masked {
  text: string;
  blocks: string[];
  /** The line that stands for block n */
  mark(n: number): string;
}

/** Puts a mark in the place of each code block. The model sees neither the code nor what is written in it. */
export function hideCode(body: string): Masked {
  // A pair that the text does not use, so that a mark is always one of ours
  const [open, close] = MARKS.find(([a, b]) => !body.includes(a) && !body.includes(b)) ?? ['⟦code-', '⟧'];
  const mark = (n: number): string => `${open}${n}${close}`;
  const lines = body.split('\n');
  const blocks: string[] = [];
  const kept: string[] = [];
  let next = 0;
  for (const { line, end } of analyze(body).code) {
    kept.push(...lines.slice(next, line - 1), mark(blocks.length));
    blocks.push(lines.slice(line - 1, end).join('\n'));
    next = end;
  }
  return { text: [...kept, ...lines.slice(next)].join('\n'), blocks, mark };
}

/** Undefined unless every mark is there once, in order and alone on its line. */
export function showCode(text: string, { blocks, mark }: Masked): string | undefined {
  const [open = '', close = ''] = mark(0).split('0');
  const lines = text.split('\n');
  let n = 0;
  for (const [i, line] of lines.entries()) {
    if (!line.includes(open) && !line.includes(close)) continue;
    const block = line.trim() === mark(n) ? blocks[n++] : undefined;
    if (block === undefined) return undefined;
    lines[i] = block;
  }
  return n === blocks.length ? lines.join('\n') : undefined;
}

// ---- Sections ----

/** The body cut before each `##`. Joined again they are the same text. */
export function splitSections(body: string): string[] {
  const lines = body.split('\n');
  const starts = analyze(body)
    .headings.filter(({ depth, line }) => depth <= 2 && /^ {0,3}#{1,2}[ \t]/.test(lines[line - 1] ?? ''))
    .map(({ line }) => line - 1);
  const sections: string[] = [];
  let from = 0;
  for (const start of starts) {
    if (lines.slice(from, start).some((line) => line.trim())) {
      sections.push(`${lines.slice(from, start).join('\n')}\n`);
      from = start;
    }
  }
  sections.push(lines.slice(from).join('\n'));
  return sections.filter((section) => section !== '');
}

export const headingOf = (section: string): string => /^\s*#{1,6}[ \t]+(.+)/.exec(section)?.[1]?.trim() ?? '';

// ---- Numbers ----

const SMALL: Record<Lang, string[][]> = {
  // Only the beginning of a word is compared: `두 달`, `셋이`
  ko: ['', '하나|한 |첫', '둘|두 ', '셋|세 |석 ', '넷|네 |넉 ', '다섯', '여섯', '일곱', '여덟', '아홉', '열 |열흘', '열한 ', '열두 '].map((s) => s.split('|').filter(Boolean)),
  en: ['zero|no', 'one|once|first|single|a|an', 'two|twice|second|both|double|pair', 'three|third|triple', 'four|fourth', 'five|fifth', 'six|sixth', 'seven|seventh', 'eight|eighth', 'nine|ninth', 'ten|tenth', 'eleven|eleventh', 'twelve|twelfth'].map((s) => s.split('|')),
  es: ['cero|ningún|ninguno|ninguna', 'un|uno|una|primer|primero|primera|único|única', 'dos|segundo|segunda|ambos|ambas|doble', 'tres|tercer|tercero|tercera', 'cuatro|cuarto|cuarta', 'cinco|quinto|quinta', 'seis|sexto|sexta', 'siete|séptimo|séptima', 'ocho|octavo|octava', 'nueve|noveno|novena', 'diez|décimo|décima', 'once', 'doce'].map((s) => s.split('|')),
  ja: ['ゼロ|零', '一', '二|両', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'].map((s) => s.split('|')),
  zh: ['零', '一', '二|两|兩', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'].map((s) => s.split('|')),
};
const UNITS: Record<string, number> = { 천: 1e3, 만: 1e4, 억: 1e8, 조: 1e12, 千: 1e3, 万: 1e4, 萬: 1e4, 億: 1e8, 亿: 1e8, 兆: 1e12, k: 1e3, thousand: 1e3, mil: 1e3, m: 1e6, million: 1e6, millones: 1e6, billion: 1e9 };
const NUMBER = /\d+(?:[.,]\d+)*/g;

interface Found {
  written: string;
  /** Every way to read it: `1.726` is a version or a Spanish thousand */
  values: Set<string>;
  isMonth: boolean;
}

/** Running text without what is compared on its own: addresses, code and tags */
const plain = (text: string): string =>
  text
    .replace(/(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g, ' ')
    .replace(/\]\([^)]*\)|https?:\/\/[^\s)>]+|<[^>]*>|\[\^[^\]]+\]/g, ' ')
    .replace(/^[ \t>]*\d+[.)][ \t]/gm, ' ');

function numbersIn(text: string): Found[] {
  const source = plain(text);
  return [...source.matchAll(NUMBER)].map((match) => {
    const written = match[0];
    const after = source.slice(match.index + written.length);
    const values = new Set([written]);
    if (/^\d{1,3}(?:[.,]\d{3})+$/.test(written)) values.add(written.replace(/[.,]/g, ''));
    if (/^\d+,\d+$/.test(written)) values.add(written.replace(',', '.'));
    const unit = /^\s?([천만억조千万萬億亿兆]|(?:k|m|thousand|million|billion|mil|millones)\b)/i.exec(after)?.[1]?.toLowerCase();
    if (unit) for (const value of [...values]) values.add(String(Math.round(Number(value) * UNITS[unit]! * 1000) / 1000));
    for (const value of [...values]) if (/^0\d+$/.test(value)) values.add(value.replace(/^0+(?=\d)/, ''));
    return { written, values, isMonth: /^월(?![간요])/.test(after) };
  });
}

const overlaps = (a: Set<string>, b: Set<string>): boolean => [...a].some((value) => b.has(value));

/** Numbers of `before` that are not in `after`. Small ones may be written as words in another language. */
export function lostNumbers(before: string, after: string, lang: Lang): string[] {
  const there = numbersIn(after);
  const words = plain(after).toLowerCase();
  const isLost = ({ written, values, isMonth }: Found): boolean => {
    if (there.some((other) => overlaps(values, other.values))) return false;
    if (isMonth && (lang === 'en' || lang === 'es')) return !monthNames(lang, Number(written)).some((name) => words.includes(name));
    const forms = SMALL[lang]?.[Number(written)] ?? [];
    if (lang === 'ja' || lang === 'zh') return !forms.some((form) => words.includes(form));
    return !forms.some((form) => new RegExp(`(?<!\\p{L})${form}${lang === 'ko' ? '' : '(?!\\p{L})'}`, 'u').test(words));
  };
  return [...new Set(numbersIn(before).filter(isLost).map(({ written }) => written))];
}

function monthNames(lang: 'en' | 'es', month: number): string[] {
  const date = new Date(Date.UTC(2000, month - 1, 1));
  const name = new Intl.DateTimeFormat(lang, { month: 'long', timeZone: 'UTC' }).format(date).toLowerCase();
  return month >= 1 && month <= 12 ? [name, name.slice(0, 3)] : [];
}

/** Numbers that the answer added. `사흘` may become `3`, so small ones are allowed in a translation. */
export function addedNumbers(before: string, after: string, allowedUpTo = -1): string[] {
  const known = numbersIn(before);
  const isNew = ({ written, values }: Found): boolean => !(Number(written) <= allowedUpTo) && !known.some((other) => overlaps(values, other.values));
  return [...new Set(numbersIn(after).filter(isNew).map(({ written }) => written))];
}

/** How a number comes from two numbers of a text: `382 - 369` */
export function calculation(number: string, text: string): string | undefined {
  const wanted = Number(number.replaceAll(',', ''));
  const given = [...new Map(numbersIn(text).map(({ written }) => [Number(written.replaceAll(',', '')), written]))].filter(([value]) => !Number.isNaN(value));
  for (const [i, [a, first]] of given.entries()) {
    for (const [b, second] of given.slice(i + 1)) {
      if (Math.abs(a - b) === wanted) return a > b ? `${first} - ${second}` : `${second} - ${first}`;
      if (a + b === wanted) return `${first} + ${second}`;
    }
  }
  return undefined;
}

// ---- Comparison ----

/** A rule, and the things that break it, for the person and for the second try of the model */
export interface Difference {
  rule: 'code' | 'inline-code' | 'links' | 'images' | 'headings' | 'tables' | 'lists' | 'paragraphs' | 'html' | 'math' | 'notes' | 'numbers' | 'korean' | 'terms';
  message: string;
}

const sorted = (values: string[]): string => [...values].sort().join('\n');
const few = (values: string[]): string => `${values.slice(0, 5).join(', ')}${values.length > 5 ? ', …' : ''}`;
const all = (text: string, pattern: RegExp): string[] => [...text.matchAll(pattern)].map((match) => match[1] ?? match[0]);

interface Shape {
  md: Markdown;
  /** With inline code blanked out */
  text: string;
  inline: string[];
  tables: string;
  lists: number;
  paragraphs: number;
}

function shapeOf(text: string): Shape {
  const md = analyze(text);
  const lines = text.split('\n');
  const rows = lines.filter((line) => /^[ \t>]*\|/.test(line)).map((line) => line.replace(/\\\|/g, '').replace(/`[^`]*`/g, '').split('|').length);
  return {
    md,
    text: md.textLines.join('\n'),
    inline: all(text, /(?<!`)`([^`\n]+)`(?!`)/g).map((code) => code.trim()),
    tables: rows.join(),
    lists: lines.filter((line) => /^[ \t>]*(?:[-*+]|\d+[.)])[ \t]/.test(line)).length,
    paragraphs: text.split(/\n[ \t]*\n/).filter((part) => part.trim()).length,
  };
}

/** HTML tags and comments. What an attribute says to people is translated. */
const tags = (text: string): string[] =>
  all(text, /<(?:\/?[a-z][^>]*|!--[\s\S]*?--)>/gi).map((tag) => tag.replace(/\b(alt|title|aria-label)\s*=\s*(?:"[^"]*"|'[^']*')/gi, '$1'));

/** What `after` lost or added against `before`. Both with their code blocks hidden. */
export function compareStructure(before: string, after: string): Difference[] {
  const [a, b] = [shapeOf(before), shapeOf(after)];
  const found: Difference[] = [];
  const same = (rule: Difference['rule'], name: string, left: string[], right: string[]): void => {
    if (sorted(left) === sorted(right)) return;
    const missing = left.filter((value) => !right.includes(value));
    const extra = right.filter((value) => !left.includes(value));
    const what = [missing.length && `missing ${few(missing)}`, extra.length && `added ${few(extra)}`].filter(Boolean).join('; ');
    found.push({ rule, message: `${name}: ${what || `${right.length} instead of ${left.length}`}` });
  };
  const count = (rule: Difference['rule'], name: string, left: number, right: number): void => {
    if (left !== right) found.push({ rule, message: `${name}: ${right} instead of ${left}` });
  };
  const depths = (shape: Shape): string => shape.md.headings.map(({ depth }) => '#'.repeat(depth)).join(' ');
  // A bare address takes the particle behind it: `https://example.com의`
  const urls = (links: Markdown['links']): string[] => links.map(({ url, text: label }) => (/^https?:/.test(label) ? url.replace(/[가-힣]+$/, '') : url));

  if (b.md.code.length !== a.md.code.length) found.push({ rule: 'code', message: 'code blocks: write none, only keep the marks' });
  // `시스템 설정 > 트랙패드` is text that is translated. Then only the number of codes has to be the same.
  const fixed = a.inline.filter((code) => !hasKorean(code));
  if (fixed.length === a.inline.length) same('inline-code', 'inline code', a.inline, b.inline);
  else {
    const missing = fixed.filter((code) => !b.inline.includes(code));
    if (missing.length || a.inline.length !== b.inline.length) found.push({ rule: 'inline-code', message: `inline code: missing ${few(missing) || 'some'}` });
  }
  same('links', 'link addresses', urls(a.md.links), urls(b.md.links));
  same('images', 'image addresses', urls(a.md.images), urls(b.md.images));
  if (depths(a) !== depths(b)) found.push({ rule: 'headings', message: `headings: "${depths(b)}" instead of "${depths(a)}"` });
  if (a.tables !== b.tables) found.push({ rule: 'tables', message: 'tables: another number of rows or columns' });
  count('lists', 'list items', a.lists, b.lists);
  count('paragraphs', 'paragraphs', a.paragraphs, b.paragraphs);
  same('html', 'HTML tags', tags(a.text), tags(b.text));
  same('math', 'math', all(a.text, /\$\$[\s\S]*?\$\$/g), all(b.text, /\$\$[\s\S]*?\$\$/g));
  same('notes', 'footnotes and alerts', all(a.text, /\[(?:\^[^\]]+|![A-Z]+)\]/g), all(b.text, /\[(?:\^[^\]]+|![A-Z]+)\]/g));
  return found;
}

/** Korean words outside code, addresses and tags */
export const koreanIn = (text: string): string[] => [...new Set(plain(text).match(/[가-힣ㄱ-ㆎ]+/g) ?? [])];

export const hasKorean = (text: string): boolean => /[가-힣]/.test(text);
