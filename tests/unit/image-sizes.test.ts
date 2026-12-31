import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { externalImages, sizesJson, updateSizes } from '../../scripts/authoring/image-sizes.ts';
import { parsePost } from '../../scripts/authoring/repo.ts';

const svg = (width: number, height: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"></svg>`;
const seen: string[] = [];
const server = http.createServer((request, response) => {
  seen.push(request.url ?? '');
  if (request.url === '/moved.svg') return void response.writeHead(302, { location: '/a.svg' }).end();
  if (request.url === '/a.svg') return void response.writeHead(200, { 'content-type': 'image/svg+xml' }).end(svg(1200, 800));
  if (request.url === '/page') return void response.writeHead(200).end('<html></html>');
  response.writeHead(404).end();
});
let root = '';
before(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  root = `http://img.site.dev:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());
const network = { resolve: async () => [{ address: '127.0.0.1', family: 4 }], allows: () => true, spacing: 0 };
const post = (...urls: string[]) => [parsePost('p.md', 'ko/p.md', `---\ntitle: T\n---\n${urls.map((url) => `![i](${url})\n`).join('\n')}`)];

describe('sizes of images on other hosts', () => {
  it('finds images in markdown and HTML, each address once', () => {
    const posts = post('https://b.dev/b.png', '/files/own.png', 'https://a.dev/a.png', 'https://b.dev/b.png');
    posts[0]!.body += '\n<img src="https://c.dev/c.png" width="100">\n';
    assert.deepEqual(externalImages(posts), ['https://a.dev/a.png', 'https://b.dev/b.png', 'https://c.dev/c.png']);
  });
  it('asks only for new images, follows redirects and drops unused ones', async () => {
    const known = { [`${root}/known.png`]: [10, 20], [`${root}/unused.png`]: [1, 1] };
    const report = await updateSizes(post(`${root}/moved.svg`, `${root}/known.png`), known, { network });
    assert.deepEqual(report.sizes, { [`${root}/known.png`]: [10, 20], [`${root}/moved.svg`]: [1200, 800] });
    assert.deepEqual([report.added, report.removed, report.failed], [[`${root}/moved.svg`], [`${root}/unused.png`], []]);
    assert.ok(!seen.includes('/known.png'));
  });
  it('keeps the known size of an image that cannot be reached', async () => {
    const report = await updateSizes(post(`${root}/gone.png`, `${root}/page`), { [`${root}/gone.png`]: [30, 40] }, { network, refresh: true });
    assert.deepEqual(report.sizes, { [`${root}/gone.png`]: [30, 40] });
    assert.deepEqual(report.failed.map((f) => f.url), [`${root}/gone.png`, `${root}/page`]);
    assert.equal(report.failed[0]!.reason, 'HTTP 404');
  });
  it('writes one line for each image, and the file in the repository is in that form', () => {
    assert.equal(sizesJson({}), '{}\n');
    assert.equal(sizesJson({ 'https://a.dev/a.png': [1, 2] }), '{\n  "https://a.dev/a.png": [1, 2]\n}\n');
    const file = fs.readFileSync('src/data/image-sizes.json', 'utf8');
    assert.equal(sizesJson(JSON.parse(file)), file);
  });
});
