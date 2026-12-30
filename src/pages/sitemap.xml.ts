// Canonical pages that answer 200: home pages, categories and posts. Tag pages and page 2 are left out.
// Search Console knows this exact address.
import { DEFAULT_LANG, LANGS, type Lang } from '../i18n/langs.ts';
import { absolute, getIndex } from '../lib/content.ts';
import { escapeXml, listVersions, postVersions, type Version } from '../lib/seo.ts';
import { categoryPath, homePath, postPath } from '../lib/urls.ts';

interface Url {
  path: string;
  versions: Version[];
  lastmod?: Date;
}

function urlElement({ path, versions, lastmod }: Url): string {
  const fallback = versions.find((v) => v.lang === DEFAULT_LANG) ?? versions[0];
  const alternate = (lang: Lang | 'x-default', to: string) =>
    `<xhtml:link rel="alternate" hreflang="${lang}" href="${escapeXml(absolute(to))}"/>`;
  const alternates =
    versions.length > 1 && fallback
      ? versions.map((v) => alternate(v.lang, v.path)).join('') + alternate('x-default', fallback.path)
      : '';
  const changed = lastmod ? `<lastmod>${lastmod.toISOString()}</lastmod>` : '';
  return `<url><loc>${escapeXml(absolute(path))}</loc>${changed}${alternates}</url>`;
}

export const GET = async () => {
  const index = await getIndex();
  const urls: Url[] = LANGS.flatMap((lang) => [
    { path: homePath(lang), versions: listVersions(index, lang) },
    ...index
      .folders(lang)
      .filter((folder) => !index.post(lang, folder))
      .map((folder) => ({ path: categoryPath(lang, folder), versions: listVersions(index, lang, { folder }) })),
    ...index.posts(lang).map((post) => ({
      path: postPath(lang, post.path),
      versions: postVersions(index, post.path),
      lastmod: post.updatedAt,
    })),
  ]);
  if (urls.length > 50_000) throw new Error(`sitemap.xml holds 50,000 addresses at most, not ${urls.length}`);
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.map(urlElement).join('\n')}\n</urlset>\n`,
    { headers: { 'Content-Type': 'application/xml' } },
  );
};
