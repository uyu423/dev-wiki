// Writes a draft from notes, and refines a part of a post. Both follow the same guides as the writing skills.
import type { PostFile } from '../../../../scripts/authoring/repo.ts';
import { analyze } from '../../../../scripts/authoring/markdown.ts';
import { foldText, queryWords, stripParticle } from '../../../../src/lib/search-query.ts';
import { postPath } from '../../../../src/lib/urls.ts';
import type { Model } from './client.ts';
import { AiError } from './errors.ts';
import { guidesFor, type Kind } from './guides.ts';
import { cleanText, lengthOf, material, needText } from './material.ts';
import { compareStructure, hideCode, lostNumbers, showCode, type Difference } from './structure.ts';

export type { Kind } from './guides.ts';

/** Characters that the notes and a chosen part may have */
export const MAX_TEXT = 8000;
const MAX_WISH = 300;

interface Request {
  model: Model;
  kind: Kind;
  signal?: AbortSignal | undefined;
  /** What the model writes, as it comes and unchecked. Only the result may go into the post. */
  onText?: ((piece: string) => void) | undefined;
}

const HOW = `안내서에는 사람과 대화하며 파일을 읽고 쓰는 도구를 위한 절차도 있다. 도구는 없다. 글과 문장에 관한 규칙만 적용한다. 진단, 점검 결과, 설명, 인사를 쓰지 않는다.`;

