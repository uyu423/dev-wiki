// RSS 2.0 of the newest posts in one language.
import { LOCALES, type Lang } from '../i18n/langs.ts';
import { SITE_TITLE, UI } from '../i18n/ui.ts';
import { absolute, getIndex, summaryOf } from './content.ts';
import { escapeXml } from './seo.ts';
import { feedPath, homePath, postPath } from './urls.ts';

const SIZE = 30;

export async function feed(lang: Lang): Promise<Response> {
  const posts = (await getIndex()).posts(lang).slice(0, SIZE);
  const element = (name: string, text: string) => `<${name}>${escapeXml(text)}</${name}>`;
  const items = await Promise.all(
    posts.map(async (post) => {
      const url = absolute(postPath(lang, post.path));
      return [
        '<item>',
        element('title', post.title),
        element('link', url),
        element('guid', url),
        element('pubDate', post.createdAt.toUTCString()),
        element('description', await summaryOf(post)),
        '</item>',
      ].join('');
    }),
  );
  const channel = [
    element('title', lang === 'ko' ? SITE_TITLE : `${UI[lang].siteName} (${LOCALES[lang]})`),
    element('link', absolute(homePath(lang))),
    element('description', SITE_TITLE),
    element('language', LOCALES[lang]),
    `<atom:link href="${escapeXml(absolute(feedPath(lang)))}" rel="self" type="application/rss+xml"/>`,
  ];
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n<channel>${channel.join('')}\n${items.join('\n')}\n</channel>\n</rss>\n`,
    { headers: { 'Content-Type': 'application/rss+xml' } },
  );
}
