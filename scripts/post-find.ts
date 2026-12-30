// `pnpm post:find`
import { json, langOption, run } from './authoring/cli.ts';
import { findPosts, relatedCandidates, type Entry } from './authoring/find.ts';
import { findPost, loadPosts, openRepo } from './authoring/repo.ts';

const HELP = `Usage: pnpm post:find <words…> [--lang ko] [--limit 10] [--json]
       pnpm post:find --related <path> [--lang en] [--json]

Searches title, subtitle, tags, path, headings and body of the posts, drafts too. Best first; posts
with more of the words come first. One result per post: --lang limits the search to one language.

--related lists candidates to link from a post: what it links to already, posts that link to it,
posts computed as related (as on the site), its series and its neighbours in the folder.
<path> is dev/x, ko/dev/x, an address or a file.`;

const line = (entry: Entry): string =>
  `${entry.title}${entry.draft ? ' [draft]' : ''}\n     ${entry.file}\n     ${entry.address}\n     ${entry.languages.join(' ')} | created ${entry.createdAt} | updated ${entry.updatedAt}`;

await run(HELP, { lang: { type: 'string' }, limit: { type: 'string' }, related: { type: 'string' }, json: { type: 'boolean' } }, (values, words) => {
  const repo = openRepo();
  const posts = loadPosts(repo);
  const lang = langOption(values['lang']);
  const limit = Number(values['limit'] ?? 10);
  if (!Number.isInteger(limit) || limit < 1) throw new Error('--limit must be a positive number');

  if (typeof values['related'] === 'string') {
    const found = relatedCandidates(posts, findPost(repo, posts, values['related'], lang));
    if (values['json']) return json(found);
    console.log(`Candidates for ${found.post.file}`);
    const groups = [
      ['Linked already', found.linked],
      ['Links here', found.backlinks],
      ['Related', found.related],
      ['Same series', found.series],
      ['Same folder', found.siblings],
    ] as const;
    for (const [name, entries] of groups) {
      if (!entries.length) continue;
      console.log(`\n${name}:`);
      for (const entry of entries) console.log(`  - [${entry.title}](/${entry.lang}/${entry.path})`);
    }
    if (groups.every(([, entries]) => !entries.length)) console.log('None.');
    return;
  }

  const query = words.join(' ');
  if (!query.trim()) throw new Error('give words to search for, or --related <path>');
  const all = findPosts(posts, query, lang);
  const hits = all.slice(0, limit);
  if (values['json']) return json({ total: all.length, hits });
  if (!hits.length) return console.log(`No post has "${query}".`);
  console.log(hits.map((hit, i) => `${String(i + 1).padStart(2)}. ${line(hit)} | in ${hit.in.join(', ')}`).join('\n'));
  if (all.length > hits.length) console.log(`… ${all.length - hits.length} more (--limit)`);
});
