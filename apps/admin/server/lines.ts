/** Above this many comparisons everything between the first and the last change counts as changed. */
const MAX_CELLS = 16_000_000;

/** Numbers of the lines in `after` that are not from `before`, as `git diff` would mark them */
export function changedLines(before: string, after: string): Set<number> {
  const a = before.split('\n');
  const b = after.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const rows = a.length - start - end;
  const width = b.length - start - end;
  const changed = new Set<number>();
  if (rows * width > MAX_CELLS) {
    for (let j = 0; j < width; j++) changed.add(start + j + 1);
    return changed;
  }
  // The longest common part, from the end. `common[i * (width + 1) + j]` is its length below line i and j.
  const common = new Uint16Array((rows + 1) * (width + 1));
  const at = (i: number, j: number): number => common[i * (width + 1) + j]!;
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = width - 1; j >= 0; j--) {
      common[i * (width + 1) + j] = a[start + i] === b[start + j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  for (let i = 0, j = 0; j < width; ) {
    if (i < rows && a[start + i] === b[start + j]) {
      i++;
      j++;
    } else if (i < rows && at(i + 1, j) >= at(i, j + 1)) i++;
    else changed.add(start + ++j);
  }
  return changed;
}
