// llms.txt, https://llmstxt.org: what the site is, and where the text of each post is.
import { categoryName, categoryNames } from '../data/categories.ts';
import { DEFAULT_LANG, LANG_NAMES, LANGS, type Lang } from '../i18n/langs.ts';
import { SITE_TITLE, UI } from '../i18n/ui.ts';
import { absolute, getIndex } from './content.ts';
import { ancestry, folderOf, inFolder } from './site-index.ts';
import { postPath } from './urls.ts';

export const llmsPath = (lang: Lang): string => (lang === DEFAULT_LANG ? '/llms.txt' : `/${lang}/llms.txt`);

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

export async function llms(lang: Lang): Promise<Response> {
  const index = await getIndex();
  const posts = index.posts(lang);
  // Top categories in their order, then posts that are in none.
  const groups = [...index.subfolders(lang, ''), ''].map((top) => ({
    name: top ? categoryName(top, lang) : UI[lang].allPosts,
    posts: top ? inFolder(posts, top) : posts.filter((p) => !folderOf(p.path) && !index.hasFolder(lang, p.path)),
  }));
  const sections = groups
    .filter((group) => group.posts.length > 0)
    .map((group) => {
      const lines = group.posts.map((post) => {
        const folder = categoryNames(ancestry(folderOf(post.path)).slice(1), lang);
        const title = `${folder ? `${folder}: ` : ''}${post.title}`.replace(/[[\]]/g, '\\$&');
        const subtitle = post.description ? `: ${oneLine(post.description)}` : '';
        return `- [${title}](${absolute(`${postPath(lang, post.path)}.md`)})${subtitle}`;
      });
      return `## ${group.name}\n\n${lines.join('\n')}`;
    });

  const others = LANGS.filter((l) => l !== DEFAULT_LANG && index.posts(l).length > 0).map(
    (l) => `- [${LANG_NAMES[l]}](${absolute(llmsPath(l))})`,
  );
  const about =
    lang === DEFAULT_LANG
      ? [
          '> 개발자 유용우(Yowu Yu)의 위키. 개발, 데이터베이스, AI 에이전트를 다루며 생활 팁과 독서 기록도 있다.',
          '',
          'Personal technical wiki of Yowu Yu, mostly in Korean. Each link below is the markdown of one post.',
          '',
          `## Other languages\n\n${others.join('\n')}`,
        ]
      : [`> ${UI[lang].siteName} (${LANG_NAMES[lang]}). Each link below is the markdown of one post.`, '', `- [${LANG_NAMES[DEFAULT_LANG]}](${absolute(llmsPath(DEFAULT_LANG))})`];

  return new Response(`${[`# ${SITE_TITLE}`, '', ...about, '', sections.join('\n\n')].join('\n')}\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
