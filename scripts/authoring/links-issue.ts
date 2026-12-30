// Keeps one GitHub issue up to date with the report of `links:check`.
import type { Report } from './links-check.ts';
import { markdown } from './links-report.ts';

export const MARKER = '<!-- dev-wiki:links-report -->';
export const TITLE = '바깥 링크 검사 결과';
/** GitHub allows 65536 characters. */
const MAX_BODY = 60_000;
/** Only an issue that the workflow opened is overwritten: anybody can write the marker. */
const AUTHOR = 'github-actions[bot]';

export interface GitHub {
  /** `owner/name` */
  repository: string;
  token: string;
  api?: string | undefined;
  fetch?: typeof fetch | undefined;
}

interface Issue {
  number: number;
  state: 'open' | 'closed';
  body: string | null;
  pull_request?: unknown;
}

export interface Synced {
  action: 'created' | 'updated' | 'reopened' | 'closed' | 'nothing';
  number?: number | undefined;
}

export async function syncIssue(report: Report, github: GitHub): Promise<Synced> {
  if (report.partial) throw new Error('the report covers only a part of the links; it does not go into the issue');
  const call = github.fetch ?? fetch;
  const base = `${github.api ?? 'https://api.github.com'}/repos/${github.repository}/issues`;
  const send = async (url: string, method = 'GET', body?: unknown): Promise<unknown> => {
    const response = await call(url, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${github.token}`,
        'user-agent': 'dev-wiki-link-check',
        'x-github-api-version': '2022-11-28',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${method} ${new URL(url).pathname}`);
    return response.json();
  };

  const found: Issue[] = [];
  for (let page = 1; ; page++) {
    const query = new URLSearchParams({ state: 'all', creator: AUTHOR, per_page: '100', page: String(page) });
    const issues = (await send(`${base}?${query}`)) as Issue[];
    found.push(...issues.filter((i) => !i.pull_request && i.body?.startsWith(MARKER)));
    if (issues.length < 100) break;
  }
  const issue = found.find((i) => i.state === 'open') ?? found.sort((a, b) => b.number - a.number)[0];
  const body = `${MARKER}\n\n${markdown(report, MAX_BODY)}`;
  const dead = report.counts.dead > 0;

  if (!issue) {
    if (!dead) return { action: 'nothing' };
    const created = (await send(base, 'POST', { title: TITLE, body })) as Issue;
    return { action: 'created', number: created.number };
  }
  const { number, state } = issue;
  if (!dead) {
    if (state === 'closed') return { action: 'nothing', number };
    await send(`${base}/${number}`, 'PATCH', { body, state: 'closed', state_reason: 'completed' });
    return { action: 'closed', number };
  }
  await send(`${base}/${number}`, 'PATCH', { body, state: 'open' });
  return { action: state === 'open' ? 'updated' : 'reopened', number };
}
