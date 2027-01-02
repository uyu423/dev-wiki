// The only page for somebody who is not logged in. No script and no other file, so nothing else has to be open.
export type LoginNote = 'other' | 'denied' | 'failed' | 'github' | 'ended';

const NOTES: Record<LoginNote, string> = {
  other: '지금 GitHub에 로그인한 계정은 이 어드민을 쓸 수 없습니다.',
  denied: 'GitHub에서 로그인을 취소했습니다.',
  failed: '로그인을 마치지 못했습니다. 다시 로그인해 주세요.',
  github: 'GitHub에 연결하지 못했습니다. 잠시 뒤에 다시 로그인해 주세요.',
  ended: '로그아웃했습니다.',
};
export const isNote = (value: string | null): value is LoginNote => value !== null && Object.hasOwn(NOTES, value);

const escape = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** `account` is the GitHub name of a visitor who is not the owner. */
export function loginPage(note?: LoginNote, account?: string): string {
  const text = account ? `지금 GitHub에는 ${account} 계정으로 로그인돼 있습니다. 이 어드민은 위키 주인만 쓸 수 있습니다.` : note && NOTES[note];
  const isOther = note === 'other';
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>로그인 | 요우데브위키 어드민</title>
<style>
:root{color-scheme:light dark}
body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.6 system-ui,sans-serif;background:light-dark(#fff,#16181d);color:light-dark(#1c1e21,#e8eaed)}
main{max-width:360px;padding:24px;text-align:center}
h1{font-size:22px;margin:0 0 8px}
p{margin:0 0 20px}
.note{padding:12px 16px;border:1px solid;border-radius:8px;text-align:left}
a{display:block;padding:12px 20px;border-radius:8px;background:light-dark(#1c1e21,#e8eaed);color:light-dark(#fff,#16181d);font-weight:600;text-decoration:none}
a:focus-visible{outline:3px solid #4c8dff;outline-offset:3px}
</style>
</head>
<body>
<main>
<h1>요우데브위키 어드민</h1>
<p>위키 주인만 쓰는 곳입니다.</p>
${text ? `<p class="note" role="alert">${escape(text)}</p>\n` : ''}<a href="/auth/login${isOther ? '?other' : ''}">${isOther ? '다른 GitHub 계정으로 로그인' : 'GitHub으로 로그인'}</a>
</main>
</body>
</html>
`;
}
