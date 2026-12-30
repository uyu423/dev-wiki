import { LOCALES, type Lang } from '../i18n/langs.ts';

// The frontmatter is UTC, the author writes in Korea. A post from 05:00 in Seoul must not show
// the day before, and the day must not depend on the machine that builds the site.
const TIME_ZONE = 'Asia/Seoul';

const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, dateStyle: 'short' });
const formats = new Map<Lang, Intl.DateTimeFormat>();

export function formatDate(date: Date, lang: Lang): string {
  let format = formats.get(lang);
  if (!format) {
    format = new Intl.DateTimeFormat(LOCALES[lang], { dateStyle: 'long', timeZone: TIME_ZONE });
    formats.set(lang, format);
  }
  return format.format(date);
}

export const isLaterDay = (later: Date, earlier: Date): boolean =>
  later > earlier && dayKey.format(later) !== dayKey.format(earlier);
