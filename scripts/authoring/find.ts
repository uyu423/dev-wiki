// Search in the source files, and candidates for related posts.
import { DEFAULT_LANG, LANGS, type Lang } from '../../src/i18n/langs.ts';
import { postLinks, RelatedPosts } from '../../src/lib/related.ts';
import { foldText, queryWords, stripParticle } from '../../src/lib/search-query.ts';
import { folderOf, SiteIndex } from '../../src/lib/site-index.ts';
import { address, type PostFile } from './repo.ts';

export interface Entry {
  path: string;
  title: string;
  lang: Lang;
  address: string;
  file: string;
  languages: Lang[];
  createdAt: string;
  updatedAt: string;
  draft: boolean;
}

export interface Hit extends Entry {
  /** Number of words of the query that were found */
  matched: number;
  score: number;
  /** Where the words were found */
  in: string[];
}

const day = (date: Date): string => date.toISOString().slice(0, 10);

function entry(post: PostFile, versions: PostFile[]): Entry {
  return {
    path: post.path,
    title: post.post.title,
    lang: post.lang,
    address: address(post.lang, post.path),
    file: post.file,
    languages: LANGS.filter((l) => versions.some((v) => v.lang === l)),
    createdAt: day(post.post.createdAt),
    updatedAt: day(post.post.updatedAt),
    draft: post.post.draft === true,
  };
}

function byPath(posts: PostFile[]): Map<string, PostFile[]> {
  const all = new Map<string, PostFile[]>();
  for (const post of posts) all.set(post.path, [...(all.get(post.path) ?? []), post]);
  return all;
}

const FIELDS: [string, number, (post: PostFile, headings: string) => string][] = [
  ['title', 10, (p) => p.post.title],
  ['tags', 8, (p) => p.post.tags.join(' ')],
  ['path', 6, (p) => p.path],
  ['subtitle', 5, (p) => p.post.description],
  ['headings', 3, (_, headings) => headings],
  ['body', 1, (p) => p.body],
];

/** One hit per post, whatever the language. Posts with more of the words come first. */
export function findPosts(posts: PostFile[], query: string, lang?: Lang): Hit[] {
  const words = queryWords(query).map((word) => [...new Set([word, stripParticle(word)].map(foldText))].filter(Boolean));
  const hits: Hit[] = [];
  for (const versions of byPath(posts).values()) {
    let best: Hit | undefined;
    for (const post of versions) {
      if (lang && post.lang !== lang) continue;
      const headings = [...post.body.matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) => m[1]).join('\n');
      const fields = FIELDS.map(([name, weight, text]) => ({ name, weight, text: foldText(text(post, headings)) }));
      let score = 0;
      let matched = 0;
      const found = new Set<string>();
      for (const forms of words) {
        let any = false;
        for (const { name, weight, text } of fields) {
          const form = forms.find((f) => text.includes(f));
          if (!form) continue;
          // Often in the body says a little more than once.
          score += name === 'body' ? Math.min(text.split(form).length - 1, 10) / 5 + weight : weight;
          found.add(name);
          any = true;
        }
        if (any) matched++;
      }
      const hit = { ...entry(post, versions), matched, score: Math.round(score * 10) / 10, in: [...found] };
      // Equal hits show the Korean version.
      if (matched && (!best || matched > best.matched || (matched === best.matched && (score > best.score || (score === best.score && post.lang === DEFAULT_LANG))))) {
        best = hit;
      }
    }
    if (best) hits.push(best);
  }
  return hits.sort((a, b) => b.matched - a.matched || b.score - a.score || (a.path < b.path ? -1 : 1));
}

export interface Candidates {
  post: Entry;
  /** Posts that the running text or a list of the post links to already */
  linked: Entry[];
  backlinks: Entry[];
  related: Entry[];
  series: Entry[];
  siblings: Entry[];
}

export function relatedCandidates(posts: PostFile[], target: PostFile): Candidates {
  const mine = posts.filter((p) => p.lang === target.lang && (!p.post.draft || p === target));
  const index = new SiteIndex(mine.map((p) => p.post));
  const bodies = new Map(mine.map((p) => [p.path, p.body]));
  const found = new RelatedPosts(index, (p) => bodies.get(p.path) ?? '').of(target.post);
  const versions = byPath(posts);
  const files = new Map(mine.map((p) => [p.path, p]));
  const entries = (paths: string[]): Entry[] =>
    paths.flatMap((path) => {
      const post = files.get(path);
      return post && post !== target ? [entry(post, versions.get(path) ?? [])] : [];
    });

  const linked = [...postLinks(target.body).all];
  const series = target.post.series ? index.series(target.lang, target.post.series.id).map((p) => p.path) : [];
  const shown = new Set([...linked, ...series, ...found.related.map((p) => p.path), ...found.backlinks.map((p) => p.path)]);
  const siblings = mine
    .filter((p) => folderOf(p.path) === folderOf(target.path) && !shown.has(p.path))
    .map((p) => p.path);
  return {
    post: entry(target, versions.get(target.path) ?? []),
    linked: entries(linked),
    backlinks: entries(found.backlinks.map((p) => p.path)),
    related: entries(found.related.map((p) => p.path).filter((path) => !linked.includes(path))),
    series: entries(series),
    siblings: entries(siblings).slice(0, 10),
  };
}
