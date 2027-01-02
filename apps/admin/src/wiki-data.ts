// What the editor knows about the wiki. Written by scripts/prepare.ts when the editor is built.
import type { Lang } from '../../../src/i18n/langs.ts';

export interface KnownPost {
  lang: Lang;
  path: string;
  title: string;
}

export interface WikiData {
  posts: KnownPost[];
  /** Number of posts by tag, the most used first */
  tags: Record<string, number>;
  /** Width and height of the images in public/ by address */
  sizes: Record<string, readonly [number, number]>;
}

export interface Example extends KnownPost {
  id: string;
  about: string;
}

export const EXAMPLES: Example[] = [
  { id: 'long', lang: 'ko', path: 'dev/MongoDB/ordered-bulk-hashed-shard-round-trips', title: 'MongoDB ordered bulk write', about: '긴 글. 1만 2천 자' },
  { id: 'mermaid', lang: 'ko', path: 'dev/Git/about-git-github-gitlab-flow', title: 'Git, GitHub, GitLab flow', about: 'mermaid 도표와 이미지가 있는 글' },
  { id: 'code', lang: 'ko', path: 'dev/Kotlin/sealed-class-and-interface', title: 'Kotlin sealed class와 interface', about: '표와 코드가 많은 글. 2만 7천 자' },
  { id: 'short', lang: 'ko', path: 'dev/Git/git-stash', title: 'git stash', about: '짧은 글' },
];

/** Address of a file beside index.html, whatever path the editor is opened under */
export const asset = (name: string): string => new URL(name, document.baseURI).href;

export async function loadWikiData(): Promise<WikiData> {
  const response = await fetch(asset('wiki.json'));
  if (!response.ok) throw new Error(`wiki.json: ${response.status}`);
  return (await response.json()) as WikiData;
}
