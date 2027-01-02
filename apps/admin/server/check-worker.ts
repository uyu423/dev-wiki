// Writes the posts to save and checks them with the rules of `pnpm post:new`, `post:touch` and `post:check`.
// A thread of its own: the rules read a folder and take a moment, and a text that keeps them busy can be stopped.
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { checkPosts, essence } from '../../../scripts/authoring/check.ts';
import { analyze } from '../../../scripts/authoring/markdown.ts';
import { createPost } from '../../../scripts/authoring/new.ts';
import { openRepo, splitFrontmatter, type Change, type Repo } from '../../../scripts/authoring/repo.ts';
import { findLeaks } from '../../../scripts/authoring/secrets.ts';
import { setUpdatedAt } from '../../../scripts/authoring/touch.ts';
import { DEFAULT_LANG } from '../../../src/i18n/langs.ts';
import { openFile, writeFile } from '../src/post/post-file.ts';
import type { Finding, PostToSave } from './api.ts';
import { changedLines } from './lines.ts';
import { imageOf, postFile, postOf, POSTS } from './paths.ts';

export interface CheckInput {
  /** An empty folder for the posts */
  root: string;
  /** Every post as it is before the save, by repository path */
  posts: [file: string, source: string][];
  /** Sizes of the files in public/, the new images among them */
  publicFiles: [file: string, size: number][];
  /** What differs from the main branch already, with the text there. Undefined for a new post. */
  changed: [file: string, before: string | undefined][];
  newImages: string[];
  saves: PostToSave[];
  accepted: string[];
  /** Makes the ids of the findings, so that nothing can be guessed from them */
  key: string;
  now: number;
}
export interface CheckOutput {
  saved: [file: string, source: string][];
  findings: Finding[];
}

const input = workerData as CheckInput;
const now = new Date(input.now);
const { root } = input;

const place = (file: string): string => {
  const absolute = path.join(root, file);
  if (!absolute.startsWith(root + path.sep)) throw new Error('outside');
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  return absolute;
};

const idOf = (rule: string, text: string): string => createHmac('sha256', input.key).update(`${rule}\n${text}`).digest('hex').slice(0, 24);

/** Puts the comment that `post:check` knows before the block of this line. Undefined where a comment cannot help. */
function mark(source: string, line: number, rule: string): string | undefined {
  const { body, offset } = splitFrontmatter(source);
  if (line <= offset) return undefined;
  const lines = source.split('\n');
  const code = analyze(body, offset).code.find((block) => block.line <= line && line <= block.end);
  let at = code?.line ?? line;
  if (!code) while (at - 1 > offset && lines[at - 2]?.trim()) at--;
  const indent = /^ */.exec(lines[at - 1] ?? '')?.[0] ?? '';
  lines.splice(at - 1, 0, `${indent}<!-- post-check-allow: ${rule} -->`);
  const marked = lines.join('\n');
  return analyze(splitFrontmatter(marked).body, offset).allowed.get(rule)?.has(line + 1) ? marked : undefined;
}

/** What looks like a secret and is not marked as an example */
function openLeaks(source: string): { line: number; rule: string; id: string }[] {
  const { body, offset } = splitFrontmatter(source);
  const { allowed } = analyze(body, offset);
  const lines = source.split('\n');
  return findLeaks(source)
    .filter(({ rule, line }) => rule !== 'private-ip' && !allowed.get(rule)?.has(line))
    .map(({ rule, line }) => ({ line, rule, id: idOf(rule, lines[line - 1] ?? '') }));
}

function accept(source: string): string {
  let text = source;
  const tried = new Set<string>();
  for (;;) {
    const leak = openLeaks(text).find(({ id }) => input.accepted.includes(id) && !tried.has(id));
    if (!leak) return text;
    const marked = mark(text, leak.line, leak.rule);
    if (marked === undefined) tried.add(leak.id);
    else text = marked;
  }
}

function write(repo: Repo, save: PostToSave, existing: string | undefined): string {
  const body = save.body.replace(/\r\n?/g, '\n').replace(/^\n+/, '').replace(/([^\n])$/, '$1\n');
  const { lang, title, description, tags } = save;
  if (existing === undefined) {
    const isTranslation = lang !== DEFAULT_LANG && fs.existsSync(path.join(root, postFile(DEFAULT_LANG, save.path)));
    const created = createPost(repo, { path: `${lang}/${save.path}`, lang, title, description, tags: isTranslation ? undefined : tags, now });
    if (created.file !== postFile(lang, save.path)) throw new Error('not a usable path');
    return accept(fs.readFileSync(path.join(root, created.file), 'utf8') + body);
  }
  const old = openFile(existing, 'post.md', []);
  const source = accept(writeFile({ ...old, title: title.trim(), description: description.trim(), tags, body: old.body.trimEnd() === body.trimEnd() ? old.body : body }));
  // The same question that `post:check` asks: is it news for a reader?
  return essence(splitFrontmatter(source).body) === essence(splitFrontmatter(existing).body) ? source : setUpdatedAt(source, now).source;
}

async function main(): Promise<CheckOutput> {
  const texts = new Map(input.posts);
  const changed = new Map(input.changed);
  for (const [file, source] of texts) fs.writeFileSync(place(file), source);
  // Only names and sizes matter to the rules: files with holes instead of 5 MB of images
  for (const [file, size] of input.publicFiles) {
    const target = place(file);
    fs.writeFileSync(target, '');
    fs.truncateSync(target, size);
  }

  const repo = openRepo(root, `${root}/${POSTS}`);
  const saved: CheckOutput['saved'] = [];
  const findings: Finding[] = [];
  // The Korean post first: a translation takes its tags.
  for (const save of [...input.saves].sort((a, b) => Number(b.lang === DEFAULT_LANG) - Number(a.lang === DEFAULT_LANG))) {
    const file = postFile(save.lang, save.path);
    const existing = texts.get(file);
    if (!changed.has(file)) changed.set(file, existing);
    try {
      const source = write(repo, save, existing);
      fs.writeFileSync(place(file), source);
      texts.set(file, source);
      saved.push([file, source]);
    } catch (error) {
      // Rules that say no before there is a file. They name paths, tags and folders, never the text.
      findings.push({ lang: save.lang, path: save.path, line: 1, rule: 'place', severity: 'error', message: (error as Error).message.replaceAll(root, '') });
    }
  }
  if (findings.length) return { saved: [], findings };

  const changes = new Map<string, Change>();
  for (const [file, before] of changed) {
    const source = texts.get(file);
    if (source === undefined || source === before) continue;
    changes.set(file, { status: before === undefined ? 'added' : 'modified', before: before === undefined ? undefined : file, base: before, lines: before === undefined ? 'all' : changedLines(before, source) });
  }
  for (const file of input.newImages) changes.set(file, { status: 'added', before: undefined, lines: 'all', base: undefined });

  const report = await checkPosts(repo, { changes, now });
  for (const { file, line, rule, severity, message } of report.findings) {
    const post = postOf(file);
    const source = texts.get(file);
    if (!post || source === undefined) {
      findings.push({ path: imageOf(file) ?? file, line, rule, severity, message });
      continue;
    }
    const above = openFile(source, 'post.md', []).source.split('\n').length - 1;
    const leak = openLeaks(source).find((other) => other.line === line && other.rule === rule);
    const isMarkable = leak && mark(source, line, rule) !== undefined;
    findings.push({ ...post, line, ...(line > above && { bodyLine: line - above }), rule, severity, message, ...(isMarkable && { id: leak.id }) });
  }
  return { saved, findings };
}

parentPort?.postMessage(await main());
