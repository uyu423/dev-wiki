// The folders of the wiki for the path field: what is below a folder, and what a typed path means.
import { categoryName } from '../../../../src/data/categories.ts';
import { ancestry, folderOf, sortFolders } from '../../../../src/lib/site-index.ts';
import { search } from '../editor/search.ts';
import type { KnownPost } from '../wiki-data.ts';

export interface Folder {
  path: string;
  /** The last part of the path */
  name: string;
  /** The name that readers see: `JVM 밑바닥까지 파헤치기` */
  title: string;
  englishTitle: string;
  /** Posts in it and below it. The translations of a post count as one. */
  posts: number;
  /** Folders directly in it */
  folders: number;
}

const keyOf = (path: string): string => path.normalize('NFC').toLowerCase();
const lastPart = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

export class Folders {
  /** By the path in lower case, so that `dev/git` finds `dev/Git` */
  readonly #byKey = new Map<string, Folder>();
  readonly #children = new Map<string, Folder[]>();

  constructor(posts: readonly KnownPost[]) {
    const counts = new Map<string, number>();
    for (const path of new Set(posts.map((post) => post.path))) {
      for (const folder of ancestry(folderOf(path))) counts.set(folder, (counts.get(folder) ?? 0) + 1);
    }
    const below = new Map<string, string[]>();
    for (const path of counts.keys()) below.set(folderOf(path), [...(below.get(folderOf(path)) ?? []), path]);
    for (const [parent, paths] of below) {
      const children = sortFolders(paths, 'ko').map((path) => ({
        path,
        name: lastPart(path),
        title: categoryName(path, 'ko'),
        englishTitle: categoryName(path, 'en'),
        posts: counts.get(path) ?? 0,
        folders: below.get(path)?.length ?? 0,
      }));
      this.#children.set(parent, children);
      for (const folder of children) this.#byKey.set(keyOf(folder.path), folder);
    }
  }

  get size(): number {
    return this.#byKey.size;
  }

  children(path: string): Folder[] {
    return this.#children.get(path) ?? [];
  }

  /** Everything below a folder, the nearest first */
  below(path: string): Folder[] {
    const all = [...this.children(path)];
    for (const folder of all) all.push(...this.children(folder.path)); // grows while it is read
    return all;
  }

  has(path: string): boolean {
    return this.#byKey.get(keyOf(path))?.path === path;
  }

  /** The path with the spelling of the folders that exist: `dev/git/new` -> `dev/Git/new` */
  spell(path: string): string {
    for (const part of ancestry(path).reverse()) {
      const known = this.#byKey.get(keyOf(part));
      if (known) return known.path + path.slice(part.length);
    }
    return path;
  }
}

const made = new WeakMap<readonly KnownPost[], Folders>();
/** Made once for a list of posts: the form asks for them with every letter. */
export function foldersOf(posts: readonly KnownPost[]): Folders {
  const folders = made.get(posts) ?? new Folders(posts);
  made.set(posts, folders);
  return folders;
}

export interface Level {
  /** The folder that the path is in, `''` at the top */
  path: string;
  isNew: boolean;
  /** What can be chosen: the folders in it, or those below it that match the last part of the path */
  choices: Folder[];
  /** The file name that stays when another folder is chosen */
  fileName: string;
}

/**
 * The last part of `dev/Mon` is a search while it is typed and a folder matches it.
 * Otherwise it is the name of the file.
 */
export function levelOf(folders: Folders, value: string, isTyped: boolean): Level {
  const path = folders.spell(folderOf(value));
  const last = lastPart(value);
  const isNew = path !== '' && !folders.has(path);
  if (!isTyped || !last) return { path, isNew, choices: folders.children(path), fileName: last };
  const choices = isNew ? [] : search(last, folders.below(path), (folder) => [folder.name, folder.title, folder.englishTitle]);
  return { path, isNew, choices, fileName: choices.length ? '' : last };
}

export const pathIn = (folder: string, fileName: string): string => (folder ? `${folder}/${fileName}` : fileName);
