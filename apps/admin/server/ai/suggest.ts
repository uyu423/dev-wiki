// Suggestions for the form: title and subtitle from the body, path and tags from the title.
import { lengthLimits, similarTag, tagCounts } from '../../../../scripts/authoring/text-rules.ts';
import { REDIRECTS } from '../../../../src/data/redirects.ts';
import { LANG_NAMES, LANGS, type Lang } from '../../../../src/i18n/langs.ts';
import { folderOf } from '../../../../src/lib/site-index.ts';
import { postPath } from '../../../../src/lib/urls.ts';
import type { Model } from './client.ts';
import { AiError } from './errors.ts';
import { cleanLines, lengthOf, material, needText, parseObject } from './material.ts';
import { addedNumbers } from './structure.ts';

const WANTED = 3;
const MAX_BODY = 60_000;
const MAX_TAGS = 6;

interface Request {
  model: Model;
  signal?: AbortSignal | undefined;
}

export interface Line {
  text: string;
  length: number;
  /** Within the limits of docs/WRITING.md */
  fits: boolean;
  /** Numbers that the body does not have: probably invented */
  unknownNumbers: string[];
}

export interface TitleSuggestions {
  titles: Line[];
  descriptions: Line[];
}

/** An answer without any JSON counts as an empty one: it is asked for once more. */
function readAnswer(text: string): Record<string, unknown> {
  try {
    return parseObject(text);
  } catch {
    return {};
  }
}

/** The good ones first, each once */
const best = (lines: Line[]): Line[] => {
  const rank = ({ fits, unknownNumbers }: Line): number => Number(!fits) + 2 * Number(unknownNumbers.length > 0);
  return lines.filter(({ text }, i) => lines.findIndex((other) => other.text === text) === i).sort((a, b) => rank(a) - rank(b)).slice(0, WANTED);
};

export async function suggestTitles({ model, body, lang, signal }: Request & { body: string; lang: Lang }): Promise<TitleSuggestions> {
  needText(body, '본문을', MAX_BODY);
  const limits = lengthLimits(lang);
  const [low, high] = limits.description;
  const { text, rule } = material({ body });
  const line = (min: number, max: number) => (value: string): Line => {
    const length = lengthOf(value);
    return { text: value, length, fits: length >= min && length <= max, unknownNumbers: addedNumbers(body, value) };
  };
  const ask = async (again: string): Promise<TitleSuggestions> => {
    const { text: raw } = await model.ask({
      system: `개발 위키 글의 본문을 읽고 제목과 부제목을 제안한다. 언어는 ${LANG_NAMES[lang]}다. 본문에 있는 사실과 숫자만 쓴다.
제목 ${WANTED}개: ${limits.title}자 이내. 검색할 말을 앞에 둔다. 결론이 있는 글은 결론을 담는다. 과장과 이모지를 쓰지 않는다.
부제목 ${WANTED}개: ${low}~${high}자. 제목을 되풀이하지 않고 원인, 결과, 범위를 평서문으로 쓴다. 한국어는 -다로 끝낸다.
JSON만 출력한다: {"titles":["","",""],"descriptions":["","",""]}
${rule}${again}`,
      user: text,
      maxTokens: 1500,
      signal,
    });
    const json = readAnswer(raw);
    const plain = cleanLines(json['titles']).filter((title) => !/\p{Extended_Pictographic}/u.test(title.replace(/[©®™]/g, '')));
    return { titles: plain.map(line(1, limits.title)), descriptions: cleanLines(json['descriptions'], 600).map(line(low, high)) };
  };

  const first = await ask('');
  const isGood = (lines: Line[]): boolean => lines.filter(({ fits, unknownNumbers }) => fits && !unknownNumbers.length).length >= WANTED;
  if (isGood(first.titles) && isGood(first.descriptions)) return { titles: best(first.titles), descriptions: best(first.descriptions) };
  const sizes = (lines: Line[]): string => lines.map(({ length }) => length).join(', ') || '없음';
  const second = await ask(
    `\n앞의 답은 길이가 맞지 않았다. 제목은 ${sizes(first.titles)}자였고 ${limits.title}자를 넘으면 안 된다. 부제목은 ${sizes(first.descriptions)}자였고 ${low}~${high}자여야 한다. 새로 쓴다.`,
  );
  const result = { titles: best([...first.titles, ...second.titles]), descriptions: best([...first.descriptions, ...second.descriptions]) };
  if (!result.titles.length || !result.descriptions.length) throw new AiError('bad-answer');
  return result;
}

