// What is being written, kept in this browser: one record for each post, with all its languages.
// The texts are in localStorage, which can still be written while the page closes, the images in IndexedDB.
import { LANGS, type Lang } from '../../../../src/i18n/langs.ts';
import type { ImageToSave, PostContent, PostToSave } from '../../server/api.ts';
import type { Draft as Written } from '../../server/ai/write.ts';
import { EMPTY, isEmpty, openFile, type Draft, type Meta } from '../post/post-file.ts';
import { loadDraft, loadImages as loadOldImages, type StoredImage } from '../post/store.ts';
import { mergeField, mergeTexts, type Spot } from './merge.ts';

export type Sources = Partial<Record<Lang, string>>;
export type Choice = 'mine' | 'theirs' | 'both';

/** A place in the text that somebody has to look at. It moves along while the text around it changes. */
export interface Mark {
  id: string;
  from: number;
  to: number;
  /** A sentence of the model that the notes do not have */
  doubt?: { part?: string };
  /** What two people changed */
  spot?: Omit<Spot, 'from' | 'to'> & { choice?: Choice };
}
export interface FieldClash {
  name: 'title' | 'description' | 'tags';
  mine: string;
  theirs: string;
  choice?: 'mine' | 'theirs';
}
/** What the person should know about a draft of the model */
export type Notes = Pick<Written, 'questions' | 'unknownNumbers' | 'calculatedNumbers' | 'removedLinks' | 'sameTopic' | 'isChecked'>;

export interface Work {
  id: string;
  /** Of a post that exists, in the wiki or in a pull request. Empty for a new one. */
  path: string;
  /** See SaveRequest */
  base: string;
  pull?: number | undefined;
  merged?: string | undefined;
  /** The files as they are at `base` */
  opened: Sources;
  /** The files of the main branch, when the post was opened from a pull request */
  published?: Sources | undefined;
  /** Only the languages that were changed here */
  texts: Partial<Record<Lang, Draft>>;
  marks: Partial<Record<Lang, Mark[]>>;
  clashes: Partial<Record<Lang, FieldClash[]>>;
  /** Changes of the other side that were taken over, by language */
  merges: Partial<Record<Lang, { mine: number; theirs: number }>>;
  /** Has to be saved although nothing was changed here: the other side has changed it. */
  touched: Lang[];
  lang: Lang;
  savedAt: number;
  memo: string;
  notes?: Notes | undefined;
}

const PREFIX = 'wiki-admin-draft-';
const blank = (id: string): Work => ({ id, path: '', base: '', opened: {}, texts: {}, marks: {}, clashes: {}, merges: {}, touched: [], lang: 'ko', savedAt: 0, memo: '' });

/** `crypto.randomUUID` needs HTTPS. */
export const newId = (): string => [...crypto.getRandomValues(new Uint8Array(8))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
/** The same in every window, so that two of them notice each other */
export const idOf = (path: string): string => `post:${path}`;

export const newWork = (id = newId()): Work => blank(id);
export const isNew = (work: Work): boolean => !work.path;

export const read = (source: string, lang: Lang, path: string): Draft => ({ ...openFile(source, `${path}.md`, []), lang, path });

const sameMeta = (a: Meta, b: Meta): boolean => a.title === b.title && a.description === b.description && a.tags.join('\n') === b.tags.join('\n');
export const isSame = (a: Draft, b: Draft): boolean => sameMeta(a, b) && a.body === b.body;

/** As it was opened, undefined when there is none */
export const openedOf = ({ opened, path }: Work, lang: Lang): Draft | undefined => (opened[lang] === undefined ? undefined : read(opened[lang], lang, path));
/** What the changes are shown against: the published text, or what was opened */
export const originalOf = (work: Work, lang: Lang): Draft | undefined => {
  const source = (work.pull === undefined ? work.opened : (work.published ?? {}))[lang];
  return source === undefined ? undefined : read(source, lang, work.path);
};
export const textOf = (work: Work, lang: Lang): Draft => work.texts[lang] ?? openedOf(work, lang) ?? { ...EMPTY, lang, path: work.path };

export function changedLangs(work: Work): Lang[] {
  return LANGS.filter((lang) => {
    const text = work.texts[lang];
    if (!text) return false;
    const old = openedOf(work, lang);
    return old ? !isSame(text, old) : !isEmpty({ ...text, path: isNew(work) ? text.path : '' });
  });
}
export const isWorth = (work: Work): boolean => changedLangs(work).length > 0 || work.touched.length > 0 || work.memo.trim() !== '';

export function workOf(content: PostContent, lang: Lang, pull?: number, published?: Sources): Work {
  return { ...blank(idOf(content.path)), path: content.path, base: content.commit, opened: content.sources, lang, pull, published };
}

// ---- The texts ----

export function parseWork(text: string | null): Work | undefined {
  try {
    const value = JSON.parse(text ?? '') as Work;
    if (typeof value.id !== 'string' || typeof value.texts !== 'object' || typeof value.opened !== 'object') return undefined;
    for (const draft of Object.values(value.texts)) if (typeof draft.body !== 'string' || !Array.isArray(draft.tags)) return undefined;
    return { ...blank(value.id), ...value };
  } catch {
    return undefined;
  }
}
export function loadWork(id: string): Work | undefined {
  try {
    return parseWork(localStorage.getItem(PREFIX + id));
  } catch {
    return undefined;
  }
}
/** The newest first */
export function allWorks(): Work[] {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(PREFIX))
      .flatMap((key) => parseWork(localStorage.getItem(key)) ?? [])
      .sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}
