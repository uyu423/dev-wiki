// Title and subtitle lengths, and tags that are probably the same as another one.
import type { Lang } from '../../src/i18n/langs.ts';
import { nearestTag } from '../../src/lib/search-query.ts';

const isCjk = (lang: Lang): boolean => lang === 'ko' || lang === 'ja' || lang === 'zh';
const length = (text: string): number => [...text].length;

/** Characters that fit: the longest title, and a description from the first to the second number */
export const lengthLimits = (lang: Lang): { title: number; description: [number, number] } =>
  isCjk(lang) ? { title: 45, description: [60, 110] } : { title: 70, description: [110, 160] };

export function titleWarnings(title: string, description: string, lang: Lang): { key: 'title' | 'description'; message: string }[] {
  const found: { key: 'title' | 'description'; message: string }[] = [];
  const { title: max, description: [low, high] } = lengthLimits(lang);
  if (length(title) > max) {
    found.push({ key: 'title', message: `title has ${length(title)} characters. Fix: at most about ${max}, main search term first` });
  }
  if (/\p{Extended_Pictographic}/u.test(title.replace(/[©®™]/g, ''))) {
    found.push({ key: 'title', message: 'title has an emoji. Fix: remove it' });
  }
  const size = length(description);
  if (size < low || size > high) {
    found.push({
      key: 'description',
      message: `description has ${size} characters. Fix: one or two sentences of about ${low} to ${high}`,
    });
  }
  return found;
}

const squash = (tag: string): string => tag.replace(/[-_. ]/g, '').replace(/(?<=..)s$/, '');

/**
 * The tag of `others` (tag -> number of posts) that was probably meant, when it is in more posts.
 * `claudecode` -> `claude-code`
 */
export function similarTag(tag: string, own: number, others: Map<string, number>): string | undefined {
  const more = [...others].filter(([other, n]) => other !== tag && n > own).sort((a, b) => b[1] - a[1]);
  const same = more.find(([other]) => squash(other) === squash(tag));
  if (same) return same[0];
  // Short words differ in one letter without being the same: `java`, `lava`.
  if (own > 0 || tag.length < 7) return undefined;
  // A digit is meant: `context7` is not `context`.
  const digits = (value: string): string => value.replace(/\D/g, '');
  return nearestTag(tag, more.map(([other]) => other).filter((other) => digits(other) === digits(tag)));
}

/** Number of post paths per tag: translations of one post count once. */
export function tagCounts(posts: { path: string; tags: string[] }[]): Map<string, number> {
  const paths = new Map<string, Set<string>>();
  for (const post of posts) {
    for (const tag of post.tags) paths.set(tag, (paths.get(tag) ?? new Set()).add(post.path));
  }
  return new Map([...paths].map(([tag, at]) => [tag, at.size]));
}
