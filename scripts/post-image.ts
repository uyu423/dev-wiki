// `pnpm post:image`
import { run } from './authoring/cli.ts';
import { addImage, parseBox } from './authoring/image.ts';
import { openRepo } from './authoring/repo.ts';

const HELP = `Usage: pnpm post:image <picture> <name> [--crop l,t,w,h] [--cover l,t,w,h]… [--replace]

Writes public/files/<name>.webp for a post: at most 1600 px wide and 500 KB, upright, without EXIF.
<name> is English, lower case, like kafka-lag-dashboard.

--crop   keeps only this part. --cover paints a part over; repeat it for more parts. Both count in
         pixels of the source, from the top left corner.

Open the result and look for names, faces, accounts, keys and company screens before the commit.`;

await run(
  HELP,
  { crop: { type: 'string' }, cover: { type: 'string', multiple: true }, replace: { type: 'boolean' } },
  async (values, [source, name, ...more]) => {
    if (!source || !name || more.length) throw new Error('give one picture and one name');
    const { crop, cover } = values;
    const made = await addImage(openRepo(), source, name, {
      crop: typeof crop === 'string' ? parseBox(crop) : undefined,
      cover: Array.isArray(cover) ? cover.map((box) => parseBox(String(box))) : undefined,
      replace: values['replace'] === true,
    });
    console.log(`Wrote ${made.file} (${made.width}x${made.height}, ${Math.round(made.bytes / 1024)} KB)`);
    console.log(`Use it with: ![what the picture shows](${made.address})`);
  },
);
