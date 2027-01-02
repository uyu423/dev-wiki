// Keeps the draft in this browser: the text in localStorage, which can still be written while the page closes,
// and the images in IndexedDB.
import { EMPTY, type Draft } from './post-file.ts';

const KEY = 'wiki-editor-draft';

export interface Saved {
  draft: Draft;
  savedAt: number;
}

export interface StoredImage {
  address: string;
  blob: Blob;
  width: number;
  height: number;
}

export function parseSaved(text: string | null): Saved | undefined {
  try {
    const value = JSON.parse(text ?? '') as Saved;
    if (typeof value.draft.body !== 'string' || !Array.isArray(value.draft.tags)) return undefined;
    return { draft: { ...EMPTY, ...value.draft }, savedAt: Number(value.savedAt) || 0 };
  } catch {
    return undefined;
  }
}

export function loadDraft(): Saved | undefined {
  try {
    return parseSaved(localStorage.getItem(KEY));
  } catch {
    return undefined;
  }
}

/** Throws when the storage is full or not allowed. */
export function saveDraft(draft: Draft): Saved {
  const saved = { draft, savedAt: Date.now() };
  localStorage.setItem(KEY, JSON.stringify(saved));
  return saved;
}

/** Calls back when another window of this browser saves. */
export function onOtherWindow(changed: () => void): () => void {
  const listener = (event: StorageEvent): void => {
    if (event.key === KEY && event.newValue) changed();
  };
  addEventListener('storage', listener);
  return () => removeEventListener('storage', listener);
}

// ---- Images ----
let opening: Promise<IDBDatabase> | undefined;
const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB'));
  });

function images(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  opening ??= (() => {
    const request = indexedDB.open('wiki-editor', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('images', { keyPath: 'address' });
    return done(request);
  })();
  return opening.then((database) => database.transaction('images', mode).objectStore('images'));
}

export const loadImages = async (): Promise<StoredImage[]> => done((await images('readonly')).getAll() as IDBRequest<StoredImage[]>);
export const saveImage = async (image: StoredImage): Promise<unknown> => done((await images('readwrite')).put(image));
export const clearImages = async (): Promise<unknown> => done((await images('readwrite')).clear());
