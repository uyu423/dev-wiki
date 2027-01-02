// Translates a Korean post section by section, and later only the sections that have changed. What a person wrote into
// a translation is never replaced: a new translation is then only a proposal beside it.
import { analyze } from '../../../../scripts/authoring/markdown.ts';
import { lengthLimits } from '../../../../scripts/authoring/text-rules.ts';
import type { Lang } from '../../../../src/i18n/langs.ts';
import type { Model } from './client.ts';
import { AiError } from './errors.ts';
import { losesSiteName, SITE_NAME, termsFor, VOICE, voiceProblems, type Target } from './glossary.ts';
import { cleanLine, cleanText, lengthOf, material, needText, parseObject } from './material.ts';
import { digest, writeRecord, type Pair } from './record.ts';
import { addedNumbers, compareStructure, hasKorean, headingOf, hideCode, koreanIn, lostNumbers, showCode, splitSections, type Difference } from './structure.ts';

export type { Target } from './glossary.ts';

const MAX_BODY = 200_000;
/** `사흘` and `스무 개` become digits in other languages. */
const SPELLED = 31;
const NAMES: Record<Target, string> = { en: 'English', ja: 'Japanese', zh: 'Simplified Chinese', es: 'Spanish' };

export interface PostText {
  title: string;
  description: string;
  /** Without the frontmatter */
  body: string;
}

export interface Existing extends PostText {
  /** From `findRecord`. Undefined when the history does not say what the model wrote. */
  record?: Pair[] | undefined;
  /** Without a record: the Korean post as it was at the last commit that changed this translation */
  earlier?: PostText | undefined;
}

export interface Problem {
  /** `title` stands for title and subtitle, a number for a section */
  at: 'title' | number;
  heading: string;
  rule: Difference['rule'] | 'language';
  message: string;
}

export interface Part {
  /** `kept`: was there before. `conflict`: the Korean text has changed, but a person wrote this translation. */
  state: 'translated' | 'kept' | 'conflict';
  source: string;
  text: string;
  /** With a conflict: what the model would write. Undefined when that failed its checks. */
  proposal?: string | undefined;
  pair: Pair;
}

export interface Translation extends PostText {
  lang: Target;
  /**
   * `done`: everything says what the Korean post says.
   * `review`: nothing of a person was replaced, so something is older than the Korean post. A person decides.
   */
  state: 'done' | 'review';
  /** Title, subtitle, then the sections */
  parts: Part[];
  /** The line for the message of the commit that writes this translation */
  record: string | undefined;
  /** When the sections do not correspond any more: the existing text stays as it is, this is a whole new one. */
  proposal?: Translation | undefined;
  /** What a person should look at, though it does not stop the translation */
  notes: string[];
}

export type Outcome =
  | Translation
  | { lang: Target; state: 'failed'; error: AiError }
  /** The model broke the same text twice. `rejected` is for reading, not for the post. */
  | { lang: Target; state: 'rejected'; problems: Problem[]; rejected: PostText };

export interface Progress {
  lang: Target;
  state: 'running' | Outcome['state'];
  /** Parts that are finished, and all that the model has to write */
  done: number;
  total: number;
}

export interface TranslateOptions {
  model: Model;
  path: string;
  source: PostText;
  /** Every post of the wiki, to find the version of a linked post */
  posts: readonly { lang: Lang; path: string }[];
  signal?: AbortSignal | undefined;
  onProgress?: ((progress: Progress) => void) | undefined;
}

// ---- One request ----

interface Written {
  text: string;
  problems: Problem[];
  notes: string[];
}

const instructions = (lang: Target, rule: string, post: string): string => `You translate a post of a Korean developer's wiki from Korean into ${NAMES[lang]}.

- Write natural ${NAMES[lang]}, as a developer who is a native speaker would write it. Do not translate word by word.
- Keep every fact, number, date, condition, negation and degree of certainty. Add nothing, leave nothing out, explain nothing.
- Translate everything that is Korean. No Korean letters may remain.
- ${VOICE[lang]}

Words to use in the whole post:
${termsFor(post, lang) || '- (none)'}

${rule}`;