export const workAt = (path: string): Work | undefined => loadWork(idOf(path)) ?? allWorks().find((work) => work.path === path);

/** Throws when the storage is full or not allowed. Nothing is kept of a post that was only looked at. */
export function keepWork(work: Work): number {
  if (!isWorth(work)) {
    localStorage.removeItem(PREFIX + work.id);
    return Date.now();
  }
  work.savedAt = Date.now();
  localStorage.setItem(PREFIX + work.id, JSON.stringify(work));
  return work.savedAt;
}
export async function removeWork(id: string): Promise<void> {
  try {
    localStorage.removeItem(PREFIX + id);
  } catch {
    // It was never kept.
  }
  await changeImages((images) => images.filter((image) => image.draft === id && !image.isSaved).map(({ id: key }) => ({ delete: key }))).catch(() => undefined);
}
/** Calls back when another window of this browser writes the same post. */
export function onOtherWindow(id: string, changed: () => void): () => void {
  const listener = (event: StorageEvent): void => {
    if (event.key === PREFIX + id && event.newValue) changed();
  };
  addEventListener('storage', listener);
  return () => removeEventListener('storage', listener);
}

// ---- Bringing in what others have changed ----

const spelled = (value: string | string[]): string => [value].flat().join(', ');

/** Puts the text of somebody else together with the one that is being written. Without a base every difference is to decide. */
export function mergeInto(work: Work, lang: Lang, base: string | undefined, theirs: string): void {
  const mine = textOf(work, lang);
  const old = base === undefined ? undefined : read(base, lang, work.path);
  const other = read(theirs, lang, work.path);
  const clashes: FieldClash[] = [];
  const fields = { title: mine.title, description: mine.description, tags: mine.tags };
  for (const name of ['title', 'description', 'tags'] as const) {
    const value = mergeField<string | string[]>(old?.[name], mine[name], other[name]);
    if (value === undefined) clashes.push({ name, mine: spelled(mine[name]), theirs: spelled(other[name]) });
    else Object.assign(fields, { [name]: value });
  }
  const merged = mergeTexts(old?.body, mine.body, other.body);
  work.texts[lang] = { ...mine, ...fields, body: merged.text, source: other.source };
  work.clashes[lang] = clashes;
  // Marks of before would point to other places now.
  work.marks[lang] = merged.spots.map(({ from, to, ...spot }, i) => ({ id: `spot-${i}-${newId()}`, from, to, spot }));
  work.merges[lang] = { mine: merged.mine, theirs: merged.theirs };
}
export const isOpenClash = (work: Work, lang: Lang): boolean =>
  (work.clashes[lang] ?? []).some(({ choice }) => !choice) || (work.marks[lang] ?? []).some(({ spot }) => spot && !spot.choice);
export const openClashes = (work: Work): Lang[] => LANGS.filter((lang) => isOpenClash(work, lang));

/** Goes on from another state of the repository: that of the main branch, or of a pull request. */
export function rebase(work: Work, content: PostContent, pull?: number, published?: Sources): void {
  for (const lang of changedLangs(work)) {
    const theirs = content.sources[lang];
    if (theirs !== undefined && theirs !== work.opened[lang]) mergeInto(work, lang, work.opened[lang], theirs);
  }
  Object.assign(work, { path: content.path, base: content.commit, opened: content.sources, pull, published, merged: undefined });
}

// ---- Images ----

