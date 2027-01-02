import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import sharp from 'sharp';
import { addImage, parseBox } from '../../scripts/authoring/image.ts';
import type { Repo } from '../../scripts/authoring/repo.ts';

describe('post:image', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'post-image-'));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const repo = { root: dir, publicDir: path.join(dir, 'public'), postsDir: path.join(dir, 'posts') } as Repo;
  const source = path.join(dir, 'source.jpg');
  const make = () =>
    sharp({ create: { width: 2000, height: 1000, channels: 3, background: '#ff0000' } })
      .withExif({ IFD0: { Make: 'SecretPhone' } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toFile(source);

  it('makes a small upright picture without metadata', async () => {
    await make();
    const made = await addImage(repo, source, 'a-picture');
    const meta = await sharp(made.file).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height, meta.exif, meta.orientation], ['webp', 1000, 2000, undefined, undefined]);
    assert.equal(made.address, '/files/a-picture.webp');
    await assert.rejects(addImage(repo, source, 'a-picture'), /exists/);
  });

  it('covers in pixels of the upright source, also after a crop', async () => {
    await make();
    const made = await addImage(repo, source, 'covered', { crop: parseBox('100,100,400,400'), cover: [parseBox('100,100,200,200')] });
    const { data, info } = await sharp(made.file).raw().toBuffer({ resolveWithObject: true });
    const red = (x: number, y: number) => data[(y * info.width + x) * info.channels]! - data[(y * info.width + x) * info.channels + 1]!;
    assert.deepEqual([info.width, info.height], [400, 400]);
    assert.ok(red(100, 100) < 20, 'covered');
    assert.ok(red(300, 300) > 200, 'not covered');
  });

  it('refuses names and boxes that do not fit', async () => {
    await make();
    await assert.rejects(addImage(repo, source, '../x'), /lower case/);
    await assert.rejects(addImage(repo, source, 'b', { cover: [parseBox('900,0,200,10')] }), /outside/);
    assert.throws(() => parseBox('1,2,3'), /whole pixels/);
  });
});
