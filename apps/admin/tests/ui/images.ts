import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Page } from 'puppeteer-core';
import { chord, draftOf, press, previewOf, textOf, wait } from './browser.ts';
import type { Tests } from './run.ts';

/** A JPEG as a phone writes it: big, turned by its EXIF data, with a place in them. Base64 */
const photo = (page: Page, width: number, height: number): Promise<string> =>
  page.evaluate(
    async (w, h) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const context = canvas.getContext('2d')!;
      for (let i = 0; i < 4000; i++) {
        context.fillStyle = `hsl(${(i * 47) % 360} 70% 50%)`;
        context.fillRect((i * 7919) % w, (i * 104729) % h, 90, 60);
      }
      const blob = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!), 'image/jpeg', 0.95));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      // TIFF, big endian, one entry: Orientation = 6, a quarter turn
      const text = (value: string): number[] => [...value].map((c) => c.charCodeAt(0));
      const tiff = [...text('MM'), 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0, ...text('GPS 37.5665 126.9780 SECRET')];
      const body = [...text('Exif'), 0, 0, ...tiff];
      const exif = [0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
      const all = new Uint8Array(bytes.length + exif.length);
      all.set(bytes.subarray(0, 2));
      all.set(exif, 2);
      all.set(bytes.subarray(2), 2 + exif.length);
      let binary = '';
      for (const byte of all) binary += String.fromCharCode(byte);
      return btoa(binary);
    },
    width,
    height,
  );

const give = (page: Page, kind: 'paste' | 'drop', base64: string, names: string[]): Promise<void> =>
  page.evaluate(
    (how, data, all) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const transfer = new DataTransfer();
      for (const name of all) transfer.items.add(new File([bytes], name, { type: 'image/jpeg' }));
      const content = document.querySelector('.cm-content')!;
      const line = [...document.querySelectorAll('.cm-line')].at(-1)!.getBoundingClientRect();
      const options = { bubbles: true, cancelable: true };
      const at = { clientX: line.left + 200, clientY: line.top + 5 };
      content.dispatchEvent(how === 'paste' ? new ClipboardEvent('paste', { ...options, clipboardData: transfer }) : new DragEvent('drop', { ...options, ...at, dataTransfer: transfer }));
    },
    kind,
    base64,
    names,
  );

async function fill(page: Page, name: string, alt: string): Promise<void> {
  await page.waitForSelector('dialog .picture img');
  const [nameInput, altInput] = await page.$$('dialog input');
  await nameInput!.click({ count: 3 });
  await page.keyboard.press('Backspace');
  await nameInput!.type(name);
  await altInput!.type(alt);
  await page.keyboard.press('Enter');
}

const stored = (page: Page) =>
  page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((done) => {
      const request = indexedDB.open('wiki-editor');
      request.onsuccess = () => done(request.result);
    });
    const all = await new Promise<{ address: string; blob: Blob; width: number; height: number }[]>((done) => {
      const request = database.transaction('images').objectStore('images').getAll();
      request.onsuccess = () => done(request.result);
    });
    database.close();
    return Promise.all(
      all.map(async ({ address, blob, width, height }) => {
        const text = new TextDecoder('latin1').decode(await blob.arrayBuffer());
        return { address, type: blob.type, size: blob.size, width, height, isClean: !/Exif|SECRET|GPS/.test(text) };
      }),
    );
  });

