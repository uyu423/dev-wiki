import { DEFAULT_LANG } from '../i18n/langs.ts';
import { feed } from '../lib/feed.ts';

export const GET = () => feed(DEFAULT_LANG);
