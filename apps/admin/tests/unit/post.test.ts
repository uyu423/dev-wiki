import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { frontmatterOf } from '../../../../scripts/authoring/new.ts';
import { descriptionHint, pathHint, splitTags, tagsHint, titleHint } from '../../src/post/hints.ts';
import { imageMarkdown, isAnimated, isImageName, suggestName } from '../../src/post/images.ts';
import { EMPTY, fileName, isEmpty, openFile, writeFile } from '../../src/post/post-file.ts';
import { parseSaved } from '../../src/post/store.ts';
import { linkTarget } from '../../src/preview/links.ts';
import { heightOf, lineAt, progress, rising } from '../../src/preview/places.ts';
import type { KnownPost } from '../../src/wiki-data.ts';

const posts: KnownPost[] = [
  { lang: 'ko', path: 'dev/Git/git-stash', title: '스태시' },
  { lang: 'en', path: 'dev/Git/git-stash', title: 'Stash' },
  { lang: 'ko', path: 'dev/Kafka/lag', title: '지연' },
];
const FILE = `---
title: "지연"
description: 'a: b' # why
createdAt: 2020-01-01T00:00:00.000Z
updatedAt: 2020-01-02T00:00:00.000Z
tags: [kafka, lag]
series: { id: kafka, order: 1 }
---

본문

---

끝
`;

