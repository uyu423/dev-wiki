// Sets `updatedAt`, and nothing else.
import fs from 'node:fs';
import path from 'node:path';
import { findPost, loadPosts, splitFrontmatter, type Repo } from './repo.ts';

export interface Touched {
  file: string;
  before: string;
  after: string;
}

export function setUpdatedAt(source: string, now: Date): { source: string; before: string } {
  const { offset, raw, error } = splitFrontmatter(source);
  if (error) throw new Error(error.message);
  const lines = source.split('\n');
  const at = lines.findIndex((line, i) => i < offset && line.startsWith('updatedAt:'));
  const line = lines[at];
  if (line === undefined) throw new Error('no updatedAt line. Fix: add `updatedAt:` to the frontmatter');
  if (new Date(String(raw['createdAt'] instanceof Date ? raw['createdAt'].toISOString() : raw['createdAt'])) > now) {
    throw new Error('createdAt is in the future. Fix: correct createdAt first');
  }
  const before = line.slice('updatedAt:'.length).trim();
  lines[at] = `updatedAt: ${now.toISOString()}${line.endsWith('\r') ? '\r' : ''}`;
  return { source: lines.join('\n'), before };
}

/** All arguments are looked up first, so that a wrong one changes nothing. */
export function touchPosts(repo: Repo, values: string[], now = new Date()): Touched[] {
  const posts = loadPosts(repo);
  const changes = [...new Set(values.map((value) => findPost(repo, posts, value)))].map((post) => {
    try {
      return { post, ...setUpdatedAt(post.source, now) };
    } catch (error) {
      throw new Error(`${post.file}: ${(error as Error).message}`);
    }
  });
  return changes.map(({ post, source, before }) => {
    fs.writeFileSync(path.join(repo.root, post.file), source);
    return { file: post.file, before, after: now.toISOString() };
  });
}