const SECTION_RULES = `
You get one section of the post in Markdown. Keep its form exactly:
- the same headings with the same number of #, paragraphs, list items, tables with the same rows and columns, quotes, footnotes and alerts such as [!NOTE]
- the same link and image addresses, also addresses that start with /ko/ and #fragments; translate link texts and alt texts
- the same \`inline code\`, HTML tags and math, letter by letter
- a line such as ⟦0⟧ stands for a block of code: copy it unchanged on a line of its own, in the same place
Output only the translated section, without a fence around it.`;

/** Whether a text is in the language at all: the model sometimes answers in English. */
function isIn(lang: Target, text: string): boolean {
  const count = (pattern: RegExp): number => text.match(pattern)?.length ?? 0;
  const [kana, han, latin] = [count(/[\u3040-\u30ff]/g), count(/\p{Script=Han}/gu), count(/\p{Script=Latin}/gu)];
  if (lang === 'ja') return kana > 0;
  if (lang === 'zh') return han > 0 && kana < 5;
  if (kana + han > latin) return false;
  const english = count(/\b(?:the|and|of|is|to|with|that)\b/gi);
  const spanish = count(/(?<!\p{L})(?:el|la|los|las|de|que|en|con|una?)(?!\p{L})/giu);
  return english + spanish < 8 || (lang === 'en' ? english > spanish : spanish > english);
}

const prose = (text: string): string => text.replace(/`[^`]*`|\]\([^)]*\)|https?:\S+/g, ' ');

function wordProblems(before: string, after: string, lang: Target): { rule: Problem['rule']; message: string }[] {
  const found: { rule: Problem['rule']; message: string }[] = [];
  const list = (rule: Problem['rule'], name: string, values: string[]): void => {
    if (values.length) found.push({ rule, message: `${name}: ${values.slice(0, 8).join(', ')}` });
  };
  list('numbers', 'numbers missing', lostNumbers(before, after, lang));
  list('numbers', 'numbers that are not in the original', addedNumbers(before, after, SPELLED));
  list('korean', 'Korean left', koreanIn(after));
  if (losesSiteName(before, after)) found.push({ rule: 'terms', message: `the name of the site is ${SITE_NAME}` });
  const korean = prose(before).match(/[가-힣]/g)?.length ?? 0;
  if (korean > 15 && !isIn(lang, prose(after))) found.push({ rule: 'language', message: `not in ${NAMES[lang]}` });
  return found;
}

/** A fence that the model puts around its answer */
const unfence = (text: string): string => /^\s*(`{3,}|~{3,})(?:markdown|md)?[ \t]*\n([\s\S]*?)\n\1\s*$/.exec(text)?.[2] ?? text;

interface Work {
  model: Model;
  lang: Target;
  /** Title, subtitle and body together, for the words that the post uses */
  post: string;
  title: string;
  signal: AbortSignal | undefined;
}

/** Asks, checks, and asks once more with what was wrong. Gives back the better one of both. */
async function twice<T extends { problems: unknown[]; notes: string[] }>(ask: (wrong: string[] | undefined) => Promise<T>, messages: (answer: T) => string[]): Promise<T> {
  const first = await ask(undefined);
  const wrong = messages(first);
  if (!wrong.length) return first;
  const second = await ask(wrong);
  const rank = (answer: T): number => answer.problems.length * 100 + answer.notes.length;
  return rank(second) <= rank(first) ? second : first;
}

const again = (wrong: string[] | undefined): string =>
  wrong ? `\n\nAn earlier translation of this text was wrong in these points. Translate again and avoid them:\n${wrong.map((message) => `- ${message}`).join('\n')}` : '';