/** The fence or the sentence that the model puts around a whole text */
const bare = (answer: string): string => {
  const text = answer.trim();
  return (/^(`{3,}|~{3,})(?:markdown|md)[ \t]*\n([\s\S]*?)\n\1$/.exec(text)?.[2] ?? text).trim();
};

// ---- Similar posts ----

export interface SimilarPost {
  path: string;
  title: string;
  address: string;
  /** 0 to 1: how much of what the text is about the post contains */
  score: number;
}

/** Korean posts about the same thing. A word counts by how few posts have it. */
export function similarPosts(text: string, posts: readonly PostFile[], max = 5): SimilarPost[] {
  const words = [...new Set(queryWords(text.replace(/https?:\S+/g, ' ')).map((word) => foldText(stripParticle(word))))].filter((word) => word.length > 1 && !/^\d+$/.test(word));
  const korean = posts
    .filter(({ lang, post }) => lang === 'ko' && !post.draft)
    .map(({ path, post, body }) => ({ path, title: post.title, head: foldText([post.title, post.description, path, ...post.tags].join(' ')), body: foldText(body) }));
  const weights = words.map((word) => {
    const count = korean.filter(({ head, body }) => head.includes(word) || body.includes(word)).length;
    // A word that no post has counts as well: it says that this is about something else.
    return { word, weight: Math.log(korean.length / Math.max(count, 1)) };
  });
  const total = weights.reduce((sum, { weight }) => sum + weight, 0);
  if (!total) return [];
  return korean
    .map(({ path, title, head, body }) => {
      const score = weights.reduce((sum, { word, weight }) => sum + (head.includes(word) ? weight : body.includes(word) ? weight / 2 : 0), 0) / total;
      return { path, title, address: postPath('ko', path), score: Math.round(score * 100) / 100 };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, max);
}

/**
 * From here on a post is probably about the same thing, and the person should know before writing another one.
 * With nine notes, a post on the same topic had 0.42 to 0.65, one on a related topic 0.35 and others up to 0.24
 * (241 posts, 2027-01-02).
 */
export const SAME_TOPIC = 0.35;

// ---- Draft ----

export interface DraftRequest extends Request {
  memo: string;
  posts: readonly PostFile[];
}

export interface Draft {
  /** Markdown without frontmatter and title */
  body: string;
  /** What the model did not find in the notes */
  questions: string[];
  /** Numbers in the body that are not in the notes */
  unknownNumbers: string[];
  /** Addresses that were taken out: neither in the notes nor in the wiki */
  removedLinks: string[];
}

const TAGS = /^(?:details|summary|kbd|br|sub|sup|mark|b|i|em|strong|code|p|ul|ol|li|table|thead|tbody|tr|td|th|hr)$/i;
const QUESTION = /<!--\s*확인할 것\s*:?\s*([\s\S]*?)-->/g;

const listOf = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim())
    .filter(Boolean);

/** Brings the answer into the form of a post. What cannot be known from the notes is taken out or reported. */
export function tidyDraft(answer: string, memo: string, posts: readonly Pick<PostFile, 'lang' | 'path'>[]): Draft {
  let text = bare(cleanText(answer));
  // Dates and tags in it are invented.
  text = text.replace(/^---\n[\s\S]*?\n---[ \t]*(?:\n|$)/, '').trim();
  const open = analyze(text).code.find(({ closed }) => !closed);
  if (open) text += `\n${/^\s*(`{3,}|~{3,})/.exec(text.split('\n')[open.line - 1] ?? '')?.[1] ?? '```'}`;

  const masked = hideCode(text);
  const questions: string[] = [];
  const removedLinks: string[] = [];
  const addresses = new Set(posts.filter(({ lang }) => lang === 'ko').map(({ path }) => postPath('ko', path)));
  const isKnown = (url: string): boolean => {
    if (url.startsWith('#')) return true;
    if (!url.startsWith('/')) return /^https?:\/\//.test(url) && memo.includes(url);
    const path = url.split('#')[0]!;
    return addresses.has(path) || addresses.has(encodeURI(path)) || memo.includes(url);
  };
  masked.text = masked.text
    .replace(QUESTION, (_, found: string) => {
      questions.push(...listOf(found));
      return '';
    })
    .replace(/^#{1,6}[ \t]*확인할 것[ \t]*\n([\s\S]*?)(?=^#|(?![\s\S]))/m, (_, found: string) => {
      questions.push(...listOf(found));
      return '';
    })
    // The title is a field of its own.
    .replace(/^# .*\n?/gm, '')
    // Code is left alone: the first part matches it.
    .replace(/(`+)(?!`)[\s\S]*?[^`]\1(?!`)|(!?)\[([^\]]*)\]\(\s*<?([^)\s>]*)>?[^)]*\)/g, (found, ticks: string | undefined, image: string, label: string, url: string) => {
      if (ticks || isKnown(url)) return found;
      removedLinks.push(url);
      return image ? '' : label;
    })
    .replace(/(`+)(?!`)[\s\S]*?[^`]\1(?!`)|<(https?:\/\/[^>\s]+)>|<(\/?)([a-z][\w-]*)([^>]*)>|<!--[\s\S]*?-->/gi, (found, ticks: string | undefined, url: string | undefined, end: string, tag: string | undefined) => {
      if (ticks) return found;
      if (url) return isKnown(url) ? found : (removedLinks.push(url), '');
      // Without attributes. Anything else was meant as text: `<name>`
      return tag === undefined ? '' : TAGS.test(tag) ? `<${end}${tag.toLowerCase()}>` : found.replace('<', '&lt;');
    })
    // A bare address is a link as well.
    .replace(/(`+)(?!`)[\s\S]*?[^`]\1(?!`)|https?:\/\/[^\s)<>\]"'`가-힣]+/g, (found, ticks: string | undefined) => (ticks || isKnown(found.replace(/[.,;:!?]+$/, '')) ? found : (removedLinks.push(found), '')))
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  masked.blocks = masked.blocks.map((block) => block.replace(/^(\s*(?:`{3,}|~{3,}))[ \t]*(?=\n)/, '$1text'));
  const body = showCode(masked.text, masked);
  if (body === undefined) throw new AiError('bad-answer');
  if (!body.trim()) throw new AiError('empty');
  for (const [, gap = ''] of body.matchAll(/\[확인 필요:?\s*([^\]]*)\]/g)) if (gap.trim()) questions.push(gap.trim());
  return {
    body: `${body}\n`,
    questions: [...new Set(questions)].slice(0, 30),
    unknownNumbers: lostNumbers(body.replace(/`/g, ' '), memo.replace(/`/g, ' '), 'ko'),
    removedLinks: [...new Set(removedLinks)],
  };
}

export async function writeDraft({ model, memo, kind, posts, signal, onText }: DraftRequest): Promise<Draft> {
  needText(memo, '메모를', MAX_TEXT);
  const { text, rule, unwrap } = material({ memo });
  const related = similarPosts(memo, posts, 8);
  const { text: answer } = await model.ask({
    system: `메모를 바탕으로 개발 위키에 올릴 글의 초안을 한국어 Markdown으로 쓴다. 글의 성격은 ${kind === 'wiki' ? '위키 문서' : '기술 블로그'}다.

- 본문만 출력한다. frontmatter, 날짜, 태그, 글 제목(#)을 쓰지 않는다. 제목은 ##부터 쓴다.
- 메모에 없는 사실, 수치, 경험, 감정, 환경, 명령의 출력을 지어내지 않는다.
- 글에 필요한데 메모에 없는 것은 본문에 쓰지 않고 맨 끝에 한 줄에 하나씩 적는다: <!-- 확인할 것: … -->
- 메모에 있는 주소와 아래 글에만 링크한다. 관련이 없으면 링크하지 않는다.
- ${HOW}
- ${rule}

위키에 있는 글:
${related.map(({ title, address }) => `- [${title}](${address})`).join('\n') || '- 없음'}

${guidesFor(kind)}`,
    user: text,
    maxTokens: 8000,
    signal,
    onText,
  });
  return tidyDraft(unwrap(answer), memo, posts);
}

// ---- Refine ----

export interface RefineRequest extends Request {
  /** The chosen part of the body */
  text: string;
  /** What the person wants: `더 짧게` */
  wish?: string;
}

export type Refined = {
  /** To see whether the part is still the same when the answer comes */
  before: string;
  /** Changes that code cannot judge, for the person to read */
  notes: string[];
} & (
  | { state: 'changed' | 'same'; text: string }
  /** The model changed what must stay, twice. There is no text to put into the post. */
  | { state: 'rejected'; problems: { rule: Difference['rule'] | 'length'; message: string }[] }
);

const count = (text: string, pattern: RegExp): number => text.match(pattern)?.length ?? 0;
const outsideCode = (text: string): string => text.replace(/`[^`]*`|\]\([^)]*\)|https?:\S+/g, ' ');

/** Signs that the meaning may have moved. Each has innocent reasons too, so they only point at it. */
function meaningNotes(before: string, after: string): string[] {
  const [a, b] = [outsideCode(before), outsideCode(after)];
  const notes: string[] = [];
  if (count(a, /않|없|못|아니|아닌|(?<!\p{L})안 /gu) !== count(b, /않|없|못|아니|아닌|(?<!\p{L})안 /gu)) notes.push('부정하는 말의 수가 달라졌습니다');
  if (count(a, /예정|계획|해야|하려|것 같|수 있|추정|아마/g) !== count(b, /예정|계획|해야|하려|것 같|수 있|추정|아마/g)) notes.push('계획, 의무, 추측을 나타내는 말의 수가 달라졌습니다');
  const names = (text: string): Set<string> => new Set(text.match(/[A-Za-z][\w.+-]*\w/g) ?? []);
  const [was, is] = [names(a), names(b)];
  const moved = [...[...was].filter((name) => !is.has(name)), ...[...is].filter((name) => !was.has(name))];
  if (moved.length) notes.push(`영문 이름이 달라졌습니다: ${moved.slice(0, 5).join(', ')}`);
  return notes;
}

/** A sentence may become a list, and a paragraph two. Everything else stays. */
const MAY_CHANGE = new Set<Difference['rule']>(['lists', 'paragraphs']);

export async function refine({ model, text: chosen, wish = '', kind, signal, onText }: RefineRequest): Promise<Refined> {
  needText(chosen, '다듬을 글을', MAX_TEXT);
  if (wish) needText(wish, '바라는 점을', MAX_WISH);
  if (analyze(chosen).code.some(({ closed }) => !closed)) throw new AiError('input', '코드 블록의 처음부터 끝까지 함께 고르세요');
  const masked = hideCode(chosen);
  const before = masked.text.trim();
  const [start = '', end = ''] = [/^\s*/.exec(chosen)?.[0], /\s*$/.exec(chosen)?.[0]];
  const numbers = (a: string, b: string): string => lostNumbers(a, b, 'ko').join(', ');

  const ask = async (wrong?: string[]): Promise<{ text: string; problems: Extract<Refined, { state: 'rejected' }>['problems'] }> => {
    const { text, rule, unwrap } = material({ text: before });
    const { text: answer } = await model.ask({
      system: `개발 위키 글의 일부를 다듬는다. 글의 성격은 ${kind === 'wiki' ? '위키 문서' : '기술 블로그'}다.

- 뜻, 사실, 조건, 부정, 확신의 정도를 바꾸지 않는다. 계획을 완료로, 추측을 사실로 바꾸지 않는다. 내용을 더하거나 빼지 않는다.
- 숫자, 이름, \`인라인 코드\`, 링크 주소, 이미지, 제목 단계, 표의 행과 열, HTML 태그를 그대로 둔다.
- ${masked.mark(0)} 같은 행은 코드 블록의 자리다. 그 자리에 한 행으로 그대로 둔다.
- 고칠 곳이 없으면 받은 글을 그대로 출력한다. 다듬은 글만 출력한다.
- ${HOW}
- ${rule}
${wish ? `\n글쓴이가 바라는 점: ${cleanText(wish).replace(/\s+/g, ' ')}\n` : ''}${wrong ? `\n앞의 답은 아래가 잘못되어 쓸 수 없다. 다시 다듬는다.\n${wrong.map((message) => `- ${message}`).join('\n')}\n` : ''}
${guidesFor(kind)}`,
      user: text,
      maxTokens: 1000 + lengthOf(before) * 2,
      signal,
      // The second try would run into the text of the first one.
      onText: wrong ? undefined : onText,
    });
    const after = bare(unwrap(cleanText(answer)));
    const problems: Extract<Refined, { state: 'rejected' }>['problems'] = compareStructure(before, after).filter(({ rule: name }) => !MAY_CHANGE.has(name));
    const shown = showCode(after, masked);
    if (shown === undefined) problems.push({ rule: 'code', message: 'a mark of a code block is missing or moved' });
    const [lost, added] = [numbers(before, after), numbers(after, before)];
    if (lost) problems.push({ rule: 'numbers', message: `numbers missing: ${lost}` });
    if (added) problems.push({ rule: 'numbers', message: `numbers added: ${added}` });
    if (lengthOf(after) > lengthOf(before) * 1.6 + 100) problems.push({ rule: 'length', message: 'much longer than the original' });
    return { text: start + (shown ?? after) + end, problems };
  };

  let result = await ask();
  if (result.problems.length) result = await ask(result.problems.map(({ message }) => message));
  if (result.problems.length) return { before: chosen, notes: [], state: 'rejected', problems: result.problems };
  return { before: chosen, text: result.text, state: result.text === chosen ? 'same' : 'changed', notes: meaningNotes(chosen, result.text) };
}
