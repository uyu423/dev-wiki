// `pnpm post:touch`
import { json, run } from './authoring/cli.ts';
import { openRepo } from './authoring/repo.ts';
import { touchPosts } from './authoring/touch.ts';

const HELP = `Usage: pnpm post:touch <path…> [--json]

Sets updatedAt to now. Use it when the content of a post has really changed, not for a typo in the
frontmatter or a moved link. createdAt stays. <path> is dev/x (Korean), en/dev/x, an address or a file.`;

await run(HELP, { json: { type: 'boolean' } }, (values, paths) => {
  if (!paths.length) throw new Error('give the posts that changed');
  const touched = touchPosts(openRepo(), paths);
  if (values['json']) return json(touched);
  for (const { file, before, after } of touched) console.log(`${file}: updatedAt ${before} -> ${after}`);
});
