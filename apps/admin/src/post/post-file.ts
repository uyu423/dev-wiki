// The markdown file of a post: reading it into the form and the editor, and writing it again.
import { isMap, isScalar, parseDocument, type Scalar } from 'yaml';
import { DEFAULT_LANG, type Lang } from '../../../../src/i18n/langs.ts';
import { folderOf } from '../../../../src/lib/site-index.ts';
import type { KnownPost } from '../wiki-data.ts';

/** The fields of the form. Language and path are the place of the file, the others its frontmatter. */
export interface Meta {
  lang: Lang;
  path: string;
  title: string;
  description: string;
  tags: string[];
}

export interface Draft extends Meta {
  body: string;
  /** The frontmatter as it was in the opened file, with the empty lines below it. Empty for a new post. */
  source: string;
}

export const EMPTY: Draft = { lang: DEFAULT_LANG, path: '', title: '', description: '', tags: [], body: '', source: '' };

export const isEmpty = (draft: Draft): boolean =>
  !draft.source && !draft.body.trim() && !draft.title && !draft.description && !draft.path && !draft.tags.length;

const FRONTMATTER = /^---[ \t]*\n([\s\S]*?\n)---[ \t]*(?:\n+|$)/;

type Written = Pick<Meta, 'title' | 'description' | 'tags'>;

function read(source: string): Written {
  const document = parseDocument(FRONTMATTER.exec(source)?.[1] ?? '');
  const problem = document.errors[0];
  if (problem) throw new Error(`frontmatter를 읽지 못했습니다. ${problem.message.split('\n')[0]}`);
  const raw = (document.toJS() ?? {}) as Record<string, unknown>;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('frontmatter가 `이름: 값` 형식이 아닙니다');
  return {
    title: String(raw['title'] ?? ''),
    description: String(raw['description'] ?? ''),
    tags: Array.isArray(raw['tags']) ? raw['tags'].map(String) : [],
  };
}

/** A file says nothing about its place, so a known post with the same name and title tells it. */
function placeOf(fileName: string, title: string, posts: KnownPost[]): Pick<Meta, 'lang' | 'path'> {
  const name = fileName.normalize('NFC').replace(/\.(?:md|markdown)$/i, '');
  const same = posts.filter((post) => post.path.slice(post.path.lastIndexOf('/') + 1) === name);
  const found = same.find((post) => post.title === title) ?? (same.length === 1 ? same[0] : undefined);
  return found ? { lang: found.lang, path: found.path } : { lang: DEFAULT_LANG, path: name };
}

export function openFile(text: string, fileName: string, posts: KnownPost[]): Draft {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const source = FRONTMATTER.exec(clean)?.[0] ?? '';
  const written = read(source);
  return { ...written, ...placeOf(fileName, written.title, posts), body: clean.slice(source.length), source };
}

const tagList = (tags: string[]): string => `[${tags.map((tag) => JSON.stringify(tag)).join(', ')}]`;

/** The form of `pnpm post:new`, see frontmatterOf in scripts/authoring/new.ts */
function newFrontmatter({ title, description, tags }: Written, now: Date): string {
  const lines = [
    '---',
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify(description)}`,
    `createdAt: ${now.toISOString()}`,
    `updatedAt: ${now.toISOString()}`,
    `tags: ${tagList(tags)}`,
    '---',
  ];
  return `${lines.join('\n')}\n\n`;
}

/**
 * The file for the draft. In an opened file only the fields that were changed in the form are written again. The rest
 * of its frontmatter (dates, series, draft, comments) stays letter by letter.
 */
export function writeFile(draft: Draft, now = new Date()): string {
  if (!draft.source) return newFrontmatter(draft, now) + draft.body;
  const before = read(draft.source);
  const old = FRONTMATTER.exec(draft.source)?.[1] ?? '';
  const start = draft.source.indexOf('\n') + 1;
  const { contents } = parseDocument(old);
  const pairs = isMap(contents) ? contents.items : [];
  let yaml = old;
  const edits: { from: number; to: number; insert: string }[] = [];
  const set = (name: string, value: string): void => {
    const pair = pairs.find(({ key }) => isScalar(key) && key.value === name);
    const from = (pair?.key as Scalar | undefined)?.range?.[1];
    if (from === undefined) {
      yaml += `${name}: ${value}\n`;
      return;
    }
    const to = (pair?.value as Scalar | undefined)?.range?.[1] ?? from + 1;
    // The last field first, so that the places of the others still hold; `>` and lists take the line end with them.
    edits.push({ from, to, insert: `: ${value}${old[to - 1] === '\n' ? '\n' : ''}` });
  };
  if (before.title !== draft.title) set('title', JSON.stringify(draft.title));
  if (before.description !== draft.description) set('description', JSON.stringify(draft.description));
  if (before.tags.join('\n') !== draft.tags.join('\n')) set('tags', tagList(draft.tags));
  for (const { from, to, insert } of edits.sort((a, b) => b.from - a.from)) yaml = yaml.slice(0, from) + insert + yaml.slice(to);
  return draft.source.slice(0, start) + yaml + draft.source.slice(start + old.length) + draft.body;
}

export const fileName = ({ path }: Meta): string => `${path.slice(path.lastIndexOf('/') + 1) || 'untitled'}.md`;

export const categoryOf = ({ path }: Meta): string => folderOf(path).split('/')[0] ?? '';
