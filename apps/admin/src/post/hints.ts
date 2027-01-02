// What the form says about its fields. The rules are those of docs/WRITING.md.
import { lengthLimits } from '../../../../scripts/authoring/text-rules.ts';
import { ancestry, folderOf } from '../../../../src/lib/site-index.ts';
import type { KnownPost } from '../wiki-data.ts';
import type { Meta } from './post-file.ts';

export interface Hint {
  text: string;
  isWarning: boolean;
}

const length = (text: string): number => [...text].length;
const good = (text: string): Hint => ({ text, isWarning: false });
const warn = (text: string): Hint => ({ text, isWarning: true });

export function titleHint({ title, lang }: Meta): Hint {
  const max = lengthLimits(lang).title;
  const size = length(title);
  if (size > max) return warn(`${size}/${max}자. ${size - max}자 줄이세요`);
  if (/\p{Extended_Pictographic}/u.test(title.replace(/[©®™]/g, ''))) return warn('이모지를 빼세요');
  return good(`${size}/${max}자`);
}

export function descriptionHint({ description, lang }: Meta): Hint {
  const [low, high] = lengthLimits(lang).description;
  const size = length(description);
  const range = `${size}자, 알맞은 길이 ${low}~${high}자`;
  return size > 0 && (size < low || size > high) ? warn(range) : good(range);
}

export const splitTags = (text: string): string[] => [...new Set(text.split(/[,\s]+/).map((tag) => tag.replace(/^#/, '')).filter(Boolean))];

export function tagsHint({ tags }: Meta, known: Record<string, number>): Hint {
  const bad = tags.find((tag) => tag !== tag.toLowerCase() || tag.includes('/'));
  if (bad) return warn(`"${bad}"는 소문자와 -로 쓰세요`);
  const fresh = tags.filter((tag) => !(tag in known));
  const count = `${tags.length}개, 알맞은 수 3~6개`;
  const text = fresh.length ? `${count}. 새 태그: ${fresh.join(', ')}` : count;
  return tags.length > 0 && (tags.length < 3 || tags.length > 6) ? warn(text) : good(text);
}

export function pathHint({ path, lang }: Meta, posts: KnownPost[]): Hint {
  if (!path) return good('분류/이름. 예: dev/Git/git-rebase');
  if (/[\s#?%\\:*"<>|]/.test(path) || path.split('/').some((part) => !part || part.startsWith('.') || part.endsWith('.'))) {
    return warn('빈칸과 # ? % \\ : * " < > | 는 쓸 수 없고 /로 끝나지 않아야 합니다');
  }
  if (posts.some((post) => post.lang === lang && post.path === path)) return good('이미 있는 글입니다');
  const folders = new Map(posts.flatMap((post) => ancestry(folderOf(post.path))).map((folder) => [folder.toLowerCase(), folder]));
  const folder = folderOf(path);
  if (!folder) return warn('분류 폴더를 앞에 쓰세요. 예: dev/Git/');
  const spelled = folders.get(folder.toLowerCase());
  if (spelled && spelled !== folder) return warn(`폴더 이름은 ${spelled}입니다`);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path.slice(folder.length + 1))) return warn('파일 이름은 영어 소문자, 숫자, -로 쓰세요');
  return good(spelled ? '쓸 수 있는 경로입니다' : `새 분류입니다: ${folder}`);
}
