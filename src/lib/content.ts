import { getCollection } from 'astro:content';
import { siteConfig } from '../../site.config.ts';
import { parseEntryPath, SiteIndex } from './site-index.ts';
import { withBase } from './urls.ts';

let cached: Promise<SiteIndex> | undefined;

async function load(): Promise<SiteIndex> {
  const entries = await getCollection('posts', ({ data }) => !data.draft);
  return new SiteIndex(entries.map(({ id, data }) => ({ ...parseEntryPath(id), ...data })));
}

/** All published posts. Kept for the whole build, read again on every request in development. */
export function getIndex(): Promise<SiteIndex> {
  if (import.meta.env.DEV) return load();
  return (cached ??= load());
}

/** Site path -> address for a link on a page */
export const href = (path: string): string => withBase(path, siteConfig.base);

/** Site path -> full address, for canonical, hreflang and Open Graph */
export const absolute = (path: string): string => siteConfig.origin + href(path);
