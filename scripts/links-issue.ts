// Writes the report of `pnpm links:check` into its GitHub issue. Run by .github/workflows/links.yml.
import fs from 'node:fs';
import { run } from './authoring/cli.ts';
import type { Report } from './authoring/links-check.ts';
import { syncIssue } from './authoring/links-issue.ts';

const HELP = `Usage: node scripts/links-issue.ts <report.json>

Needs GITHUB_TOKEN (issues: write) and GITHUB_REPOSITORY. Creates, updates or closes the one issue
of the report.`;

await run(HELP, {}, async (_values, [file]) => {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository, GITHUB_API_URL: api } = process.env;
  if (!file) throw new Error('name the JSON report');
  if (!token || !repository) throw new Error('set GITHUB_TOKEN and GITHUB_REPOSITORY');
  const report = JSON.parse(fs.readFileSync(file, 'utf8')) as Report;
  const { action, number } = await syncIssue(report, { repository, token, api });
  console.log(number ? `issue #${number}: ${action}` : `no dead link and no issue: ${action}`);
});
