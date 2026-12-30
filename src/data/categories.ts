import type { Lang } from '../i18n/langs.ts';

// Top-level categories in display order. Colours are in src/styles/tokens.css, one line per id.
export const TOP_CATEGORIES = ['dev', 'tips', 'book', 'cooking', 'notes', 'reading', 'research', 'study'];

/** One name for all languages (products), or one for each. Korean and English are always there. */
type Name = string | ({ ko: string; en: string } & Partial<Record<Lang, string>>);

// Display names by folder path. Names of products that are written like their folder (`Kotlin`) need no entry.
// The name of a book or a course is short here; the full title belongs to its post.
const NAMES: Record<string, Name> = {
  dev: 'Dev',
  tips: 'Tips',
  book: 'Book',
  cooking: 'Cooking',
  notes: 'Notes',
  reading: 'Reading',
  research: 'Research',
  study: 'Study',

  'dev/ai-agent': 'AI Agent',
  'dev/ai-agent/claude-agent-guide': { ko: 'Claude Agent 가이드', en: 'Claude Agent guide' },
  'dev/ai-agent/claude-code-agent-factory': { ko: 'Claude Code 에이전트 공장', en: 'Claude Code agent factory' },
  'dev/ai-agent/Claude-Code-완전-가이드': { ko: 'Claude Code 완전 가이드', en: 'Claude Code complete guide' },
  'dev/ai-agent/multilingual-domain-rag-methodology': {
    ko: '다국어 도메인 RAG',
    en: 'Multilingual domain RAG',
    ja: '多言語ドメインRAG',
    zh: '多语言领域 RAG',
    es: 'RAG multilingüe',
  },
  'dev/ai-agent/papers': { ko: '논문', en: 'Papers' },
  'dev/ai-agent/papers/arxiv-2602-12953-human-tool': { ko: 'Human Tool 논문', en: 'Human Tool paper' },
  'dev/Etc': { ko: '기타', en: 'Other' },
  'dev/github-actions': 'GitHub Actions',
  'dev/http': 'HTTP',
  'dev/MacOS': 'macOS',
  'dev/Mockito/Spring-Boot-Mockito-Series': 'Spring Boot + Mockito',
  'dev/Nodejs': 'Node.js',
  'dev/Nodejs/naver-line-works-saml-sso': 'NAVER WORKS SAML SSO',
  'dev/npm': 'npm',
  'dev/Summary': { ko: '세미나 요약', en: 'Talk notes' },
  'dev/VsCode': 'VS Code',
  'dev/Wiki-js': 'Wiki.js',

  'study/digging-deep-into-jvm': { ko: 'JVM 밑바닥까지 파헤치기', en: 'Digging deep into the JVM' },
  'study/etc': { ko: '기타', en: 'Other' },
  'study/inflearn-java-advanced-1-kyh': { ko: '김영한의 실전 자바 고급 1편', en: 'Advanced Java 1 (Kim Young-han)' },
  'study/Kotlin-coroutine-in-2-hours': { ko: '2시간으로 끝내는 코틀린 코루틴', en: 'Kotlin coroutines in 2 hours' },
  'study/kotlin-in-action': { ko: '코틀린 인 액션', en: 'Kotlin in Action' },
};

const ownName = (folder: string): string => folder.slice(folder.lastIndexOf('/') + 1);

export function categoryName(folder: string, lang: Lang): string {
  const name = NAMES[folder];
  if (name === undefined) return ownName(folder);
  return typeof name === 'string' ? name : (name[lang] ?? name.en);
}

/** `Dev / MongoDB` for a list of folders */
export const categoryNames = (folders: string[], lang: Lang): string => folders.map((f) => categoryName(f, lang)).join(' / ');

/** True if readers of `lang` would see a part of an address instead of a name, or a name in another language. */
export function lacksName(folder: string, lang: Lang): boolean {
  const name = NAMES[folder];
  if (name === undefined) return /^[^A-Z]|-/.test(ownName(folder));
  return typeof name !== 'string' && name[lang] === undefined;
}

/** Room that a name needs, counted in Latin letters: Korean, Chinese and Japanese ones are nearly twice as wide. */
export const nameWidth = (name: string): number =>
  [...name].reduce((sum, c) => sum + (/[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(c) ? 1.7 : 1), 0);
