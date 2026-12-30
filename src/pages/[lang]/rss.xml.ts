import type { APIRoute } from 'astro';
import { DEFAULT_LANG, LANGS, type Lang } from '../../i18n/langs.ts';
import { feed } from '../../lib/feed.ts';

export const getStaticPaths = () => LANGS.filter((lang) => lang !== DEFAULT_LANG).map((lang) => ({ params: { lang } }));

export const GET: APIRoute = ({ params }) => feed(params.lang as Lang);
