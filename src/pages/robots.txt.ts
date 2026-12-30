import { siteConfig } from '../../site.config.ts';
import { absolute } from '../lib/content.ts';

// The markdown copies of the posts are for AI readers. GitHub Pages cannot mark them `noindex`, so the
// crawlers of search engines are kept away from them. A bot with its own group ignores the `*` group.
const PRODUCTION = () => `User-agent: Googlebot
User-agent: Bingbot
User-agent: Yeti
Disallow: /*.md$

User-agent: *
Allow: /

Sitemap: ${absolute('/sitemap.xml')}
`;

// A preview is open to crawlers on purpose: a blocked page could not show its `noindex`.
const PREVIEW = '# Preview. Every page carries noindex.\nUser-agent: *\nDisallow:\n';

export const GET = () =>
  new Response(siteConfig.isProduction ? PRODUCTION() : PREVIEW, { headers: { 'Content-Type': 'text/plain' } });
