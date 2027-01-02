// Messages between the editor and the frame of the preview. They go through a MessagePort that only the
// script of the frame gets: a page that a post might lead the frame to cannot speak to the editor.
import type { Lang } from '../../../../src/i18n/langs.ts';

export type Theme = 'light' | 'dark';

export interface PageHead {
  title: string;
  description: string;
  tags: string[];
  /** Display names of the folders above the post */
  folders: string[];
  category: string;
}

/** One slice of a web font. The frame has no origin and cannot load fonts, so the editor sends the files. */
export interface FontFace {
  family: string;
  weight: string;
  /** As in CSS: `U+AC00-AC7F, U+20` */
  range: string;
  url: string;
}

/** A place in both panes: the line of the source at `ratio` of the height of the pane */
export interface Place {
  line: number;
  ratio: number;
}

export type ToFrame =
  | { type: 'render'; id: number; html: string; lang: Lang; head: PageHead; lines: number }
  | { type: 'theme'; theme: Theme }
  | { type: 'fonts'; css: string; faces: FontFace[] }
  | { type: 'font'; url: string; data: ArrayBuffer }
  | { type: 'image'; address: string; blob: Blob }
  | { type: 'forget-images' }
  /** `reveal` moves only when the line is out of sight */
  | ({ type: 'scroll'; mode: 'align' | 'reveal' } & Place);

export type FromFrame =
  | { type: 'rendered'; id: number }
  | { type: 'diagrams'; failed: number }
  | { type: 'need-fonts'; urls: string[] }
  | ({ type: 'scroll' } & Place)
  | { type: 'link'; href: string };

/** Sent once by `window.postMessage`, together with the port */
export interface Hello {
  /** Folder with the images of the wiki */
  wiki: string;
  mermaid: string;
  theme: Theme;
}
