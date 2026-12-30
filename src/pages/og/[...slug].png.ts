// One share picture for each post, and one for the other pages of each language.
import path from 'node:path';
import type { APIRoute } from 'astro';
import { siteConfig } from '../../../site.config.ts';
import { categoryName } from '../../data/categories.ts';
import { LANGS } from '../../i18n/langs.ts';
import { UI } from '../../i18n/ui.ts';
import { getIndex } from '../../lib/content.ts';
import { drawPicture, type Picture } from '../../lib/og.ts';
import { ancestry, folderOf } from '../../lib/site-index.ts';

// The address of the real site, also on a preview: the picture says where the post lives.
const host = siteConfig.isProduction ? new URL(siteConfig.origin).host : 'wiki.yowu.dev';
const cacheDir = path.resolve(process.env.CACHE_DIR || './node_modules/.astro', 'og');

export async function getStaticPaths() {
  const index = await getIndex();
  return LANGS.flatMap((lang) => {
    const { siteName } = UI[lang];
    const site: Picture = { lang, title: siteName, place: '', category: 'dev', siteName, host };
    return [
      { params: { slug: lang }, props: { picture: site } },
      ...index.posts(lang).map((post) => {
        const folder = folderOf(post.path);
        const picture: Picture = {
          lang,
          title: post.title,
          place: ancestry(folder).map(categoryName).join(' / '),
          category: folder.split('/')[0] ?? '',
          siteName,
          host,
        };
        return { params: { slug: `${lang}/${post.path}` }, props: { picture } };
      }),
    ];
  });
}

export const GET: APIRoute = async ({ props }) =>
  new Response(new Uint8Array(await drawPicture(props.picture as Picture, cacheDir)), {
    headers: { 'Content-Type': 'image/png' },
  });