export const imageTests: Tests = {
  async 'a pasted photo is asked about, made small and clean, and shown at once'(open) {
    const { page, requests } = await open({ before: draftOf('앞\n\n') });
    const frame = await previewOf(page);
    await page.focus('.cm-content');
    await chord(page, 'Control', 'End');
    await give(page, 'paste', await photo(page, 3000, 2000), ['IMG_0001.jpg']);
    await page.waitForSelector('dialog .picture img');
    assert.equal(await textOf(page), '앞\n\n', 'the text was changed before the answer');
    // Without a name and a description nothing goes in.
    await page.keyboard.press('Enter');
    await wait(100);
    assert.equal(await page.$$eval('dialog .hint.warn', (e) => e.length), 2);
    await fill(page, 'Bad Name', '');
    await wait(100);
    assert.ok(await page.$('dialog'));
    await fill(page, 'city-map', '도시 지도');
    await page.waitForFunction(() => !document.querySelector('dialog'));
    await frame.waitForFunction(() => (document.querySelector('#_content img') as HTMLImageElement | null)?.naturalWidth);
    assert.equal(await textOf(page), '앞\n\n![도시 지도](/files/city-map.webp)');
    const [image] = await stored(page);
    assert.ok(image && image.size <= 500 * 1024 && image.size > 1000, `${image?.size} bytes`);
    assert.deepEqual({ ...image, size: 0 }, { address: '/files/city-map.webp', type: 'image/webp', size: 0, width: 1600, height: 2400, isClean: true });
    assert.deepEqual(await frame.$eval('#_content img', (e) => [e.getAttribute('width'), e.getAttribute('height'), e.getAttribute('alt')]), ['1600', '2400', '도시 지도']);
    assert.deepEqual(requests.filter((url) => url.includes('city-map')), [], 'the picture left the browser');
    await wait(200);
    assert.ok(await page.evaluate(() => document.activeElement?.classList.contains('cm-content')), 'the cursor is not back in the text');

    await page.reload();
    await page.waitForSelector('.cm-content');
    const again = await previewOf(page);
    await again.waitForFunction(() => (document.querySelector('#_content img') as HTMLImageElement | null)?.naturalWidth === 1600);
  },
  async 'dropped files are asked about one after another and go where they were dropped'(open) {
    const { page } = await open({ before: draftOf('첫 줄\n\n끝') });
    await give(page, 'drop', await photo(page, 400, 300), ['one.jpg', 'two.jpg']);
    await page.waitForSelector('dialog .picture img');
    assert.match(await page.$eval('dialog h2', (e) => e.textContent ?? ''), /1 \/ 2/);
    await fill(page, 'one', '하나');
    await page.waitForFunction(() => document.querySelector('dialog h2')?.textContent?.includes('2 / 2'));
    await fill(page, 'one', '둘');
    await wait(100);
    assert.match(await page.$eval('dialog .hint.warn', (e) => e.textContent ?? ''), /이미 있는 이름/);
    await fill(page, 'two', '');
    await page.waitForFunction(() => !document.querySelector('dialog'));
    await wait(200);
    assert.equal(await textOf(page), '첫 줄\n\n끝![하나](/files/one.webp)\n\n![둘](/files/two.webp)');
    assert.deepEqual((await stored(page)).map(({ width, height }) => [width, height]), [[300, 400], [300, 400]]);
  },
  async 'a chosen file goes to the cursor, a file that is no image is told'(open) {
    const { page } = await open({ before: draftOf('가나') });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-editor-'));
    try {
      fs.writeFileSync(path.join(dir, 'chart.jpg'), Buffer.from(await photo(page, 200, 100), 'base64'));
      fs.writeFileSync(path.join(dir, 'broken.png'), 'no image');
      const choose = async (name: string): Promise<void> => {
        const [picker] = await Promise.all([page.waitForFileChooser(), press(page, '이미지')]);
        await picker.accept([path.join(dir, name)]);
      };
      await page.focus('.cm-content');
      await chord(page, 'Control', 'Home');
      await page.keyboard.press('ArrowRight');
      await choose('chart.jpg');
      await page.waitForSelector('dialog .picture img');
      assert.equal(await page.$eval('dialog input', (e) => e.value), 'chart');
      await fill(page, 'chart', '표');
      await page.waitForFunction(() => !document.querySelector('dialog'));
      await wait(200);
      assert.equal(await textOf(page), '가![표](/files/chart.webp)나');
      await choose('broken.png');
      await page.waitForSelector('dialog [role=alert]');
      await page.keyboard.press('Escape');
      await wait(100);
      assert.equal(await page.$('dialog'), null);
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  },
  async 'text is pasted as text'(open) {
    const { page } = await open();
    await page.focus('.cm-content');
    await page.evaluate(() => {
      const transfer = new DataTransfer();
      transfer.setData('text/plain', '한 줄\n두 줄');
      transfer.setData('text/html', '<b>한 줄</b>');
      document.querySelector('.cm-content')!.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }));
    });
    assert.equal(await textOf(page), '한 줄\n두 줄');
  },
};
