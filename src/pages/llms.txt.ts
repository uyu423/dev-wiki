import { DEFAULT_LANG } from '../i18n/langs.ts';
import { llms } from '../lib/llms.ts';

export const GET = () => llms(DEFAULT_LANG);
