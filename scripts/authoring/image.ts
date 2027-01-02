// Turns a screenshot or photo into a picture for a post: small, upright and without metadata.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { Repo } from './repo.ts';

const MAX_WIDTH = 1600;
const MAX_BYTES = 500 * 1024;
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** `left,top,width,height` in pixels of the source */
export function parseBox(text: string): Box {
  const [left = NaN, top = NaN, width = NaN, height = NaN, ...more] = text.split(',').map((n) => (n.trim() ? Number(n) : NaN));
  if (more.length || ![left, top, width, height].every((n) => Number.isInteger(n) && n >= 0) || !width || !height) {
    throw new Error(`"${text}" is not left,top,width,height in whole pixels`);
  }
  return { left, top, width, height };
}

const isInside = (box: Box, width: number, height: number): boolean => box.left + box.width <= width && box.top + box.height <= height;

export interface ImageOptions {
  crop?: Box | undefined;
  /** Parts painted over with a plain colour, so that nothing below can be recovered */
  cover?: Box[] | undefined;
  replace?: boolean | undefined;
}

export async function addImage(repo: Repo, source: string, name: string, options: ImageOptions = {}) {
  if (!NAME.test(name)) throw new Error(`"${name}": use lower case letters, digits and "-", without extension`);
  const file = path.join(repo.publicDir, 'files', `${name}.webp`);
  if (fs.existsSync(file) && !options.replace) throw new Error(`public/files/${name}.webp exists. Choose another name, or add --replace`);
  const meta = await sharp(source).metadata();
  if ((meta.pages ?? 1) > 1) throw new Error('an animated picture would lose its movement. Use a still picture');

  // Upright first, so that the boxes mean what a viewer shows
  const upright = await sharp(source).rotate().png().toBuffer({ resolveWithObject: true });
  const { width, height } = upright.info;
  const { crop, cover = [] } = options;
  for (const box of crop ? [crop, ...cover] : cover) {
    if (!isInside(box, width, height)) throw new Error(`${Object.values(box).join(',')} is outside of the picture (${width}x${height})`);
  }
  const covered = await sharp(upright.data)
    .composite(
      cover.map((box) => ({
        input: { create: { width: box.width, height: box.height, channels: 3, background: '#8a8a8a' } },
        left: box.left,
        top: box.top,
      })),
    )
    .png()
    .toBuffer();
  const cut = crop ? await sharp(covered).extract(crop).png().toBuffer() : covered;

  for (const quality of [88, 78, 65, 50]) {
    // sharp leaves out EXIF, and with it the place and device of a photo
    const { data, info } = await sharp(cut).resize({ width: MAX_WIDTH, withoutEnlargement: true }).webp({ quality }).toBuffer({ resolveWithObject: true });
    if (data.length > MAX_BYTES) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
    return { file, address: `/files/${name}.webp`, width: info.width, height: info.height, bytes: data.length };
  }
  throw new Error('still larger than 500 KB. Cut out the part that matters with --crop');
}
