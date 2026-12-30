// `pnpm post:check`
import { checkPosts } from './authoring/check.ts';
import { json, run } from './authoring/cli.ts';
import { openRepo } from './authoring/repo.ts';

const HELP = `Usage: pnpm post:check [paths…] [--all] [--base origin/main] [--minor] [--errors-only] [--json]

Without paths: the posts and pictures that differ from where the branch left origin/main, also
uncommitted and untracked ones. --all: every post. Exit code 1 when there is an error.
--minor: only typing errors or dead links were repaired, so updatedAt may stay as it is.
For the check within another command: POST_CHECK_MINOR=1 pnpm verify

Always errors: frontmatter, dates, a changed createdAt, a changed body with the old updatedAt,
broken links, anchors and images, unclosed code fences, secrets, internal addresses.
Errors on lines that the change wrote, warnings on old lines: h1, Wiki.js syntax, code fence
without language, broken Mermaid, image alt text, image size and name.
Warnings: title and description length, similar tags, first mention, language of links.

An example that looks like a secret or an internal address: put a comment before the block,
<!-- post-check-allow: secret -->   or   <!-- post-check-allow: internal -->`;

await run(HELP, { all: { type: 'boolean' }, base: { type: 'string' }, minor: { type: 'boolean' }, 'errors-only': { type: 'boolean' }, json: { type: 'boolean' } }, async (values, paths) => {
  if (values['all'] && paths.length) throw new Error('give paths or --all, not both');
  const report = await checkPosts(openRepo(), {
    paths,
    all: values['all'] === true,
    minor: values['minor'] === true || process.env['POST_CHECK_MINOR'] === '1',
    base: typeof values['base'] === 'string' ? values['base'] : undefined,
  });
  const errors = report.findings.filter((f) => f.severity === 'error').length;
  const warnings = report.findings.length - errors;
  const shown = values['errors-only'] ? report.findings.filter((f) => f.severity === 'error') : report.findings;
  if (errors) process.exitCode = 1;
  if (values['json']) return json({ ...report, errors, warnings, findings: shown });
  for (const f of shown) console.log(`${f.file}:${f.line}: ${f.severity} [${f.rule}] ${f.message}`);
  if (report.note) console.log(`note: ${report.note}`);
  console.log(`${report.checked} posts checked: ${errors} errors, ${warnings} warnings`);
});
