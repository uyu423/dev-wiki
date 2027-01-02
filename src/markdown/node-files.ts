// What rehype-wiki asks about files, answered from the disk. The editor in apps/admin answers it in the browser.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { imageSizeFromFile } from 'image-size/fromFile';
import type { WikiFiles } from './rehype-wiki.ts';

export const nodeFiles = ({ postsDir, publicDir }: { postsDir: string; publicDir: string }): WikiFiles => ({
  folderOf: (file) => path.relative(postsDir, file).split(path.sep)[0] ?? '',
  async imageSize(src, file) {
    const local = path.join(publicDir, decodeURIComponent(src.split(/[?#]/)[0] ?? ''));
    if (!existsSync(local)) {
      console.warn(`[markdown] ${file}: image not found: ${src}`);
      return undefined;
    }
    const { width, height, orientation = 1 } = await imageSizeFromFile(local);
    // Phones store portrait photos as rotated landscape images.
    return orientation >= 5 ? [height, width] : [width, height];
  },
});
