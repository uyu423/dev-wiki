// What the rules for posts found, in Korean. Their own messages are for the command line and name its commands.
import type { Finding } from '../../server/api.ts';
import { LANG_NAMES } from '../../../../src/i18n/langs.ts';

const inQuotes = (message: string): string => /"([^"]+)"/.exec(message)?.[1] ?? '';

const WORDS: Record<string, (message: string) => string> = {
  'broken-link': (message) => {
    const address = /link (\S+):/.exec(message)?.[1];
    const near = /(\/[a-z]{2}\/\S+?)[.,?]?$/.exec(message.split('Fix:')[1] ?? '')?.[1];
    if (/leads to a draft/.test(message)) return `${address} 주소의 글은 아직 공개되지 않았습니다. 링크를 빼세요.`;
    return `${address ?? '링크'} 주소에 글이 없습니다.${near ? ` 비슷한 주소: ${near}` : ''}`;
  },
  'missing-image': (message) => `${/image (\S+):/.exec(message)?.[1] ?? ''} 이미지가 없습니다. 이미지를 다시 넣으세요.`,
  'broken-anchor': (message) => {
    const near = /use (#\S+)/.exec(message)?.[1];
    return `"${inQuotes(message)}" 제목이 그 글에 없습니다.${near ? ` 비슷한 제목: ${near}` : ''}`;
  },
  'link-language': (message) => `같은 언어로 쓴 글이 있는데 다른 언어의 글에 링크했습니다. ${/Fix: (\S+)/.exec(message)?.[1] ?? ''}`,
  'image-alt': () => '이미지의 대체 텍스트가 비었거나 내용을 알 수 없습니다. 이미지가 보여 주는 것을 쓰세요.',
  'image-size': () => '이미지가 500KB를 넘습니다. 줄여서 다시 넣으세요.',
  'image-name': () => '이미지 이름은 영어 소문자, 숫자, -로 쓰세요.',
  'category-name': (message) => `분류 "${inQuotes(message)}"의 이름이 정해지지 않아 주소가 그대로 보입니다. src/data/categories.ts에 이름을 더해야 합니다.`,
  frontmatter: () => '제목, 부제목, 태그를 저장할 수 없는 모양입니다. 따옴표나 특수 문자를 확인하세요.',
  place: () => '이 경로에는 글을 둘 수 없습니다.',
  date: () => '날짜가 미래입니다.',
  'created-changed': () => '게시된 글의 만든 날짜가 바뀌었습니다.',
  'updated-missing': () => '본문은 바뀌었는데 수정한 날짜가 그대로입니다.',
  length: (message) => `${message.startsWith('title') ? '제목' : '부제목'}의 길이가 알맞지 않습니다.`,
  'similar-tag': (message) => {
    const [own, other] = [...message.matchAll(/"([^"]+)"/g)].map(([, tag]) => tag);
    return `비슷한 태그가 이미 있습니다. 쓴 태그: ${own}, 있는 태그: ${other}`;
  },
  h1: () => '본문에 # 제목이 있습니다. ##부터 쓰세요.',
  'wiki-syntax': () => '예전 위키의 문법이라 글자 그대로 보입니다.',
  'code-fence': () => '코드 블록이 닫히지 않았습니다. 끝에 ```를 넣으세요.',
  'code-language': () => '코드 블록에 언어가 없습니다. ```sh처럼 쓰고 없으면 ```text로 쓰세요.',
  mermaid: () => '도표의 mermaid 문법이 틀렸습니다.',
  'first-mention': (message) => `처음 나오는 곳에 링크를 거세요: "${inQuotes(message)}"`,
  secret: () => '비밀번호나 토큰처럼 보이는 글이 있습니다.',
  internal: () => '회사나 내부망의 주소처럼 보이는 글이 있습니다.',
  'private-ip': () => '내부망의 IP 주소가 있습니다.',
};
export const describeFinding = ({ rule, message }: Finding): string => WORDS[rule]?.(message) ?? message;

export const whereOf = ({ lang, path, bodyLine }: Finding): string => {
  if (!lang) return path;
  return bodyLine ? `${LANG_NAMES[lang]} 본문 ${bodyLine}행` : `${LANG_NAMES[lang]} 글 정보`;
};
