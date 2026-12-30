// `pnpm post:translations`
import { json, langOption, run } from './authoring/cli.ts';
import { loadPosts, openRepo, parseRef } from './authoring/repo.ts';
import { checkTranslations, STALE_HOURS } from './authoring/translations.ts';

const HELP = `Usage: pnpm post:translations [paths…] [--lang en] [--json]

For every post with more than one language: translations older than their original, missing
languages, and differences in code blocks, tags or series. A report: exit code 1 only when the
command itself fails.

The original is the Korean post, else the version created first. "Older" means that updatedAt of
the original is more than ${STALE_HOURS} hours after that of the translation: the migration and translating
right after writing leave smaller gaps. After changing an original, run post:touch on it, and on
each translation once it says the same again.

Code blocks are compared without comments and without strings that hold words (spaces or non-ASCII);
blocks of text and Mermaid diagrams only by their number.`;

await run(HELP, { lang: { type: 'string' }, json: { type: 'boolean' } }, (values, args) => {
  const repo = openRepo();
  const posts = loadPosts(repo);
  const lang = langOption(values['lang']);
  const paths = args.map((a) => parseRef(repo, a).path);
  const unknown = paths.findIndex((p) => !posts.some((post) => post.path === p));
  if (unknown >= 0) throw new Error(`${args[unknown]}: there is no such post`);

  let reports = checkTranslations(posts, (p) => !paths.length || paths.includes(p));
  if (lang) {
    reports = reports
      .map((r) => ({
        ...r,
        missing: r.missing.filter((l) => l === lang),
        older: r.older.filter((o) => o.lang === lang),
        differs: r.differs.filter((d) => d.lang === lang),
      }))
      .filter((r) => r.missing.length || r.older.length || r.differs.length);
  }
  if (values['json']) return json(reports);
  for (const report of reports) {
    console.log(`${report.path} (original: ${report.original})`);
    for (const { lang, file, days } of report.older) console.log(`  older    ${lang}: ${days} day(s) behind, ${file}`);
    for (const { lang, file, what } of report.differs) console.log(`  differs  ${lang}: ${what}, ${file}`);
    if (report.missing.length) console.log(`  missing  ${report.missing.join(', ')}`);
  }
  const count = (of: (r: (typeof reports)[number]) => number) => reports.reduce((sum, r) => sum + of(r), 0);
  console.log(
    `${reports.length} posts: ${count((r) => r.older.length)} older, ${count((r) => r.differs.length)} differences, ${count((r) => r.missing.length)} missing translations`,
  );
});
