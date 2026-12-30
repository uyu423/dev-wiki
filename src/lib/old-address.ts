// Finds the current address for one that answered 404. Runs in the browser on the 404 page.
import { tagSlug } from './urls.ts';

const LANG =/^(ko|en|ja|zh|es)$/;

const decode = (part: string): string => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};
const fold = (path: string): string => path.split('/').map(decode).join('/').normalize('NFC').toLowerCase();

/**
 * @param pathname  `location.pathname`, with or without the base
 * @param addresses every address of the site, without the base
 * @returns an entry of `addresses`, or undefined
 */
export function findAddress(pathname: string, base: string, addresses: string[]): string | undefined {
  const local = pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname;
  const parts = local
    .replace(/\.html$/, '')
    .split('/')
    .filter(Boolean);

  const candidates: string[][] = [parts];
  const first = parts[0] ?? '';
  // Wiki.js: `/t/<tag>`, addresses without a language, `/home`
  const tag = (part = ''): string => encodeURIComponent(tagSlug(decode(part)));
  if (first === 't') candidates.push(['ko', 'tags', tag(parts[1])]);
  else if (LANG.test(first) && parts[1] === 't') candidates.push([first, 'tags', tag(parts[2])]);
  else if (parts.at(-1) === 'home' && parts.length <= 2) candidates.push(LANG.test(first) ? [first] : []);
  else if (!LANG.test(first)) candidates.push(['ko', ...parts]);

  const known = new Map(addresses.map((a) => [fold(a), a]));
  for (const candidate of candidates) {
    const path = `/${candidate.join('/')}`;
    const hit = known.get(fold(path === '/ko' ? '/' : path));
    if (hit && hit !== local) return hit;
  }
  return undefined;
}
