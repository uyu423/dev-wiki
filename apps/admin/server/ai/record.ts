// Which sections of a translation the model wrote, and from which Korean text. There is no database: a line in the
// message of the commit that brings a translation says it, as short digests of public text.
//
//   Machine-Translation: en dev/Git/git-stash 1f0c…:9a3b… 77d2…:- …
//
// One pair for the title, the subtitle and each section: the Korean text and its translation. `-` stands for a
// translation that a person wrote or changed. A section whose text does not fit its digest any more was changed by a
// person too. So the line also holds when commits are squashed, and a lost line only means that nothing is overwritten.
import { createHash } from 'node:crypto';
import { isLang } from '../../../../src/i18n/langs.ts';
import type { Target } from './glossary.ts';

export interface Pair {
  /** Digest of the Korean text that the translation says */
  source: string;
  /** Digest of what the model wrote. Undefined: written by a person, or unknown */
  machine: string | undefined;
}

const NAME = 'Machine-Translation';

/** Spaces at the ends do not count: they change when sections are put together. */
export const digest = (text: string): string => createHash('sha256').update(text.normalize('NFC').replace(/\r\n?/g, '\n').trim()).digest('hex').slice(0, 12);

export const writeRecord = (lang: Target, path: string, pairs: Pair[]): string =>
  `${NAME}: ${lang} ${encodeURI(path)} ${pairs.map(({ source, machine }) => `${source}:${machine ?? '-'}`).join(' ')}`;

/**
 * The newest record of a translation. `messages` are those of the commits that changed its file, newest first.
 * A line that is not complete does not count.
 */
export function findRecord(messages: string[], lang: Target, path: string): Pair[] | undefined {
  for (const message of messages) {
    // In a squashed message the oldest commit comes first.
    for (const line of message.split(/\r?\n/).reverse()) {
      const [name, of, at, ...pairs] = line.trim().split(' ');
      if (name !== `${NAME}:` || of !== lang || !isLang(of) || at !== encodeURI(path)) continue;
      if (pairs.length < 3 || !pairs.every((pair) => /^[0-9a-f]{12}:(?:[0-9a-f]{12}|-)$/.test(pair))) continue;
      return pairs.map((pair) => {
        const [source = '', machine] = pair.split(':');
        return { source, machine: machine === '-' ? undefined : machine };
      });
    }
  }
  return undefined;
}
