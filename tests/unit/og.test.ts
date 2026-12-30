import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { imageSize } from 'image-size';
import { drawPicture, fitTitle, oklch } from '../../src/lib/og.ts';

const long = '샤드 클러스터에서 ordered bulk write가 느려지는 이유와 해결 방법, 그리고 운영에서 겪은 문제를 처음부터 끝까지 정리한 아주 긴 기록'.repeat(2);

describe('share pictures', () => {
  it('turns oklch into hex', () => {
    assert.equal(oklch(1, 0, 0), '#ffffff');
    assert.equal(oklch(0, 0, 0), '#000000');
  });
  it('shows a short title large and cuts one that cannot fit', async () => {
    assert.deepEqual(await fitTitle('Git stash', 'en'), { size: 76, lines: ['Git stash'] });
    const fitted = await fitTitle(long, 'ko');
    assert.equal(fitted.lines.length, 4);
    assert.ok(fitted.lines[3]!.endsWith('…'));
  });
  it('draws 1200x630 in every script', async () => {
    fs.rmSync('tmp/og', { recursive: true, force: true });
    const png = await drawPicture(
      { lang: 'ko', title: `한국어 日本語 简体中文 Español 🚀 ${long}`, place: 'Dev / Kotlin / Coroutine', category: 'study', siteName: '요우데브위키', host: 'wiki.yowu.dev' },
      'tmp/og',
    );
    const { width, height } = imageSize(png);
    assert.deepEqual([width, height], [1200, 630]);
  });
});
