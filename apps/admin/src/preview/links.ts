import { LIVE_SITE_URL } from '../../../../site.config.ts';

/** Where a link of the post may lead: web addresses and mail, and pages of the wiki on its real address */
export function linkTarget(href: string): string | undefined {
  try {
    const url = new URL(href, `${LIVE_SITE_URL}/`);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}
