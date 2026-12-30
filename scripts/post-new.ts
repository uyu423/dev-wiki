// `pnpm post:new`
import { json, langOption, run } from './authoring/cli.ts';
import { findPosts } from './authoring/find.ts';
import { createPost } from './authoring/new.ts';
import { loadPosts, openRepo } from './authoring/repo.ts';

const HELP = `Usage: pnpm post:new <path> --title "…" --description "…" [--lang ko] [--tags a,b] [--json]

Creates src/content/posts/<lang>/<path>.md with its frontmatter; both dates are now. Write the body
below it. <path> is like dev/Kafka/consumer-lag; spell existing folders exactly.

--lang en for a path that has a Korean post creates its translation: tags and series are copied.

Refuses: an existing post, a reserved or redirected address, a path that differs only in case from
an existing one. Warns: new category, tag close to an existing one, title or description length.`;

await run(
  HELP,
  { title: { type: 'string' }, description: { type: 'string' }, lang: { type: 'string' }, tags: { type: 'string' }, json: { type: 'boolean' } },
  (values, [postName, ...more]) => {
    const { title, description, tags } = values;
    if (!postName || more.length) throw new Error('give one path, and put title and description in quotes');
    if (typeof title !== 'string' || typeof description !== 'string') throw new Error('--title and --description are needed');
    const repo = openRepo();
    const before = loadPosts(repo);
    const created = createPost(repo, {
      path: postName,
      lang: langOption(values['lang']) ?? 'ko',
      title,
      description,
      tags: typeof tags === 'string' ? tags.split(',').map((t) => t.trim()).filter(Boolean) : undefined,
    });
    // Words of the title in other titles, tags or paths: probably the same subject.
    const similar = created.translationOf
      ? []
      : findPosts(before, title)
          .filter((h) => h.matched > 1 && h.in.some((f) => f === 'title' || f === 'tags' || f === 'path'))
          .slice(0, 3)
          .map((h) => h.file);
    if (values['json']) return json({ ...created, similar });
    console.log(`Created ${created.file}${created.translationOf ? ` (translation of ${created.translationOf})` : ''}`);
    console.log(`Address after publishing: ${created.address}`);
    for (const warning of created.warnings) console.log(`warning: ${warning}`);
    if (similar.length) console.log(`Similar posts, check that this is not a duplicate:\n  ${similar.join('\n  ')}`);
  },
);
