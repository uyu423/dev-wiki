// Compares texts, and brings two changes of one text together. Plain functions.

export type Part = { kind: 'same' | 'add' | 'del'; text: string };

/** Cells of the table below. Longer texts are compared in a coarser way, so that the screen never stands still. */
const MAX_CELLS = 4_000_000;

/** Longest common subsequence, after the equal ends are taken off */
export function compare(a: string[], b: string[]): Part[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const x = a.slice(start, a.length - end);
  const y = b.slice(start, b.length - end);
  const out: Part[] = a.slice(0, start).map((text) => ({ kind: 'same', text }));
  if (x.length * y.length > MAX_CELLS) {
    for (const text of x) out.push({ kind: 'del', text });
    for (const text of y) out.push({ kind: 'add', text });
  } else {
    const width = y.length + 1;
    const table = new Uint32Array((x.length + 1) * width);
    for (let i = x.length - 1; i >= 0; i--) {
      for (let j = y.length - 1; j >= 0; j--) {
        table[i * width + j] = x[i] === y[j] ? table[(i + 1) * width + j + 1]! + 1 : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
      }
    }
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        out.push({ kind: 'same', text: x[i]! });
        i++;
        j++;
      } else if (i < x.length && (j >= y.length || table[(i + 1) * width + j]! >= table[i * width + j + 1]!)) out.push({ kind: 'del', text: x[i++]! });
      else out.push({ kind: 'add', text: y[j++]! });
    }
  }
  for (const text of a.slice(a.length - end)) out.push({ kind: 'same', text });
  return out;
}

export const diffLines = (a: string, b: string): Part[] => compare(a.split('\n'), b.split('\n'));

export function diffWords(a: string, b: string): Part[] {
  const split = (text: string): string[] => text.match(/\s+|[^\s]+/g) ?? [];
  const merged: Part[] = [];
  for (const part of compare(split(a), split(b))) {
    const last = merged.at(-1);
    if (last?.kind === part.kind) last.text += part.text;
    else merged.push({ ...part });
  }
  return merged;
}

/** Places where two texts differ */
export function changesIn(before: string, after: string): number {
  if (before === after) return 0;
  let n = 0;
  let isIn = false;
  for (const { kind } of diffLines(before, after)) {
    if (kind !== 'same' && !isIn) n++;
    isIn = kind !== 'same';
  }
  return n;
}

// ---- Two changes of one text ----

/** Lines that stay, that one side changed, or that both changed in different ways */
export type Piece = { kind: 'same' | 'mine' | 'theirs'; text: string[] } | { kind: 'both'; base: string[]; mine: string[]; theirs: string[] };

/** What one side made of each line of the base, and what it put before it */
function edits(base: string[], side: string[]): { kept: boolean[]; before: string[][] } {
  const kept: boolean[] = [];
  const before: string[][] = [[]];
  for (const { kind, text } of compare(base, side)) {
    if (kind === 'add') before.at(-1)!.push(text);
    else {
      kept.push(kind === 'same');
      before.push([]);
    }
  }
  return { kept, before };
}

/**
 * By lines, like git. Without a base nobody knows who changed what: then every difference is one to decide.
 * Changes that touch each other belong together, because a paragraph is one line here.
 */
