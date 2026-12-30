// Addresses that lead elsewhere: from -> to, both site paths as in the address bar, percent-encoded.
// Add a line when a post is removed or moved. `to` must be a page that exists, not another line here.
export const REDIRECTS: Record<string, string> = {
  '/ko': '/',
  '/ko/home': '/',
  // Pages of the old wiki that had no content
  '/ko/projects': '/',
  '/ko/continuous-development': '/',
  '/en/continuous-development': '/en',
  '/en/book': '/en',
};

/** One line for each mistake in the list. `addresses` are all pages of the site. */
export function redirectProblems(redirects: Record<string, string>, addresses: string[]): string[] {
  const pages = new Set(addresses);
  return Object.entries(redirects).flatMap(([from, to]) => {
    const problems: string[] = [];
    // `/` is the Korean home, so `/ko` itself is free to lead there.
    if (pages.has(from)) problems.push(`${from}: a page has this address already`);
    if (to in redirects) problems.push(`${from}: ${to} is a redirect too, which makes chains and loops`);
    else if (!pages.has(to)) problems.push(`${from}: there is no page ${to}`);
    return problems;
  });
}