async function translateSection(section: string, at: number, work: Work): Promise<Written> {
  const { lang, model, signal } = work;
  // Nothing to translate: links to English pages, or only code
  if (!hasKorean(section)) return { text: section, problems: [], notes: [] };
  const masked = hideCode(section);
  const before = masked.text.trim();
  const heading = headingOf(before);
  const inCode = masked.blocks.filter(hasKorean).length;
  const answer: Written = { text: section, problems: [], notes: [] };

  if (hasKorean(before)) {
    Object.assign(
      answer,
      await twice<Written>(
        async (wrong) => {
          const { text, rule, unwrap } = material({ title: work.title, section: before });
          const rules = SECTION_RULES.replace('⟦0⟧', masked.mark(0));
          const { text: raw } = await model.ask({
            system: `${instructions(lang, rule, work.post)}\nThe title is only there to understand the section. Do not output it.\n${rules}${again(wrong)}`,
            user: text,
            maxTokens: Math.min(32_000, 800 + before.length * 2),
            temperature: wrong ? 0.4 : 0.2,
            signal,
          });
          const after = unfence(unwrap(cleanText(raw)).trim()).trim();
          const shown = showCode(after, masked);
          const problems: Problem[] = [...compareStructure(before, after), ...wordProblems(before, after, lang)].map((problem) => ({ at, heading, ...problem }));
          if (shown === undefined) problems.unshift({ at, heading, rule: 'code', message: 'a mark of a code block is missing, moved or not alone on its line' });
          const end = /\s*$/.exec(section)?.[0] ?? '';
          return { text: (shown ?? after) + end, problems, notes: voiceProblems(prose(after), lang) };
        },
        ({ problems, notes }) => [...problems.map(({ message }) => message), ...notes],
      ),
    );
  }
  if (inCode) answer.notes.push(`코드 블록 ${inCode}개에 한국어가 남았습니다`);
  return answer;
}

interface Head {
  title: string;
  description: string;
  problems: Problem[];
  notes: string[];
}

async function translateHead(source: PostText, work: Work): Promise<Head> {
  const { lang, model, signal } = work;
  const { title, description } = source;
  if (!hasKorean(title + description)) return { title, description, problems: [], notes: [] };
  const limits = lengthLimits(lang);
  const [low, high] = limits.description;
  return twice<Head>(
    async (wrong) => {
      const { text, rule } = material({ title, subtitle: description });
      const { text: raw } = await model.ask({
        system: `${instructions(lang, rule, work.post)}

Translate the title and the subtitle. The title has at most ${limits.title} characters, with the main search word first. The subtitle has ${low} to ${high} characters. Keep \`inline code\` unchanged.
Output only JSON: {"title": "…", "subtitle": "…"}${again(wrong)}`,
        user: text,
        maxTokens: 1000,
        temperature: wrong ? 0.4 : 0.2,
        signal,
      });
      const json = readHead(raw);
      const head: Head = { title: cleanLine(json['title']) ?? '', description: cleanLine(json['subtitle'], 600) ?? '', problems: [], notes: [] };
      const report = (rule: Problem['rule'], message: string): void => void head.problems.push({ at: 'title', heading: '', rule, message });
      for (const [name, before, after] of [['title', title, head.title], ['subtitle', description, head.description]] as const) {
        if (before.trim() && !after) report('language', `no ${name}, or not in the JSON form`);
        else for (const problem of wordProblems(before, after, lang)) report(problem.rule, `${name}, ${problem.message}`);
      }
      const sizes = [lengthOf(head.title), lengthOf(head.description)] as const;
      if (sizes[0] > limits.title) head.notes.push(`제목이 ${sizes[0]}자입니다. ${limits.title}자까지가 알맞습니다`);
      if (sizes[1] < low || sizes[1] > high) head.notes.push(`부제목이 ${sizes[1]}자입니다. ${low}~${high}자가 알맞습니다`);
      head.notes.push(...voiceProblems(`${head.title}\n${head.description}`, lang));
      return head;
    },
    ({ problems, notes }) => [...problems.map(({ message }) => message), ...notes],
  );
}

