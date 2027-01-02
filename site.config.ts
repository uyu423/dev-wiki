// The only place that knows where the site lives. Everything else derives from it.
export interface SiteConfig {
  /** Origin without a trailing slash, e.g. `https://uyu423.github.io` */
  origin: string;
  /** Path prefix without a trailing slash: `/dev-wiki`, or `` at the root of a domain */
  base: string;
  /** Only the real domain may be indexed. Every other host is a preview. */
  isProduction: boolean;
}

/** Where readers find the posts, whatever address a local build uses */
export const LIVE_SITE_URL = 'https://wiki.yowu.dev';

export const DEFAULT_SITE_URL = 'https://uyu423.github.io/dev-wiki';

export function parseSiteUrl(raw: string | undefined): SiteConfig {
  // An unset repository variable reaches the build as an empty string.
  const url = new URL(raw?.trim() || DEFAULT_SITE_URL);
  return {
    origin: url.origin,
    base: url.pathname.replace(/\/+$/, ''),
    isProduction: url.hostname === 'wiki.yowu.dev',
  };
}

export const siteConfig = parseSiteUrl(process.env.SITE_URL);
