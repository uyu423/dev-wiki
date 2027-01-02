// A post is not trusted: nothing in it may run, reach the editor, or lead the preview away.
import assert from 'node:assert/strict';
import { draftOf, previewOf, textOf, wait } from './browser.ts';
import type { Tests } from './run.ts';

const RUN = "window.ran=1;try{top.hacked=1}catch(e){};parent.postMessage('hacked','*')";
const HOSTILE = `첫 문단

<script>${RUN}</script>

<img src="/files/none.png" onerror="${RUN}">

<svg onload="${RUN}"><script>${RUN}</script><a xlink:href="javascript:${RUN}"><text id="svg-link" y="20">svg</text></a></svg>

<details open ontoggle="${RUN}"><summary>a</summary>b</details>

<input autofocus onfocus="${RUN}">

<iframe src="javascript:${RUN}"></iframe>
<iframe srcdoc="<script>parent.ran=1;${RUN}</script><img src=x onerror='parent.ran=1'>"></iframe>

<object data="https://evil.test/object"></object>
<embed src="https://evil.test/embed">
<link rel="stylesheet" href="https://evil.test/link.css">
<style>@import url("https://evil.test/import.css"); @font-face{font-family:x;src:url("https://evil.test/font.woff2")} .band{font-family:x}</style>
<base href="https://evil.test/">
<meta http-equiv="refresh" content="0;url=https://evil.test/refresh">

<form action="https://evil.test/form" method="get"><button id="send">보내기</button></form>

<a id="html-link" href="javascript:${RUN}">html</a> <a id="top-link" target="_top" href="java&#10;script:${RUN}">top</a>

[markdown](javascript:window.ran=1)

마지막 문단
`;

export const securityTests: Tests = {
  async 'nothing in a post runs or reaches the editor'(open) {
    const { page, requests, problems } = await open({ before: draftOf(HOSTILE) });
    await page.evaluate(() => addEventListener('message', (event) => void (event.data === 'hacked' && ((window as unknown as { heard: number }).heard = 1))));
    const address = page.url();
    const frame = await previewOf(page);
    await frame.waitForFunction(() => document.querySelector('#_content')!.textContent!.includes('마지막 문단'));
    await wait(700);
    // By hand of the reader, each link and the button of the form
    for (const selector of ['#html-link', '#top-link', '#svg-link', '#send', 'p:last-of-type', '#_content a[href^="javascript"]']) {
      await frame.$eval(selector, (e) => e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
    }
    await wait(300);
    const marks = () => ({ ran: 'ran' in window, hacked: 'hacked' in window, heard: 'heard' in window });
    assert.deepEqual(await page.evaluate(marks), { ran: false, hacked: false, heard: false });
    assert.equal((await frame.evaluate(marks)).ran, false);
    // A frame whose javascript: address was stopped never gets a page, and no address either.
    const inner = frame.childFrames().filter((child) => child.url());
    assert.equal(inner.length, 1);
    for (const child of inner) assert.equal((await child.evaluate(marks)).ran, false);
    assert.equal(page.url(), address);
    assert.equal((await page.browserContext().pages()).length, 1, 'a window was opened');
    assert.deepEqual(requests.filter((url) => url.includes('evil.test')), []);
    assert.equal(await frame.$$eval('#_content script, #_content meta, #_content base, #_content link, #_content object, #_content embed', (e) => e.length), 0);
    assert.equal(await textOf(page), HOSTILE, 'the post itself stays as written');
    // Chrome reports what the policy stopped, and the picture that does not exist. That is how it should be.
    for (const start of ['Running the JavaScript URL violates', 'Executing inline event handler violates', 'Executing inline script violates', 'Blocked form submission']) {
      assert.ok(problems.some((text) => text.startsWith(start)), `not stopped: ${start}\n${problems.join('\n')}`);
    }
    problems.length = 0;
  },
  async 'the frame has no way to the page and the storage of the editor'(open) {
    const { page, problems } = await open({ before: draftOf('글') });
    const frame = await previewOf(page);
    assert.equal(await page.$eval('.frame iframe', (e) => e.getAttribute('sandbox')), 'allow-scripts');
    const reached = await frame.evaluate(() => {
      const names: string[] = [];
      const attempt = (name: string, run: () => unknown): void => {
        try {
          run();
          names.push(name);
        } catch {
          // as it should be
        }
      };
      attempt('document', () => parent.document.title);
      attempt('localStorage', () => localStorage.length);
      attempt('cookie', () => document.cookie);
      attempt('indexedDB', () => indexedDB.open('wiki-editor'));
      attempt('navigate', () => (top!.location.href = 'https://evil.test/'));
      return { names, origin: self.origin };
    });
    assert.deepEqual(reached, { names: [], origin: 'null' });
    const isBlocked = await frame.evaluate((url) => fetch(url).then(() => false, () => true), new URL('wiki.json', page.url()).href);
    assert.equal(isBlocked, true, 'the frame could load something');
    problems.length = 0;
  },
  async 'a script added to the frame needs the nonce, which is new each time'(open) {
    const nonces: string[] = [];
    for (let i = 0; i < 2; i++) {
      const { page, problems } = await open({ before: draftOf('글') });
      const frame = await previewOf(page);
      nonces.push(/nonce-([^']+)/.exec(await frame.$eval('meta[http-equiv]', (e) => e.getAttribute('content') ?? ''))?.[1] ?? '');
      const ran = await frame.evaluate(() => {
        for (const html of ['<img src=x onerror="window.ran=1">', '<iframe srcdoc="<script>parent.ran=1</script>"></iframe>']) document.body.insertAdjacentHTML('beforeend', html);
        document.body.append(Object.assign(document.createElement('script'), { textContent: 'window.ran=1' }));
        return new Promise((done) => setTimeout(() => done('ran' in window), 300));
      });
      assert.equal(ran, false);
      problems.length = 0;
    }
    assert.ok(nonces[0]!.length >= 20 && nonces[0] !== nonces[1], nonces.join(' '));
  },
  async 'a frame that was led away is opened again'(open) {
    const { page, problems } = await open({ before: draftOf('남는 글') });
    const frame = await previewOf(page);
    await frame.evaluate(() => void (location.href = 'about:blank'));
    await page.waitForFunction(() => document.querySelectorAll('.frame iframe').length === 1);
    await wait(400);
    const again = await previewOf(page);
    await again.waitForFunction(() => document.querySelector('#_content')?.textContent?.includes('남는 글'));
    problems.length = 0;
  },
  async 'links of the post open in a new window without a way back'(open) {
    const { page } = await open({ before: `${draftOf('[밖](https://x.test/a) [안](/ko/dev/Git)')};window.open=(...args)=>{(window.opened??=[]).push(args)}` });
    const frame = await previewOf(page);
    await frame.waitForSelector('#_content a');
    for (const link of await frame.$$('#_content a')) await link.click();
    await wait(100);
    const opened = await page.evaluate(() => (window as unknown as { opened: string[][] }).opened);
    assert.equal(opened[0]?.[0], 'https://x.test/a');
    assert.match(opened[1]?.[0] ?? '', /^https:\/\/.+\/ko\/dev\/Git$/);
    for (const [, target, features] of opened) assert.deepEqual([target, features], ['_blank', 'noopener,noreferrer']);
  },
};
