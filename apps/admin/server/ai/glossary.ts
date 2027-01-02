// Words and voice of the translations. Each section is translated on its own, so what has to be the same in the whole
// post is written here. The words are those of the translations that are published already.
import type { Lang } from '../../../../src/i18n/langs.ts';

export type Target = Exclude<Lang, 'ko'>;
type Words = Record<Target, string>;

export const SITE_NAME = 'YOWU DEV WIKI';

/** How the writer sounds. The Korean posts are plain statements (`-다`) of one developer. */
export const VOICE: Words = {
  en: 'The writer is one developer and says "I", never "we". Plain, direct sentences; contractions are fine. Headings in sentence case.',
  ja: '文体は「だ・である」調で統一し、「です・ます」は使わない。一人称は必ず「私」。「俺」「僕」「我々」は使わない。',
  zh: '使用简体中文。作者是一名开发者，第一人称一律用“我”，不用“我们”。语气平实。',
  es: 'El autor es un solo desarrollador: primera persona del singular ("yo"), nunca "nosotros". "Wiki" es femenino: la wiki, una wiki, esta wiki. Tono directo.',
};

interface Term extends Words {
  ko: string;
  /** Finds the word in the original when it is not just `ko` */
  find?: RegExp;
  note?: string;
}

const TERMS: Term[] = [
  { ko: '요우데브위키', find: /요우데브위키|요우 데브 위키|YOWU DEV WIKI/, en: SITE_NAME, ja: SITE_NAME, zh: SITE_NAME, es: SITE_NAME, note: 'the name of this site; use it exactly, never translate or invent a name' },
  { ko: '위키', en: 'wiki', ja: 'wiki', zh: 'wiki', es: 'wiki (feminine)' },
  {
    ko: '쓰다', find: /[쓰쓴쓸썼써]/, en: 'use / write', ja: '使う / 書く', zh: '使用 / 写', es: 'usar / escribir',
    note: 'two different verbs in one form: for a tool, feature, server or wiki it means "use"; only for a text it means "write". "위키를 혼자 쓴다" means to be its only user. "쓰는 기능" are features in use, not features that could be used',
  },
  { ko: '글', en: 'post', ja: '記事', zh: '文章', es: 'entrada' },
  { ko: '저장소', en: 'repository', ja: 'リポジトリ', zh: '仓库', es: 'repositorio' },
  { ko: '편집기 / 에디터', find: /편집기|에디터/, en: 'editor', ja: 'エディター', zh: '编辑器', es: 'editor' },
  { ko: '브런치', en: 'Brunch (a Korean writing platform)', ja: 'Brunch', zh: 'Brunch', es: 'Brunch' },
  { ko: '개인 서버', en: 'my own server', ja: '個人サーバー', zh: '个人服务器', es: 'servidor personal' },
  { ko: '정적 사이트', en: 'static site', ja: '静的サイト', zh: '静态站点', es: 'sitio estático' },
  { ko: '배포', en: 'deployment', ja: 'デプロイ', zh: '部署', es: 'despliegue' },
  { ko: '운영 환경', find: /운영 (?:환경|서버|DB|클러스터)/, en: 'production', ja: '本番環境', zh: '生产环境', es: 'producción' },
  { ko: '장애', en: 'outage / incident', ja: '障害', zh: '故障', es: 'incidencia' },
  { ko: '후원', en: 'sponsorship', ja: '支援', zh: '赞助', es: 'patrocinio', note: 'money for an open-source author, not help or financing' },
  { ko: '편', find: /\d\s*편|[한두세네몇] 편/, en: 'posts', ja: '本', zh: '篇', es: 'entradas', note: 'counts posts: "5편" is 5 posts, 5本, 5 篇, 5 entradas; never 編 in Japanese' },
  { ko: '샤드', en: 'shard', ja: 'シャード', zh: '分片', es: 'shard' },
  { ko: '관련 문서', en: 'Related posts', ja: '関連記事', zh: '相关文章', es: 'Entradas relacionadas' },
  { ko: '참고', find: /^#+ 참고/m, en: 'References', ja: '参考', zh: '参考', es: 'Referencias', note: 'as a heading' },
];

/** The words of the list that the post uses, for the instructions of every section */
export const termsFor = (post: string, lang: Target): string =>
  TERMS.filter(({ ko, find }) => (find ? find.test(post) : post.includes(ko)))
    .map((term) => `- ${term.ko} → ${term[lang]}${term.note ? ` (${term.note})` : ''}`)
    .join('\n');

/** Words that break the voice. They ask for a second try, but are no reason to drop the language. */
const WRONG: Record<Target, [RegExp, string][]> = {
  en: [],
  ja: [
    [/俺|僕|ぼく(?=[はがの])|おれ(?=[はがの])/, '一人称は「私」だけを使う'],
    [/[\d一二三四五六七八九十数]編(?![集成])/, '記事は「本」で数える（「編」は使わない）'],
    [/(?:です|ます|ました|でした|ません|ください)[。！？]/, '「だ・である」調にそろえる'],
  ],
  zh: [[/维基(?!百科|媒体)/, '“위키”写作 wiki，不写“维基”']],
  es: [[/(?<!\p{L})(?:el|un|este|ese|aquel|del|al|nuevo|viejo|antiguo|propio|mismo) wiki(?!\.js|\p{L})/u, '"wiki" es femenino: la wiki']],
};

export const voiceProblems = (text: string, lang: Target): string[] => WRONG[lang].filter(([pattern]) => pattern.test(text)).map(([, message]) => message);

/** The name of the site is the one word that must be right. */
export const losesSiteName = (original: string, translation: string): boolean => TERMS[0]!.find!.test(original) && !translation.includes(SITE_NAME);
