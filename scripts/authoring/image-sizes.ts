// The work of `pnpm images:sizes`: width and height of the images on other hosts, for src/data/image-sizes.json.
// The build reads only that file, so it never depends on the network.
import { imageSize } from 'image-size';
import type { ImageSizes } from '../../src/markdown/rehype-wiki.ts';
import { target } from './links-address.ts';
import { classifyError, follow } from './links-check.ts';
import { createRequester, type Network } from './links-request.ts';
import { analyze } from './markdown.ts';
import type { PostFile } from './repo.ts';

/** The header of an image is at its start. A photo with a large preview inside needs more than a few KB. */
const READ = 2 * 1024 * 1024;

export interface SizeReport {
  sizes: ImageSizes;
  added: string[];
  /** In the file, but in no post any more */
  removed: string[];
  failed: { url: string; reason: string }[];
}

/** Addresses of images on other hosts, as written in the posts. */
export function externalImages(posts: PostFile[]): string[] {
  const found = posts.flatMap((post) => analyze(post.body, post.offset).images.map((image) => image.url));
  return [...new Set(found.filter((url) => /^(?:https?:)?\/\//.test(url)))].sort();
}

/** Asks for the images that `known` does not have, or for all with `refresh`. A failure keeps the known size. */
export async function updateSizes(posts: PostFile[], known: ImageSizes, options: { refresh?: boolean; network?: Network } = {}): Promise<SizeReport> {
  const requester = createRequester(options.network);
  const urls = externalImages(posts);
  const report: SizeReport = { sizes: {}, added: [], removed: Object.keys(known).filter((url) => !urls.includes(url)), failed: [] };
  const found = new Map<string, readonly number[]>();
  await Promise.all(
    urls.map(async (url): Promise<void> => {
      const old = known[url];
      if (old) found.set(url, old);
      if (old && !options.refresh) return;
      const fail = (reason: string): void => void report.failed.push({ url, reason });
      const address = target(url);
      if (!address || 'skip' in address) return fail(address?.skip ?? 'not an address');
      try {
        const { end } = await follow(requester, address.url, 'GET', READ);
        if (!end) return fail('too many redirects');
        if (end.status !== 200) return fail(`HTTP ${end.status}`);
        const { width, height, orientation = 1 } = imageSize(end.data ?? Buffer.alloc(0));
        if (!width || !height) return fail('no size in the image');
        // Phones store portrait photos as rotated landscape images.
        const size = (orientation >= 5 ? [height, width] : [width, height]).map(Math.round);
        if (String(size) !== String(old)) report.added.push(url);
        found.set(url, size);
      } catch (error) {
        const { code, message } = error as NodeJS.ErrnoException;
        fail(code ? classifyError(error as NodeJS.ErrnoException).reason : message);
      }
    }),
  );
  // Sorted, so that a change of the file is small
  for (const url of urls) if (found.has(url)) report.sizes[url] = found.get(url)!;
  report.failed.sort((a, b) => a.url.localeCompare(b.url));
  return report;
}

/** One line for each image */
export const sizesJson = (sizes: ImageSizes): string => {
  const lines = Object.entries(sizes).map(([url, size]) => `  ${JSON.stringify(url)}: [${size.join(', ')}]`);
  return lines.length ? `{\n${lines.join(',\n')}\n}\n` : '{}\n';
};