export function merge3(base: string | undefined, mine: string, theirs: string): Piece[] {
  const pieces: Piece[] = [];
  const push = (kind: 'same' | 'mine' | 'theirs', lines: string[]): void => {
    const last = pieces.at(-1);
    if (last?.kind === kind) last.text.push(...lines);
    else if (lines.length || kind !== 'same') pieces.push({ kind, text: [...lines] });
  };
  if (base === undefined) {
    let open: Extract<Piece, { kind: 'both' }> | undefined;
    for (const { kind, text } of diffLines(mine, theirs)) {
      if (kind === 'same') {
        open = undefined;
        push('same', [text]);
        continue;
      }
      if (!open) pieces.push((open = { kind: 'both', base: [], mine: [], theirs: [] }));
      (kind === 'del' ? open.mine : open.theirs).push(text);
    }
    return pieces;
  }
  const old = base.split('\n');
  const a = edits(old, mine.split('\n'));
  const b = edits(old, theirs.split('\n'));
  const isCalm = (i: number): boolean => a.kept[i]! && b.kept[i]!;
  for (let i = 0; i <= old.length; ) {
    if (!a.before[i]!.length && !b.before[i]!.length && (i === old.length || isCalm(i))) {
      if (i < old.length) push('same', [old[i]!]);
      i++;
      continue;
    }
    // Everything up to the next line that both have kept
    let to = i;
    while (to < old.length && !isCalm(to)) to++;
    const sideOf = ({ kept, before }: typeof a): string[] => {
      const lines = [...before[i]!];
      for (let n = i; n < to; n++) {
        if (kept[n]) lines.push(old[n]!);
        lines.push(...before[n + 1]!);
      }
      return lines;
    };
    const [was, x, y] = [old.slice(i, to), sideOf(a), sideOf(b)];
    const isSame = (p: string[], q: string[]): boolean => p.length === q.length && p.every((line, n) => line === q[n]);
    if (isSame(x, y)) push('same', x);
    else if (isSame(y, was)) push('mine', x);
    else if (isSame(x, was)) push('theirs', y);
    else pieces.push({ kind: 'both', base: was, mine: x, theirs: y });
    if (to < old.length) push('same', [old[to]!]);
    i = to + 1;
    // What stands after the last line was taken with it.
    if (to === old.length) break;
  }
  return pieces;
}

/** A place where both changed the text, in the merged text. `mine` stands there until somebody decides. */
export interface Spot {
  from: number;
  to: number;
  base: string;
  mine: string;
  theirs: string;
}
export interface Merged {
  text: string;
  spots: Spot[];
  /** Changes that came over from the other side by themselves, and own ones that stayed */
  theirs: number;
  mine: number;
}
export function mergeTexts(base: string | undefined, mine: string, theirs: string): Merged {
  const lines: string[] = [];
  const found: (Omit<Spot, 'from' | 'to'> & { first: number; last: number })[] = [];
  let [fromThem, ofMine] = [0, 0];
  for (const piece of merge3(base, mine, theirs)) {
    if (piece.kind === 'both') {
      found.push({ first: lines.length, last: lines.length + piece.mine.length, base: piece.base.join('\n'), mine: piece.mine.join('\n'), theirs: piece.theirs.join('\n') });
      lines.push(...piece.mine);
      continue;
    }
    if (piece.kind === 'theirs') fromThem++;
    if (piece.kind === 'mine') ofMine++;
    lines.push(...piece.text);
  }
  const starts = [0];
  for (const line of lines) starts.push(starts.at(-1)! + line.length + 1);
  const text = lines.join('\n');
  const spots = found.map(({ first, last, ...spot }) => {
    const from = Math.min(starts[first]!, text.length);
    return { ...spot, from, to: last > first ? starts[last]! - 1 : from };
  });
  return { text, spots, theirs: fromThem, mine: ofMine };
}

/** The same for a field of one line. Undefined when both changed it. */
export function mergeField<T>(base: T | undefined, mine: T, theirs: T): T | undefined {
  const key = (value: T): string => JSON.stringify(value);
  if (key(mine) === key(theirs)) return mine;
  if (base === undefined) return undefined;
  if (key(mine) === key(base)) return theirs;
  return key(theirs) === key(base) ? mine : undefined;
}

// ---- Blocks ----

export interface Block {
  text: string;
  from: number;
  to: number;
}
/** Paragraphs, lists and whole code blocks, with their place in the text */
export function blocksOf(body: string): Block[] {
  const out: Block[] = [];
  let fence = '';
  let open: Block | undefined;
  let at = 0;
  for (const line of body.split('\n')) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && !fence) fence = mark;
    else if (mark && mark[0] === fence[0] && mark.length >= fence.length && !line.trim().slice(mark.length)) fence = '';
    const isPart = line.trim() !== '' || (open && (fence || mark));
    if (isPart) {
      open ??= { text: '', from: at, to: at };
      open.to = at + line.length;
    } else if (open) {
      out.push({ ...open, text: body.slice(open.from, open.to) });
      open = undefined;
    }
    at += line.length + 1;
  }
  if (open) out.push({ ...open, text: body.slice(open.from, open.to) });
  return out;
}

/** A short name of a text, to see whether it is still the same */
export function digest(text: string): string {
  let [a, b] = [0x811c9dc5, 0x1000193];
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ text.charCodeAt(i), 0x85ebca6b) ^ (b >>> 13);
  }
  return `${text.length}-${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}
