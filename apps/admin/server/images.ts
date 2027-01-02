// Makes every image anew from its pixels, by the rules of `pnpm post:image`. Nothing of the sent file is kept.
import sharp, { type Sharp } from 'sharp';
import { ApiError } from './errors.ts';
import { Queue } from './limits.ts';

const MAX_WIDTH = 1600;
const MAX_BYTES = 500 * 1024;
const MAX_PIXELS = 40_000_000;
export const MAX_UPLOAD = 8 * 1024 * 1024;

// libvips reads many formats, some of them with a long history of bugs. Only these four may be opened.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({ operation: ['VipsForeignLoadPng', 'VipsForeignLoadJpeg', 'VipsForeignLoadWebp', 'VipsForeignLoadNsgif'] });
sharp.cache(false);

const kindOf = (bytes: Buffer): string | undefined => {
  const start = bytes.subarray(0, 12).toString('latin1');
  if (start.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
  if (start.startsWith('\xff\xd8\xff')) return 'jpeg';
  if (start.startsWith('RIFF') && start.endsWith('WEBP')) return 'webp';
  return /^GIF8[79]a/.test(start) ? 'gif' : undefined;
};

/** One at a time: a large image takes some hundred MB while it is open. */
const queue = new Queue(20);

export const toWebp = (name: string, bytes: Buffer): Promise<Buffer> =>
  queue.run(async () => {
    const refuse = (reason: 'type' | 'pixels' | 'animated' | 'broken' | 'bytes'): ApiError => new ApiError('image_invalid', { image: name, reason });
    const kind = kindOf(bytes);
    if (!kind) throw refuse('type');
    if (bytes.length > MAX_UPLOAD) throw refuse('bytes');
    const open = (): Sharp => sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: 'error' }).timeout({ seconds: 15 });
    try {
      const { format, width, height, pages = 1 } = await open().metadata();
      if (format !== kind) throw refuse('type');
      if (width * height > MAX_PIXELS) throw refuse('pixels');
      if (pages > 1) throw refuse('animated');
      for (const quality of [88, 78, 65, 50]) {
        // `rotate` turns the picture as its EXIF says. The EXIF itself, with place and device, is not written.
        const data = await open().rotate().resize({ width: MAX_WIDTH, withoutEnlargement: true }).webp({ quality }).toBuffer();
        if (data.length <= MAX_BYTES) return data;
      }
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw refuse(/pixel limit/i.test(String(error)) ? 'pixels' : 'broken');
    }
    throw refuse('bytes');
  });
