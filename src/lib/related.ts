// Backlinks and related posts for the end of a post. Works on the markdown source, without Astro.
import { LANGS, type Lang } from '../i18n/langs.ts';
import { ancestry, folderOf, type Post, type SiteIndex } from './site-index.ts';

export const MAX_RELATED = 5;

/** Paths of posts that a text links to. A link counts for all languages of its target. */
export interface PostLinks {
  all: Set<string>;
  /** The part of `all` below a heading such as "관련 문서" */
  listed: Set<string>;
}

export interface Related {
  backlinks: Post[];
  related: Post[];
}

// The whole heading, with an optional number in front: "Background and Related Work" is not a list.
const LIST_HEADING = new RegExp(
  `^(?:\\d+(?:\\.\\d+)*\\.?\\s+)?(?:${[
    '관련\\s*(?:문서|글|링크|페이지|포스트)?',
    '(?:related|see also)(?:\\s+(?:documents?|docs|pages?|posts?|links?|articles?))?',
    '関連(?:ドキュメント|文書|記事|リンク|ページ)?',
    '相关(?:文档|文章|链接|页面|内容)?',
    '(?:(?:documentos?|documentación|art[ií]culos?|p[aá]ginas?|enlaces?|entradas?)\\s+)?relacionad[oa]s?',
  ].join('|')})\\s*:?$`,
  'i',
);
const LINK = new RegExp(`(?:\\]\\(\\s*<?|href=["'])(?:https?://wiki\\.yowu\\.dev)?/(?:${LANGS.join('|')})/([^)"'>\\s?#]+)`, 'g');

const decode = (path: string): string => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};

export function postLinks(markdown: string): PostLinks {
  const links: PostLinks = { all: new Set(), listed: new Set() };
  let fence = '';
  let listDepth = 0;
  for (const line of markdown.split('\n')) {
    // A heading or a link inside a code block is an example.
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && (!fence || mark.startsWith(fence))) fence = fence ? '' : mark;
    if (mark || fence) continue;

    const heading = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
    if (heading) {
      const depth = heading[1]?.length ?? 0;
      if (LIST_HEADING.test(heading[2] ?? '')) listDepth = depth;
      else if (depth <= listDepth) listDepth = 0;
    }
    for (const [, raw = ''] of line.matchAll(LINK)) {
      const path = decode(raw).normalize('NFC').replace(/\/$/, '');
      links.all.add(path);
      if (listDepth) links.listed.add(path);
    }
  }
  return links;
}

/**
 * How well two posts fit. A tag counts by its rarity: one that two posts share says a lot, one on
 * half of all posts says nothing. It counts less when its posts are spread over many folders, like
 * `troubleshooting`. A folder counts by its size, so a small one binds its posts.
 */
function scorer(posts: Post[]): (a: Post, b: Post, isLinked: boolean) => number {
  const tags = new Map<string, string[]>(); // tag -> folder of each post
  const folders = new Map<string, number>();
  for (const post of posts) {
    const folder = folderOf(post.path);
    for (const tag of new Set(post.tags)) tags.set(tag, [...(tags.get(tag) ?? []), folder]);
    folders.set(folder, (folders.get(folder) ?? 0) + 1);
  }
  const rarity = (count = 1) => Math.log(posts.length / count);
  const weights = new Map(
    [...tags].map(([tag, at]) => [tag, rarity(at.length) * (1 - (new Set(at).size - 1) / at.length)]),
  );
  return (a, b, isLinked) => {
    let score = isLinked ? 3 : 0;
    for (const tag of new Set(a.tags)) if (b.tags.includes(tag)) score += weights.get(tag) ?? 0;
    const folder = folderOf(a.path);
    // The top categories are too wide to mean anything.
    if (ancestry(folder).length > 1 && folder === folderOf(b.path)) score += rarity(folders.get(folder)) / 2;
    return score;
  };
}

/** Below this, two posts share only a common tag or a large folder. */
const MIN_SCORE = 2;

export class RelatedPosts {
  readonly #index: SiteIndex;
  readonly #links: Map<Post, PostLinks>;
  readonly #score = new Map<Lang, ReturnType<typeof scorer>>();
  /** Path -> posts that link to it, per language, newest first */
  readonly #backlinks = new Map<Lang, Map<string, Post[]>>();

  constructor(index: SiteIndex, body: (post: Post) => string) {
    this.#index = index;
    this.#links = new Map(LANGS.flatMap((lang) => index.posts(lang)).map((post) => [post, postLinks(body(post))]));
    for (const lang of LANGS) {
      const to = new Map<string, Post[]>();
      for (const post of index.posts(lang)) {
        for (const path of this.#links.get(post)?.all ?? []) {
          if (path !== post.path) to.set(path, [...(to.get(path) ?? []), post]);
        }
      }
      this.#backlinks.set(lang, to);
      this.#score.set(lang, scorer(index.posts(lang)));
    }
  }

  of(post: Post): Related {
    const links = this.#links.get(post);
    const score = this.#score.get(post.lang);
    if (!links || !score) return { backlinks: [], related: [] };
    const linking = this.#backlinks.get(post.lang)?.get(post.path) ?? [];
    // Everything that the page shows already: the series, its own list, the posts of its folder
    const isShown = (other: Post): boolean =>
      other === post ||
      links.listed.has(other.path) ||
      other.path.startsWith(`${post.path}/`) ||
      (post.series !== undefined && other.series?.id === post.series.id);

    const backlinks = linking.filter((other) => !isShown(other));
    const related = this.#index
      .posts(post.lang)
      .filter((other) => !isShown(other) && !linking.includes(other))
      .map((other) => ({ other, score: score(post, other, links.all.has(other.path)) }))
      .filter((r) => r.score >= MIN_SCORE)
      // Equal scores keep the order of the index, newest first.
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_RELATED)
      .map((r) => r.other);
    return { backlinks, related };
  }
}
