import { siteConfig } from '../../site.config.ts';

// A preview is open to crawlers on purpose: a blocked page could not show its `noindex`.
export const GET = () =>
  new Response(
    siteConfig.isProduction
      ? 'User-agent: *\nAllow: /\n'
      : '# Preview. Every page carries noindex.\nUser-agent: *\nDisallow:\n',
    { headers: { 'Content-Type': 'text/plain' } },
  );
