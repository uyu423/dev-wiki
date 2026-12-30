// Translations that lag behind their original.
//
// The original is the Korean post, or else the version created first. A translation is older when the
// original has an `updatedAt` more than STALE_HOURS after that of the translation. Both migration
// and translating right after writing leave only a small gap, in either direction, so comparing the
// exact times or the calendar days would report nearly everything.
import { DEFAULT_LANG, LANGS, type Lang } from '../../src/i18n/langs.ts';
import { analyze, type Code } from './markdown.ts';
import type { PostFile } from './repo.ts';

export const STALE_HOURS = 24;

export interface TranslationReport {
  path: string;
  original: Lang;
  missing: Lang[];
  older: { lang: Lang; file: string; days: number }[];
  differs: { lang: Lang; file: string; what: string }[];
}

// Prose in a code block is translated, and so are the labels of a diagram.
const PROSE = new Set(['', 'text', 'txt', 'plaintext', 'markdown', 'md', 'mermaid']);

/** Code without comments and without words of a natural language, which translators change */
export const bareCode = (value: string): string =>
  value
    .replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '')
    .replace(/(^|\s)(?:\/\/|#|--(?=\s)).*$/gm, '$1')
    // A string with spaces or other letters than ASCII is text for people; a path or a name is not.
    .replace(/(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g, (all, _, text: string) => (/[^\x21-\x7e]/.test(text) ? '""' : all))
    .replace(/\s+/g, '');

function codeDifference(original: Code[], translation: Code[]): string | undefined {
  if (original.length !== translation.length) return `${translation.length} code blocks instead of ${original.length}`;
  const changed = original.flatMap((code, i) => {
    const other = translation[i];
    if (!other) return [];
    const same = code.lang === other.lang && (PROSE.has(code.lang.toLowerCase()) || bareCode(code.value) === bareCode(other.value));
    return same ? [] : [other.line];
  });
  return changed.length ? `code differs on line ${changed.slice(0, 5).join(', ')}${changed.length > 5 ? ', …' : ''}` : undefined;
}

export function checkTranslations(posts: PostFile[], filter: (path: string) => boolean = () => true): TranslationReport[] {
  const byPath = new Map<string, PostFile[]>();
  for (const post of posts) byPath.set(post.path, [...(byPath.get(post.path) ?? []), post]);

  return [...byPath].sort().flatMap(([path, versions]) => {
    if (versions.length < 2 || !filter(path)) return [];
    const original =
      versions.find((p) => p.lang === DEFAULT_LANG) ??
      [...versions].sort((a, b) => a.post.createdAt.getTime() - b.post.createdAt.getTime())[0]!;
    const report: TranslationReport = {
      path,
      original: original.lang,
      missing: LANGS.filter((lang) => !versions.some((p) => p.lang === lang)),
      older: [],
      differs: [],
    };
    const code = analyze(original.body).code;
    for (const post of versions) {
      if (post === original) continue;
      const { lang, file } = post;
      const hours = (original.post.updatedAt.getTime() - post.post.updatedAt.getTime()) / 36e5;
      if (hours > STALE_HOURS) report.older.push({ lang, file, days: Math.round(hours / 24) });
      const blocks = codeDifference(code, analyze(post.body, post.offset).code);
      if (blocks) report.differs.push({ lang, file, what: blocks });
      const tags = (p: PostFile) => [...p.post.tags].sort().join(', ');
      if (tags(post) !== tags(original)) report.differs.push({ lang, file, what: `tags [${tags(post)}] instead of [${tags(original)}]` });
      const series = (p: PostFile) => (p.post.series ? `${p.post.series.id} #${p.post.series.order}` : 'none');
      if (series(post) !== series(original)) report.differs.push({ lang, file, what: `series ${series(post)} instead of ${series(original)}` });
    }
    return report.missing.length || report.older.length || report.differs.length ? [report] : [];
  });
}