interface KeptImage extends StoredImage {
  id: string;
  draft: string;
  /** The post that it was saved with: its preview goes on showing the image. */
  path: string;
  isSaved: boolean;
  at: number;
}
/** So long a saved image is shown from here. By then the wiki has it. */
const KEPT = 60 * 24 * 3600_000;

let opening: Promise<IDBDatabase> | undefined;
const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB'));
  });
function open(): Promise<IDBDatabase> {
  opening ??= (() => {
    const request = indexedDB.open('wiki-admin', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('images', { keyPath: 'id' });
      request.result.createObjectStore('kept');
    };
    return done(request);
  })();
  // A browser that refuses once may allow it after a change of its settings.
  opening.catch(() => (opening = undefined));
  return opening;
}
type Change = { put: KeptImage } | { delete: string };
async function changeImages(change: (images: KeptImage[]) => Change[]): Promise<void> {
  const store = (await open()).transaction('images', 'readwrite').objectStore('images');
  const all = (await done(store.getAll())) as KeptImage[];
  await Promise.all(change(all).map(async (one) => void ('put' in one ? await done(store.put(one.put)) : await done(store.delete(one.delete)))));
}
export const addImage = (work: Work, image: StoredImage): Promise<void> =>
  changeImages(() => [{ put: { ...image, id: `${work.id} ${image.address}`, draft: work.id, path: work.path, isSaved: false, at: Date.now() } }]);

const isOf = (work: Work, image: KeptImage): boolean => image.draft === work.id || (image.isSaved && work.path !== '' && image.path === work.path);
export async function imagesOf(work: Work): Promise<KeptImage[]> {
  const store = (await open()).transaction('images', 'readonly').objectStore('images');
  const all = ((await done(store.getAll())) as KeptImage[]).filter((image) => isOf(work, image)).sort((a, b) => a.at - b.at);
  // The newest of each address
  return [...new Map(all.map((image) => [image.address, image])).values()];
}
export const markSaved = (work: Work, path: string, addresses: string[]): Promise<void> =>
  changeImages((images) =>
    images.flatMap((image): Change[] => {
      if (image.isSaved) return Date.now() - image.at > KEPT ? [{ delete: image.id }] : [];
      return image.draft === work.id && addresses.includes(image.address) ? [{ put: { ...image, path, isSaved: true } }] : [];
    }),
  );

const base64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('FileReader'));
    reader.readAsDataURL(blob);
  });

/** The posts that go to the server, and the new images that they show */
export async function toSave(work: Work): Promise<{ posts: PostToSave[]; images: ImageToSave[]; addresses: string[] }> {
  const langs = LANGS.filter((lang) => changedLangs(work).includes(lang) || work.touched.includes(lang));
  const posts = langs.map((lang) => {
    const { path, title, description, tags, body } = textOf(work, lang);
    return { lang, path, title: title.trim(), description: description.trim(), tags, body };
  });
  const fresh = (await imagesOf(work).catch(() => [])).filter(({ address, isSaved }) => !isSaved && posts.some(({ body }) => body.includes(address)));
  const images = await Promise.all(fresh.map(async ({ address, blob }) => ({ name: address.slice('/files/'.length).replace(/\.\w+$/, ''), data: await base64(blob) })));
  return { posts, images, addresses: fresh.map(({ address }) => address) };
}

// ---- Other things that are kept ----

export async function recallLarge<T>(name: string): Promise<T | undefined> {
  const store = (await open()).transaction('kept', 'readonly').objectStore('kept');
  return (await done(store.get(name))) as T | undefined;
}
export async function rememberLarge(name: string, value: unknown): Promise<void> {
  await done((await open()).transaction('kept', 'readwrite').objectStore('kept').put(value, name));
}

const MOVED = 'wiki-admin-moved';
/** The one draft of the editor before there was a list. It stays where it was as well, for the editor without a server. */
export async function moveOldDraft(): Promise<boolean> {
  try {
    if (localStorage.getItem(MOVED)) return false;
    const old = loadDraft();
    if (old && !isEmpty(old.draft)) {
      const work = blank(newId());
      work.texts[old.draft.lang] = old.draft;
      work.lang = old.draft.lang;
      for (const image of await loadOldImages().catch(() => [])) await addImage(work, image).catch(() => undefined);
      keepWork(work);
      // The time at which it was written, not that of the move
      localStorage.setItem(PREFIX + work.id, JSON.stringify({ ...work, savedAt: old.savedAt || work.savedAt }));
    }
    localStorage.setItem(MOVED, '1');
    return !!old;
  } catch {
    // Without storage nothing was kept before either. When it is full, the next visit tries again.
    return false;
  }
}
