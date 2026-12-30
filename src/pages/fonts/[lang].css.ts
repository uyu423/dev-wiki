import type { APIRoute } from 'astro';
import { isLang, LANGS } from '../../i18n/langs.ts';
import { href } from '../../lib/content.ts';
import { fontCss } from '../../lib/fonts.ts';

export const getStaticPaths = () => LANGS.map((lang) => ({ params: { lang } }));

export const GET: APIRoute = async ({ params }) => {
  const lang = params.lang ?? '';
  if (!isLang(lang)) return new Response(null, { status: 404 });
  return new Response(await fontCss(lang, href('/fonts/files')), { headers: { 'Content-Type': 'text/css' } });
};
