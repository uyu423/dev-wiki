// The page inside the frame: the styles and the markup of a post page of the wiki, see src/components/PostPage.astro.
import base from '../../../../src/styles/base.css?inline';
import categories from '../../../../src/styles/categories.css?inline';
import layout from '../../../../src/styles/layout.css?inline';
import list from '../../../../src/styles/list.css?inline';
import markdown from '../../../../src/styles/markdown.css?inline';
import narrow from '../../../../src/styles/narrow.css?inline';
import post from '../../../../src/styles/post.css?inline';
import profile from '../../../../src/styles/profile.css?inline';
import tokens from '../../../../src/styles/tokens.css?inline';

// In the order of src/layouts/Base.astro. The code font is not here: its files come with the others, see frame/fonts.ts.
const WIKI = [base, tokens, layout, categories, list, post, markdown, profile, narrow];

// There is no list of contents, so its column goes.
const OWN = `
.post .grid{--side:0px;--gap:0px}
.band{padding-top:10px}
.read{padding-bottom:80px}
.path a,.tags a{cursor:default}
`;

/** `crypto.randomUUID` needs HTTPS, `getRandomValues` does not. */
const newNonce = (): string => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));

export function frameDocument(script: string): string {
  const nonce = newNonce();
  const policy = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    "style-src 'unsafe-inline'",
    'img-src http: https: data: blob:',
    'media-src http: https:',
    'frame-src https:',
    "base-uri 'none'",
    "form-action 'none'",
  ].join(';');
  return `<!doctype html>
<html lang="ko" data-theme="light">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>미리보기</title>
<style id="_fallbacks"></style>
<style>${[...WIKI, OWN].join('\n')}</style>
<script src="${script}" nonce="${nonce}" defer></script>
</head>
<body class="post">
<div class="band"><div class="wrap"><div class="grid board"><header class="c3">
<nav class="path" aria-label="위치"><ol class="plain"></ol></nav>
<h1></h1>
<p class="sub"></p>
<ul class="plain tags" aria-label="태그"></ul>
</header></div></div></div>
<main class="wrap"><div class="grid read"><div class="c3 col"><article class="md" id="_content"></article></div></div></main>
</body>
</html>`;
}
