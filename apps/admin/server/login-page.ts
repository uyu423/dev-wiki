// The only page for somebody who is not logged in. No script and no other file of the admin, so nothing else has to be
// open. Colours are those of src/styles/tokens.css, by the setting of the system: the choice of the editor is not known here.
import { REPOSITORY } from './config.ts';

export type LoginNote = 'other' | 'denied' | 'failed' | 'github' | 'ended' | 'expired';

const NOTES: Record<LoginNote, string> = {
  other: '지금 GitHub에 로그인한 계정은 이 어드민을 쓸 수 없습니다.',
  denied: 'GitHub에서 로그인을 취소했습니다.',
  failed: '로그인을 마치지 못했습니다. 다시 로그인해 주세요.',
  github: 'GitHub에 연결하지 못했습니다. 잠시 뒤에 다시 로그인해 주세요.',
  ended: '로그아웃했습니다.',
  expired: '한동안 쓰지 않았거나 서버가 다시 시작돼 로그인이 끝났습니다.',
};
/** These are no trouble, so they stand there without a warning. */
const CALM: LoginNote[] = ['ended', 'expired'];
export const isNote = (value: string | null): value is LoginNote => value !== null && Object.hasOwn(NOTES, value);

const escape = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const WARNING = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4 2.800 20h18.400zM12 10v4.500M12 17.300v.200"/></svg>';
const MARK =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 2C6.480 2 2 6.580 2 12.250c0 4.530 2.870 8.370 6.840 9.730.500.090.680-.220.680-.490v-1.710c-2.780.620-3.370-1.370-3.370-1.370-.450-1.180-1.110-1.500-1.110-1.500-.910-.640.070-.620.070-.620 1 .070 1.530 1.060 1.530 1.060.890 1.560 2.340 1.110 2.910.850.090-.660.350-1.110.630-1.370-2.220-.260-4.560-1.140-4.560-5.070 0-1.120.390-2.030 1.030-2.750-.100-.260-.450-1.300.100-2.710 0 0 .840-.270 2.750 1.050a9.300 9.300 0 0 1 5 0c1.910-1.320 2.750-1.050 2.750-1.050.550 1.410.200 2.450.100 2.710.640.720 1.030 1.630 1.030 2.750 0 3.940-2.340 4.810-4.570 5.060.360.320.680.940.680 1.900v2.810c0 .270.180.590.690.490A10.140 10.140 0 0 0 22 12.250C22 6.580 17.520 2 12 2z"/></svg>';

/** `account` is the GitHub name of a visitor who is not the owner. */
export function loginPage(note?: LoginNote, account?: string): string {
  const isOther = note === 'other';
  const text = account
    ? `지금 GitHub에는 <b>${escape(account)}</b> 계정으로 로그인돼 있습니다. 이 어드민은 <b>${escape(REPOSITORY.owner)}</b> 계정만 쓸 수 있습니다.`
    : note && escape(NOTES[note]);
  const message = !text ? '<p>위키 주인만 쓰는 곳입니다.</p>' : CALM.includes(note!) ? `<p role="status">${text}</p>` : `<p class="warn" role="alert">${WARNING}<span>${text}</span></p>`;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>로그인 | 요우데브위키 어드민</title>
<link rel="icon" href="/wiki/logo-mark.svg" type="image/svg+xml">
<style>
:root{color-scheme:light dark;--bg:light-dark(oklch(.992 .001 95),oklch(.235 .006 95));--ink:light-dark(oklch(.27 .008 95),oklch(.885 .006 95));--warning:light-dark(oklch(.47 .08 70),oklch(.82 .08 75));--focus:light-dark(oklch(.5 .13 255),oklch(.78 .1 250))}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:24px;font:16px/1.6 'Noto Sans KR','Apple SD Gothic Neo','Malgun Gothic',system-ui,sans-serif;word-break:keep-all;overflow-wrap:anywhere;background:var(--bg);color:var(--ink)}
main{display:grid;justify-items:start;gap:14px;width:min(400px,100%)}
h1{margin:0;font-size:1.5rem;line-height:1.4;letter-spacing:-.02em}
p{margin:0}
.warn{display:flex;gap:8px;color:var(--warning)}
.warn svg{flex:none;margin-top:3px}
a{display:inline-flex;align-items:center;gap:8px;min-height:48px;padding:0 20px;border-radius:4px;background:var(--ink);color:var(--bg);font-weight:600;text-decoration:none}
a:hover{opacity:.9}
a:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
</style>
</head>
<body>
<main>
<img src="/wiki/logo-mark.svg" alt="" width="48" height="48">
<h1>${note === 'expired' ? '다시 로그인해 주세요' : '요우데브위키 어드민'}</h1>
${message}
${note === 'expired' ? '<p>쓰던 글은 이 브라우저에 있습니다.</p>\n' : ''}<a href="/auth/login${isOther ? '?other' : ''}">${MARK}${isOther ? '다른 GitHub 계정으로 로그인' : 'GitHub으로 로그인'}</a>
</main>
</body>
</html>
`;
}
