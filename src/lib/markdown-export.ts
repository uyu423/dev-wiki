// The markdown of a post for readers that are not browsers: every link works from anywhere.

const FENCE = /^[ \t>]*(`{3,}|~{3,})/;
/** `code`, then the three places of an address: `](…)`, `[label]: …`, and `href="…"` or `src="…"` */
const INLINE = /(`+)[\s\S]*?\1|(\]\(<?|^ {0,3}\[[^\]\n]+\]:[ \t]*<?|\b(?:href|src|poster)=["'])([^\s)>"']+)/gm;

/**
 * @param resolve full address for one as written in the source
 * Code blocks and inline code stay as they are.
 */
export function absoluteLinks(markdown: string, resolve: (address: string) => string): string {
  const out: string[] = [];
  let prose: string[] = [];
  let fence = '';
  const flush = () => {
    if (prose.length === 0) return;
    out.push(
      prose
        .join('\n')
        .replace(INLINE, (all, code: string | undefined, before: string, address: string) =>
          code ? all : before + resolve(address),
        ),
    );
    prose = [];
  };
  for (const line of markdown.split('\n')) {
    const mark = FENCE.exec(line)?.[1];
    if (fence) {
      out.push(line);
      // Closed by the same character, at least as long, with nothing after it
      if (mark && mark.startsWith(fence) && line.trim().endsWith(mark)) fence = '';
    } else if (mark) {
      flush();
      out.push(line);
      fence = mark;
    } else prose.push(line);
  }
  flush();
  return out.join('\n');
}

/** Root-absolute and relative addresses become full ones; the rest stays. */
export function linkResolver(page: string, origin: string, base: string): (address: string) => string {
  return (address) => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(address) || address.startsWith('//')) return address;
    if (address.startsWith('/')) return origin + (address === base || address.startsWith(`${base}/`) ? '' : base) + address;
    return new URL(address, page).href;
  };
}
