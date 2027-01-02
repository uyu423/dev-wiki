// Lines of the source and heights in a pane, and the way between them.
export interface Anchor {
  line: number;
  y: number;
}

/** Keeps the anchors that grow in both directions: a footnote is written in one place and shown in another. */
export function rising(anchors: Anchor[]): Anchor[] {
  const out: Anchor[] = [];
  for (const anchor of anchors) {
    const last = out.at(-1);
    if (!last || (anchor.line > last.line && anchor.y >= last.y)) out.push(anchor);
  }
  return out;
}

function between(anchors: Anchor[], from: 'line' | 'y', to: 'line' | 'y', value: number): number {
  const next = anchors.findIndex((a) => a[from] > value);
  if (next === 0) return anchors[0]![to];
  const a = anchors[next < 0 ? anchors.length - 1 : next - 1];
  if (!a) return to === 'line' ? 1 : 0;
  const b = anchors[next];
  if (next < 0 || !b) return a[to];
  return a[to] + ((value - a[from]) / (b[from] - a[from])) * (b[to] - a[to]);
}

export const heightOf = (anchors: Anchor[], line: number): number => between(anchors, 'line', 'y', line);
export const lineAt = (anchors: Anchor[], y: number): number => between(anchors, 'y', 'line', y);

/** Where a pane is, as a part of the way: both panes reach their end together. */
export const progress = (top: number, height: number, full: number): number =>
  full > height ? Math.min(1, Math.max(0, top / (full - height))) : 0;