/** A wrong form asks for the second try, like any other mistake. */
function readHead(raw: string): Record<string, unknown> {
  try {
    return parseObject(raw);
  } catch {
    return {};
  }
}

// ---- Links ----

const decode = (text: string): string => {
  try {
    return decodeURIComponent(text).normalize('NFC');
  } catch {
    return text;
  }
};

/** Anchors of the headings, in order */
function slugs(body: string): string[] {
  const lines = body.split('\n');
  const headings = analyze(body).headings.flatMap(({ line }) => {
    const text = lines[line - 1] ?? '';
    return /^ {0,3}#{1,6}[ \t]/.test(text) ? [text] : [];
  });
  return [...analyze(headings.join('\n\n')).anchors];
}

/**
 * Korean addresses become those of the translation where there is one. Other posts stay Korean.
 * `anchors` leads from a Korean heading of this post to the translated one.
 */
export function localizeLinks(text: string, lang: Target, path: string, posts: TranslateOptions['posts'], anchors = new Map<string, string>()): string {
  const masked = hideCode(text);
  const has = (wanted: string): boolean => wanted === path || posts.some((post) => post.lang === lang && post.path === wanted);
  const address = (url: string): string => {
    const [, host = '', rest = '', hash = ''] = /^(https:\/\/wiki\.yowu\.dev)?(?:\/ko\/([^#?]*))?(#.*)?$/.exec(url) ?? [];
    const target = decode(rest).replace(/\/$/, '');
    if (rest && !has(target)) return url;
    if (!rest && (host || !hash)) return url;
    const isHere = !rest || target === path;
    const anchor = isHere && hash ? anchors.get(decode(hash.slice(1))) : undefined;
    return `${rest ? `${host}/${lang}/${rest}` : ''}${anchor === undefined ? hash : `#${anchor}`}`;
  };
  // Inline code goes first, so that an address in it is passed over.
  masked.text = masked.text.replace(
    /(`+)(?!`)[\s\S]*?[^`]\1(?!`)|(\]\(\s*<?|\bhref=["']|^ {0,3}\[[^\]]+\]:[ \t]*<?)([^)"'>\s]+)/gm,
    (found, _ticks, before?: string, url?: string) => (before === undefined || url === undefined ? found : before + address(url)),
  );
  return showCode(masked.text, masked) ?? text;
}

// ---- What is left to do ----

type Step =
  | { kind: 'keep'; text: string; pair: Pair }
  | { kind: 'translate' }
  /** `text` is of a person, and says what the Korean text with the digest `was` said. */
  | { kind: 'conflict'; text: string; was: string };

/** Pairs of equal entries in the same order, as many as possible */
function commonOrder(a: string[], b: string[]): Map<number, number> {
  const best = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) best[i]![j] = a[i] === b[j] ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
  }
  const pairs = new Map<number, number>();
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) pairs.set(i++, j++);
    else if (best[i + 1]![j]! >= best[i]![j + 1]!) i++;
    else j++;
  }
  return pairs;
}

/** One step for each Korean section. Undefined when it is not certain which section belongs to which. */
function planSections(sources: string[], texts: string[], pairs: Pair[]): Step[] | undefined {
  if (texts.length !== pairs.length) return undefined;
  const now = sources.map(digest);
  const was = pairs.map(({ source }) => source);
  const common = commonOrder(now, was);
  const used = new Set(common.values());
  // A section that was moved
  for (const [i, value] of now.entries()) {
    const j = common.has(i) ? -1 : was.findIndex((other, at) => other === value && !used.has(at));
    if (j >= 0) {
      common.set(i, j);
      used.add(j);
    }
  }
  const isMachine = (j: number): boolean => pairs[j]!.machine !== undefined && pairs[j]!.machine === digest(texts[j]!);
  const steps = new Array<Step>(now.length).fill({ kind: 'translate' });
  for (const [i, j] of common) steps[i] = { kind: 'keep', text: texts[j]!, pair: { source: was[j]!, machine: isMachine(j) ? pairs[j]!.machine : undefined } };

  // Between two sections that stayed, as many new ones as old ones are the same sections with changes.
  const gaps = new Map<string, { fresh: number[]; old: number[] }>();
  const gap = (key: string): { fresh: number[]; old: number[] } => gaps.get(key) ?? gaps.set(key, { fresh: [], old: [] }).get(key)!;
  const order = [...common].sort((a, b) => a[0] - b[0]);
  now.forEach((_, i) => {
    if (!common.has(i)) gap(String(order.findLast(([other]) => other < i)?.[1] ?? -1)).fresh.push(i);
  });
  was.forEach((_, j) => {
    if (!used.has(j)) gap(String([...used].filter((other) => other < j).sort((a, b) => b - a)[0] ?? -1)).old.push(j);
  });
  for (const { fresh, old } of gaps.values()) {
    for (const [n, j] of old.entries()) {
      if (isMachine(j)) continue; // written again, or gone with its original
      const i = fresh.length === old.length ? fresh[n] : undefined;
      if (i === undefined) return undefined;
      steps[i] = { kind: 'conflict', text: texts[j]!, was: was[j]! };
    }
  }
  return steps;
}

function planLine(source: string, text: string, pair: Pair): Step {
  const isMachine = pair.machine !== undefined && pair.machine === digest(text);
  if (pair.source === digest(source)) return { kind: 'keep', text, pair: { source: pair.source, machine: isMachine ? pair.machine : undefined } };
  return isMachine ? { kind: 'translate' } : { kind: 'conflict', text, was: pair.source };
}

/** Without a record the Korean post of that time still says what has changed since, but not who wrote the translation. */
const pairsOf = ({ record, earlier }: Existing): Pair[] | undefined =>
  record ?? (earlier && [earlier.title, earlier.description, ...splitSections(cleanText(earlier.body).trim())].map((text) => ({ source: digest(text), machine: undefined })));

// ---- The whole post ----

const joinSections = (sections: string[]): string =>
  sections.map((text, i) => (i < sections.length - 1 ? `${text.trimEnd()}\n\n` : `${text.trimEnd()}\n`)).join('');

function finish(lang: Target, path: string, parts: Part[], notes: string[]): Translation {
  const [title, description, ...sections] = parts;
  return {
    lang,
    state: parts.some(({ state }) => state === 'conflict') ? 'review' : 'done',
    title: title!.text,
    description: description!.text,
    body: joinSections(sections.map(({ text }) => text)),
    parts,
    record: writeRecord(lang, path, parts.map(({ pair }) => pair)),
    notes: [...new Set(notes)],
  };
}

/** Takes the proposals of these parts, when a person has read and chosen them. The record is made again. */
export function acceptProposals(translation: Translation, path: string, chosen: number[]): Translation {
  const parts = translation.parts.map((part, i): Part => {
    if (!chosen.includes(i) || part.proposal === undefined) return part;
    return { state: 'translated', source: part.source, text: part.proposal, pair: { source: digest(part.source), machine: digest(part.proposal) } };
  });
  return finish(translation.lang, path, parts, translation.notes);
}

async function run(options: TranslateOptions, lang: Target, existing: Existing | undefined, report: (done: number, total: number) => void): Promise<Outcome> {
  const { source, path, posts, model, signal } = options;
  needText(source.title, '제목을', 300);
  needText(source.body, '본문을', MAX_BODY);
  const body = cleanText(source.body).trim();
  const sections = splitSections(body);
  const sources = [source.title, source.description, ...sections];
  const work: Work = { model, lang, post: sources.join('\n'), title: source.title, signal };

  let steps: Step[] = sources.map(() => ({ kind: 'translate' }));
  let isWhole = false;
  const pairs = existing && pairsOf(existing);
  if (existing) {
    const planned = pairs && planSections(sections, splitSections(cleanText(existing.body).trim()), pairs.slice(2));
    if (pairs && planned) {
      steps = [planLine(source.title, existing.title, pairs[0]!), planLine(source.description, existing.description, pairs[1]!), ...planned];
    } else isWhole = true;
  }

  const isOpen = (step: Step | undefined): boolean => step !== undefined && step.kind !== 'keep';
  const isHeadOpen = isOpen(steps[0]) || isOpen(steps[1]);
  const total = Number(isHeadOpen) + steps.slice(2).filter(isOpen).length;
  let done = 0;
  report(done, total);

  const problems: Problem[] = [];
  const notes: string[] = [];
  /** What the model wrote, by part */
  const written = new Map<number, Written>();
  if (isHeadOpen) {
    const head = await translateHead(source, work);
    written.set(0, { text: head.title, problems: head.problems, notes: [] });
    written.set(1, { text: head.description, problems: head.problems, notes: [] });
    notes.push(...head.notes);
    report(++done, total);
  }
  for (let i = 2; i < steps.length; i++) {
    if (!isOpen(steps[i])) continue;
    written.set(i, await translateSection(sources[i]!, i - 2, work));
    report(++done, total);
  }

  // The anchors are known when all headings are there.
  const now = joinSections(steps.slice(2).map((step, i) => (step.kind === 'translate' ? written.get(i + 2)!.text : step.text)));
  const [from, to] = [slugs(body), slugs(now)];
  const anchors = new Map(from.length === to.length ? from.map((slug, i) => [slug, to[i]!]) : []);
  for (const [i, answer] of written) if (i > 1) answer.text = localizeLinks(answer.text, lang, path, posts, anchors);

  const parts = steps.map((step, i): Part => {
    const original = sources[i]!;
    const answer = written.get(i);
    if (step.kind === 'keep') return { state: 'kept', source: original, text: step.text, pair: step.pair };
    if (step.kind === 'conflict') {
      const proposal = answer && !answer.problems.length ? answer.text : undefined;
      return { state: 'conflict', source: original, text: step.text, proposal, pair: { source: step.was, machine: undefined } };
    }
    problems.push(...answer!.problems.filter((problem) => !problems.includes(problem)));
    notes.push(...answer!.notes);
    return { state: 'translated', source: original, text: answer!.text, pair: { source: digest(original), machine: digest(answer!.text) } };
  });

  const result = finish(lang, path, parts, notes);
  if (problems.length) return { lang, state: 'rejected', problems, rejected: { title: result.title, description: result.description, body: result.body } };
  if (!isWhole || !existing) return result;
  const { title, description } = existing;
  return { lang, state: 'review', title, description, body: existing.body, parts: [], record: undefined, proposal: result, notes: ['번역본의 절이 원문과 짝이 맞지 않아 그대로 두었습니다'] };
}

/** One language. Errors of the model are part of the result, so that the others go on. */
export async function translatePost(options: TranslateOptions, lang: Target, existing?: Existing): Promise<Outcome> {
  let progress: Progress = { lang, state: 'running', done: 0, total: 0 };
  const report = (change: Partial<Progress>): void => {
    progress = { ...progress, ...change };
    options.onProgress?.(progress);
  };
  let outcome: Outcome;
  try {
    outcome = await run(options, lang, existing, (done, total) => report({ done, total }));
  } catch (error) {
    if (!(error instanceof AiError)) throw error;
    outcome = { lang, state: 'failed', error };
  }
  report({ state: outcome.state });
  return outcome;
}

/** Several languages at the same time. `onDone` gets each one as soon as it is finished, to commit it. */
export function translateAll(
  options: TranslateOptions,
  langs: { lang: Target; existing?: Existing | undefined }[],
  onDone?: (outcome: Outcome) => void,
): Promise<Outcome[]> {
  return Promise.all(
    langs.map(async ({ lang, existing }) => {
      const outcome = await translatePost(options, lang, existing);
      onDone?.(outcome);
      return outcome;
    }),
  );
}
