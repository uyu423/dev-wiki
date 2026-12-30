// The report of `links:check` as text for the terminal and as markdown for the issue.
import { CLASSES, type LinkClass, type Report, type Result, type Use } from './links-check.ts';

/**
 * Text from a post or a server as a code span: GitHub then makes no mention, issue reference or
 * link of it.
 */
export function code(value: string, max = 300): string {
  let text = value.replace(/[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, ' ').trim();
  if (text.length > max) text = `${text.slice(0, max)}…`;
  if (!text) return '';
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

const NAMES: Record<LinkClass, string> = {
  dead: '죽은 링크',
  moved: '주소가 바뀐 링크',
  unsure: '확인하지 못한 링크',
  blocked: '접근이 차단된 링크',
  ok: '정상',
};

const NOTES: Partial<Record<LinkClass, string>> = {
  dead: '404, 410이거나 도메인 이름이 조회되지 않습니다. 여러 번 시도한 결과입니다.',
  moved: '영구 이동했거나, 하위 페이지가 첫 화면으로 이동합니다. **의심** 표시가 있는 링크는 내용이 없어졌을 수 있습니다.',
  unsure: '시간 초과, 5xx, TLS 오류입니다. 죽었다고 판단하지 않았습니다.',
  blocked: '401, 403, 429, 999이거나 봇 차단 화면입니다. 브라우저에서는 열릴 수 있습니다.',
};

/** An archived copy as a link; the archive address does not reference anything on GitHub. */
const copyLink = (url: string): string => `<${url.replace(/[<>\s]/g, (c) => encodeURIComponent(c))}>`;

function entry(result: Result, use: Use): string {
  const lines = [`- ${use.line}행${use.image ? ' (이미지)' : ''}: ${code(use.url)}`];
  if (use.text) lines.push(`  - ${use.image ? '대체 텍스트' : '링크 텍스트'}: ${code(use.text, 120)}`);
  lines.push(`  - 결과: ${code(result.reason)}${result.suspicious ?' (**의심**)' : ''}`);
  if (result.final && result.class !== 'blocked') lines.push(`  - 이동한 주소: ${code(result.final)}`);
  if (result.class === 'dead') {
    const copy = result.archive ? copyLink(result.archive) : result.archive === null ? '없음' : '조회하지 못함';
    lines.push(`  - 보관본: ${copy}`);
  }
  return lines.join('\n');
}

/** One block per post: its heading and its links of one class */
function blocks(results: Result[]): string[] {
  const posts = new Map<string, { title: string; uses: { result: Result; use: Use }[] }>();
  for (const result of results) {
    for (const use of result.uses) {
      const post = posts.get(use.file) ?? { title: use.title, uses: [] };
      post.uses.push({ result, use });
      posts.set(use.file, post);
    }
  }
  return [...posts]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([file, { title, uses }]) => {
      const list = uses.sort((a, b) => a.use.line - b.use.line).map(({ result, use }) => entry(result, use));
      return [`### ${code(title, 150) || code(file)}`, '', code(file), '', ...list].join('\n');
    });
}

/** `max`: the limit of an issue body. What does not fit is counted, the least urgent first. */
export function markdown(report: Report, max = Infinity): string {
  const date = report.createdAt.slice(0, 10);
  const head = [
    '# 바깥 링크 검사',
    '',
    `${date} (UTC)에 글 ${report.posts}개의 바깥 주소 ${report.results.length}개를 확인했습니다.${report.partial ? ' 일부만 검사한 결과입니다.' : ''}`,
    '',
    '| 분류 | 주소 수 |',
    '|---|---|',
    ...CLASSES.map((c) => `| ${NAMES[c]} | ${report.counts[c]} |`),
    `| 검사에서 제외 (예시, 로컬, 비공개 주소) | ${report.skipped.length} |`,
  ].join('\n');

  const parts = [head];
  // Room for the closing note
  let length = head.length + 200;
  let omitted = 0;
  for (const kind of CLASSES) {
    if (kind === 'ok') continue;
    const all = blocks(report.results.filter((r) => r.class === kind));
    if (!all.length) continue;
    let title = `## ${NAMES[kind]} (${report.counts[kind]})\n\n${NOTES[kind]}`;
    for (const block of all) {
      const text = title ? `${title}\n\n${block}` : block;
      if (length + text.length + 2 > max) {
        omitted++;
        continue;
      }
      parts.push(text);
      length += text.length + 2;
      title = '';
    }
  }
  if (omitted) parts.push(`글자 수 제한으로 항목 ${omitted}개를 생략했습니다. 전체는 \`pnpm links:check --report tmp/links.md\`로 확인합니다.`);
  return `${parts.join('\n\n')}\n`;
}

/** For the terminal: the dead links first */
export function text(report: Report): string {
  const lines: string[] = [];
  const plain = (value: string) => value.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ');
  for (const kind of CLASSES) {
    if (kind === 'ok') continue;
    for (const result of report.results.filter((r) => r.class === kind)) {
      lines.push(`${kind.padEnd(7)} ${plain(result.url)}  (${plain(result.reason)})`);
      if (result.final && kind !== 'blocked') lines.push(`        -> ${plain(result.final)}`);
      if (result.archive) lines.push(`        archived: ${plain(result.archive)}`);
      for (const use of result.uses) lines.push(`        ${use.file}:${use.line}`);
    }
  }
  const counts = CLASSES.map((c) => `${report.counts[c]} ${c}`).join(', ');
  lines.push(`${report.results.length} addresses in ${report.posts} posts: ${counts}; ${report.skipped.length} skipped`);
  return lines.join('\n');
}