describe('post files', () => {
  it('opens a file and writes the same file', () => {
    const draft = openFile(FILE, 'lag.md', posts);
    assert.equal(draft.path, 'dev/Kafka/lag');
    assert.equal(draft.description, 'a: b');
    assert.equal(draft.body, '본문\n\n---\n\n끝\n');
    assert.equal(writeFile(draft), FILE);
  });
  it('changes only the fields of the form', () => {
    const draft = openFile(FILE, 'lag.md', posts);
    const written = writeFile({ ...draft, title: '새 "제목": 1', tags: ['a', 'b'] });
    assert.match(written, /^title: "새 \\"제목\\": 1"$/m);
    assert.match(written, /^description: 'a: b' # why$/m);
    assert.match(written, /^tags: \["a", "b"\]$/m);
    assert.match(written, /^createdAt: 2020-01-01T00:00:00.000Z$/m);
    assert.match(written, /^series: \{ id: kafka, order: 1 \}$/m);
    assert.ok(written.endsWith('---\n\n본문\n\n---\n\n끝\n'), written);
    assert.equal(openFile(written, 'lag.md', posts).title, '새 "제목": 1');
  });
  it('changes fields of every form, and adds those that are missing', () => {
    const source = '---\ntitle: >\n  a\n  b\ntags:\n  - x\n  - y\ncreatedAt: 2020-01-01\n---\n\nc\n';
    const draft = openFile(source, 'x.md', []);
    const written = writeFile({ ...draft, title: 't', description: 'd', tags: ['z', 'w', 'v'] });
    assert.equal(written, '---\ntitle: "t"\ntags: ["z", "w", "v"]\ncreatedAt: 2020-01-01\ndescription: "d"\n---\n\nc\n');
    const empty = openFile('---\ntitle: a\ndescription:\ntags: []\n---\n', 'x.md', []);
    assert.equal(writeFile({ ...empty, description: 'd' }), '---\ntitle: a\ndescription: "d"\ntags: []\n---\n');
  });
  it('writes new posts in the form of post:new', () => {
    const now = new Date('2026-01-02T03:04:05.000Z');
    const post = { title: '제목 "a"', description: '설명', tags: ['a', 'b-c'] };
    const written = writeFile({ ...EMPTY, ...post, path: 'dev/a', body: '본문\n' }, now);
    assert.equal(written, `${frontmatterOf({ ...post, createdAt: now, updatedAt: now })}\n본문\n`);
    assert.equal(fileName({ ...EMPTY, path: 'dev/a' }), 'a.md');
  });
  it('reads Windows line ends, a byte order mark and files without frontmatter', () => {
    assert.equal(openFile('\uFEFF---\r\ntitle: a\r\n---\r\nb\r\n', 'x.md', []).title, 'a');
    const bare = openFile('# a\n', 'x.md', []);
    assert.deepEqual([bare.body, bare.source, bare.path], ['# a\n', '', 'x']);
    assert.throws(() => openFile('---\ntitle: "a\n---\nb', 'x.md', []), /frontmatter/);
  });
  it('tells the version of a post by its title', () => {
    assert.equal(openFile('---\ntitle: Stash\n---\n', 'git-stash.md', posts).lang, 'en');
  });
  it('knows an empty draft, and what was saved', () => {
    assert.equal(isEmpty(EMPTY), true);
    assert.equal(isEmpty({ ...EMPTY, body: 'a' }), false);
    assert.equal(parseSaved(null), undefined);
    assert.equal(parseSaved('{"draft":{"body":1}}'), undefined);
    assert.equal(parseSaved(JSON.stringify({ draft: { ...EMPTY, body: '가' }, savedAt: 5 }))?.draft.body, '가');
  });
});

describe('hints of the form', () => {
  const meta = { ...EMPTY };
  it('counts by the limits of docs/WRITING.md', () => {
    assert.deepEqual(titleHint({ ...meta, title: '가'.repeat(45) }), { text: '45/45자', isWarning: false });
    assert.equal(titleHint({ ...meta, title: '가'.repeat(46) }).isWarning, true);
    assert.equal(descriptionHint({ ...meta, description: '가'.repeat(59) }).isWarning, true);
    assert.equal(descriptionHint({ ...meta, description: '가'.repeat(60) }).isWarning, false);
    assert.equal(descriptionHint(meta).isWarning, false);
  });
  it('takes tags apart and warns about their form', () => {
    assert.deepEqual(splitTags('a, #b  c,,a'), ['a', 'b', 'c']);
    assert.equal(tagsHint({ ...meta, tags: ['Kafka', 'b', 'c'] }, {}).isWarning, true);
    assert.equal(tagsHint({ ...meta, tags: ['a', 'b', 'c'] }, { a: 1, b: 1, c: 1 }).isWarning, false);
    assert.match(tagsHint({ ...meta, tags: ['a', 'b', 'c'] }, { a: 1 }).text, /새 태그: b, c/);
  });
  it('checks the path', () => {
    const warns = (path: string) => pathHint({ ...meta, path }, posts).isWarning;
    for (const path of ['', 'dev/Git/git-rebase', 'dev/New/one']) assert.equal(warns(path), false, path);
    for (const path of ['a', 'dev/Git/', 'dev/git/a', 'dev/Git/A b', 'dev/Git/대문', '/dev/a', 'dev/../a']) assert.equal(warns(path), true, path);
  });
});

describe('images', () => {
  it('suggests names and takes only those of the wiki', () => {
    assert.equal(suggestName('Kafka Lag (2).PNG'), 'kafka-lag-2');
    for (const name of ['image.png', 'Screenshot 2026-01-02 at 3.04.05 PM.png', '스크린샷.png', 'IMG_1234.jpg']) assert.equal(suggestName(name), '', name);
    assert.ok(isImageName('a-1') && !isImageName('A') && !isImageName('a b') && !isImageName('') && !isImageName('a-'));
  });
  it('keeps the alternative text in one piece', () => assert.equal(imageMarkdown(' a]\n b ', '/files/a.webp'), '![a\\] b](/files/a.webp)'));
  it('knows images that move', () => {
    const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
    assert.ok(isAnimated(bytes('GIF89a....NETSCAPE2.0')) && isAnimated(bytes('\x89PNG....acTL')) && isAnimated(bytes('RIFF....WEBPVP8X....ANIM')));
    assert.ok(!isAnimated(bytes('GIF89a....')) && !isAnimated(bytes('\x89PNG....IDAT')));
  });
});

describe('links of the preview', () => {
  it('lead to the web and nowhere else', () => {
    for (const address of ['javascript:alert(1)', ' javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'vbscript:x', 'blob:http://x/1']) {
      assert.equal(linkTarget(address), undefined, address);
    }
    assert.equal(linkTarget('https://x.dev/a'), 'https://x.dev/a');
    assert.match(linkTarget('/ko/dev') ?? '', /^https:\/\/[^/]+\/.*ko\/dev$/);
  });
});

describe('places in both panes', () => {
  const anchors = [{ line: 1, y: 0 }, { line: 3, y: 100 }, { line: 5, y: 100 }, { line: 11, y: 400 }];
  it('go from lines to heights and back', () => {
    assert.equal(heightOf(anchors, 2), 50);
    assert.equal(heightOf(anchors, 8), 250);
    assert.equal(lineAt(anchors, 250), 8);
    assert.equal(heightOf(anchors, 99), 400);
  });
  it('never run backwards', () => assert.deepEqual(rising([{ line: 1, y: 0 }, { line: 9, y: 50 }, { line: 4, y: 70 }, { line: 10, y: 80 }]).map((a) => a.line), [1, 9, 10]));
  it('measure the way', () => assert.deepEqual([progress(0, 10, 30), progress(20, 10, 30), progress(0, 10, 5)], [0, 1, 0]));
});
