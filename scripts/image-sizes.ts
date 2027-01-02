// `pnpm images:sizes`
import fs from 'node:fs';
import path from 'node:path';
import type { ImageSizes } from '@dev-wiki/markdown/rehype-wiki';
import { run } from './authoring/cli.ts';
import { sizesJson, updateSizes } from './authoring/image-sizes.ts';
import { loadPosts, openRepo } from './authoring/repo.ts';

const HELP = `Usage: pnpm images:sizes [--refresh]

Writes the width and height of the images on other hosts to src/data/image-sizes.json, so that the
text does not jump when they arrive. Asks only for images that are not in the file yet, and drops
those that no post uses any more. The build reads the file and never asks the network.
--refresh: asks for all of them again. An image that cannot be reached keeps its known size.

Exit code 1 when an image has no size after the run.`;

await run(HELP, { refresh: { type: 'boolean' } }, async (values) => {
  const repo = openRepo();
  const file = path.join(repo.root, 'src/data/image-sizes.json');
  const known = JSON.parse(fs.readFileSync(file, 'utf8')) as ImageSizes;
  const { sizes, added, removed, failed } = await updateSizes(loadPosts(repo), known, { refresh: values['refresh'] === true });
  fs.writeFileSync(file, sizesJson(sizes));
  for (const { url, reason } of failed) console.error(`${reason}: ${url}`);
  console.log(`${Object.keys(sizes).length} images, ${added.length} new or changed, ${removed.length} dropped, ${failed.length} failed`);
  if (failed.some(({ url }) => !sizes[url])) process.exitCode = 1;
});