export interface KnownPost {
  lang: Lang;
  path: string;
  tags: string[];
}

export interface PlaceSuggestions {
  paths: { path: string; folder: string; postsInFolder: number }[];
  /** Tags of other posts first */
  tags: { tag: string; posts: number; isNew: boolean }[];
}

export interface PlaceRequest extends Request {
  title: string;
  description?: string;
  /** All posts of the wiki, in every language */
  posts: readonly KnownPost[];
}

export async function suggestPlace({ model, title, description = '', posts, signal }: PlaceRequest): Promise<PlaceSuggestions> {
  needText(title, '제목을', 300);
  needText(description || '-', '부제목을', 1000);
  const folders = new Map<string, Set<string>>();
  for (const { path } of posts) {
    const folder = folderOf(path);
    if (folder) folders.set(folder, (folders.get(folder) ?? new Set()).add(path));
  }
  const taken = new Set(posts.map(({ path }) => path.toLowerCase()));
  const known = tagCounts([...posts]);
  const { text, rule } = material({ title, subtitle: description });

  const pathOf = (value: string): string | undefined => {
    const path = value.normalize('NFC').replace(/^\/+|\.md$/g, '').replace(/^ko\//, '');
    const folder = folderOf(path);
    const name = path.slice(folder.length + 1);
    if (!folders.has(folder) || name.length > 80 || !/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(name)) return undefined;
    return taken.has(path.toLowerCase()) || LANGS.some((lang) => postPath(lang, path) in REDIRECTS) ? undefined : path;
  };
  const tagOf = (value: string): string | undefined => {
    const tag = value.toLowerCase().replace(/^#/, '').replace(/[\s_]+/g, '-');
    if (known.has(tag)) return tag;
    // `claudecode` means the tag `claude-code` that exists.
    return similarTag(tag, 0, known) ?? (tag.length <= 40 && /^[\p{L}\p{N}][\p{L}\p{N}.+#-]*$/u.test(tag) ? tag : undefined);
  };

  const ask = async (again: string): Promise<{ paths: string[]; tags: string[] }> => {
    const { text: raw } = await model.ask({
      system: `개발 위키 글의 제목을 보고 경로와 태그를 제안한다.
경로 ${WANTED}개: 아래 폴더 중 하나를 대소문자까지 그대로 쓰고 뒤에 영어 소문자와 -로 3~6단어 파일 이름을 붙인다. 예: dev/Git/git-rebase-onto
태그: 소문자와 -로 3~${MAX_TAGS}개. 아래에 있는 태그를 먼저 쓴다.
JSON만 출력한다: {"paths":["","",""],"tags":["",""]}
${rule}

폴더:
${[...folders.keys()].sort().join('\n')}

태그:
${[...known].sort((a, b) => b[1] - a[1]).map(([tag]) => tag).join(', ')}${again}`,
      user: text,
      maxTokens: 600,
      signal,
    });
    const json = readAnswer(raw);
    return { paths: cleanLines(json['paths']).flatMap((value) => pathOf(value) ?? []), tags: cleanLines(json['tags']).flatMap((value) => tagOf(value) ?? []) };
  };

  let { paths, tags } = await ask('');
  if (new Set(paths).size < WANTED || !tags.length) {
    const second = await ask('\n\n앞의 답에는 없는 폴더, 이미 있는 글의 경로, 형식에 맞지 않는 이름이 있었다. 폴더 목록에서 고르고 새로 쓴다.');
    paths = [...paths, ...second.paths];
    tags = tags.length ? tags : second.tags;
  }
  if (!paths.length && !tags.length) throw new AiError('bad-answer');
  return {
    paths: [...new Set(paths)].slice(0, WANTED).map((path) => ({ path, folder: folderOf(path), postsInFolder: folders.get(folderOf(path))?.size ?? 0 })),
    tags: [...new Set(tags)]
      .slice(0, MAX_TAGS)
      .map((tag) => ({ tag, posts: known.get(tag) ?? 0, isNew: !known.has(tag) }))
      .sort((a, b) => Number(a.isNew) - Number(b.isNew)),
  };
}
