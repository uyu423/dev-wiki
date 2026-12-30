// `pnpm links:check`
import fs from 'node:fs';
import path from 'node:path';
import { json, run } from './authoring/cli.ts';
import { checkLinks } from './authoring/links-check.ts';
import { markdown, text } from './authoring/links-report.ts';
import { openRepo } from './authoring/repo.ts';

const HELP = `Usage: pnpm links:check [paths…] [--limit n] [--report file.md] [--json] [--no-archive]

Asks every outside link and picture of the posts once. Without paths: all posts.
--report: a report in Korean, and the same as JSON next to it (file.json).
--limit: only the first n addresses, for trials.

Classes: dead (404, 410, unknown name), moved (permanent redirect, or a redirect to a home page),
unsure (timeout, 5xx, TLS), blocked (401, 403, 429, 999, bot wall), ok.
Example, local and private addresses are never requested.

Exit code 0 also with dead links, 1 only when the check itself fails.`;

await run(
  HELP,
  { limit: { type: 'string' }, report: { type: 'string' }, json: { type: 'boolean' }, 'no-archive': { type: 'boolean' } },
  async (values, paths) => {
    const limit = values['limit'] === undefined ? undefined : Number(values['limit']);
    if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) throw new Error('--limit must be a positive number');
    const file = typeof values['report'] === 'string' ? path.resolve(values['report']) : undefined;
    if (file && !file.endsWith('.md')) throw new Error('--report must name a .md file');

    const repo = openRepo();
    const report = await checkLinks(repo, {
      paths,
      limit,
      archive: values['no-archive'] !== true,
      progress: (done, all) => {
        if (done % 50 === 0 || done === all) console.error(`${done}/${all} addresses`);
      },
    });
    if (file) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, markdown(report));
      fs.writeFileSync(file.replace(/\.md$/, '.json'), `${JSON.stringify(report, null, 2)}\n`);
    }
    if (values['json']) json(report);
    else console.log(text(report));
  },
);
