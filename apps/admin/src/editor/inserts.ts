// Everything that the toolbar, the `/` menu and the keys put into a post. Plain functions from a state to a change.
import { EditorSelection, type EditorState, type TransactionSpec } from '@codemirror/state';

export type Change = (state: EditorState) => TransactionSpec;

const SELECTED = { scrollIntoView: true, userEvent: 'input' } as const;

/** Wraps the selection in a mark, or takes the mark off when it is there. */
export const wrap =
  (mark: string): Change =>
  (state) => ({
    ...state.changeByRange((range) => {
      const size = mark.length;
      const text = state.sliceDoc(range.from, range.to);
      const isSingle = (at: number, step: number): boolean => mark !== '*' || state.sliceDoc(at + Math.min(step, 0), at + Math.max(step, 0)) !== '*';
      const around = state.sliceDoc(range.from - size, range.from) === mark && state.sliceDoc(range.to, range.to + size) === mark;
      // `**` around is bold, not two times italic
      if (around && isSingle(range.from - size, -1) && isSingle(range.to + size, 1)) {
        return {
          changes: [
            { from: range.from - size, to: range.from },
            { from: range.to, to: range.to + size },
          ],
          range: EditorSelection.range(range.from - size, range.to - size),
        };
      }
      if (text.length > size * 2 && text.startsWith(mark) && text.endsWith(mark) && (mark !== '*' || text[1] !== '*')) {
        return {
          changes: [
            { from: range.from, to: range.from + size },
            { from: range.to - size, to: range.to },
          ],
          range: EditorSelection.range(range.from, range.to - size * 2),
        };
      }
      // Spaces inside the mark would leave it as text.
      const from = range.from + (text.length - text.trimStart().length) * Number(!!text.trim());
      const to = text.trim() ? from + text.trim().length : range.to;
      return {
        changes: [
          { from, insert: mark },
          { from: to, insert: mark },
        ],
        range: EditorSelection.range(from + size, to + size),
      };
    }),
    ...SELECTED,
  });

export const link: Change = (state) => {
  const { from, to } = state.selection.main;
  const text = state.sliceDoc(from, to);
  const isAddress = /^(?:https?:\/\/|\/)\S+$/.test(text);
  const label = isAddress || !text ? '링크 글자' : text;
  const address = isAddress ? text : '주소';
  const insert = `[${label}](${address})`;
  const isLabelOpen = isAddress || !text;
  const at = isLabelOpen ? from + 1 : from + label.length + 3;
  return { changes: { from, to, insert }, selection: EditorSelection.range(at, at + (isLabelOpen ? label : address).length), ...SELECTED };
};

export const linkTo =
  (title: string, address: string): Change =>
  (state) => {
    const { from, to } = state.selection.main;
    const label = state.sliceDoc(from, to) || title.replace(/[[\]\\]/g, '\\$&');
    const insert = `[${label}](${address})`;
    return { changes: { from, to, insert }, selection: { anchor: from + insert.length }, ...SELECTED };
  };

const PREFIX = /^(\s*)(?:#{1,6} |[-*+] \[[ xX]\] |[-*+] |\d+[.)] )?/;

/** Starts the selected lines with a mark. Lines that all have it lose it. */
export const prefix =
  (mark: string): Change =>
  (state) => {
    const { from, to } = state.selection.main;
    const lines = [];
    for (let at = state.doc.lineAt(from); ; at = state.doc.line(at.number + 1)) {
      if (at.length || state.doc.lineAt(from).number === state.doc.lineAt(to).number) lines.push(at);
      if (at.to >= to) break;
    }
    const markOf = (i: number): string => (mark === '1. ' ? `${i + 1}. ` : mark);
    const isOn = lines.every((line, i) => (PREFIX.exec(line.text)?.[0] ?? '').trimStart() === markOf(i));
    const changes = state.changes(
      lines.map((line, i) => {
        const [old = '', indent = ''] = PREFIX.exec(line.text) ?? [];
        return { from: line.from + indent.length, to: line.from + old.length, insert: isOn ? '' : markOf(i) };
      }),
    );
    // After a mark that was put at the cursor
    return { changes, selection: state.selection.map(changes, 1), ...SELECTED };
  };

/**
 * Puts a block on lines of its own, with an empty line before and behind it. `«` and `»` stand around the part that is
 * selected afterwards; `§` stands for the text that was selected before.
 */
export const block =
  (template: string): Change =>
  (state) => {
    const { from, to } = state.selection.main;
    const before = state.doc.lineAt(from);
    const after = state.doc.lineAt(to);
    const isBlank = (n: number): boolean => n < 1 || n > state.doc.lines || !state.doc.line(n).text.trim();
    const head = state.sliceDoc(before.from, from).trim() ? '\n\n' : isBlank(before.number - 1) ? '' : '\n';
    const tail = state.sliceDoc(to, after.to).trim() ? '\n\n' : isBlank(after.number + 1) ? '' : '\n';
    // White space that is left of the line would indent the block.
    const start = head === '\n\n' ? from : before.from;
    const chosen = state.sliceDoc(from, to);
    const filled = template.replace(/^(.*)§/gm, (_, lead: string) => (chosen || '«내용»').split('\n').map((line) => lead + line).join('\n'));
    const open = filled.indexOf('«');
    const close = filled.indexOf('»');
    const text = open < 0 ? filled : filled.slice(0, open) + filled.slice(open + 1, close) + filled.slice(close + 1);
    const at = start + head.length;
    const selection = open < 0 ? EditorSelection.cursor(at + text.length) : EditorSelection.range(at + open, at + close - 1);
    return { changes: { from: start, to, insert: head + text + tail }, selection, ...SELECTED };
  };

/** What needs more than a change of the text: a dialog */
export type Dialog = 'post-link' | 'image';

export interface Insert {
  id: string;
  label: string;
  /** Other names to find it by, in Korean and English */
  names: string[];
  hint: string;
  change: Change | Dialog;
}

const alert = (kind: string, label: string, names: string[], hint: string): Insert => ({
  id: kind,
  label,
  names: [...names, kind, '알림', 'alert', 'callout'],
  hint,
  change: block(`> [!${kind.toUpperCase()}]\n> §`),
});

export const ALERTS: Insert[] = [
  alert('note', '알림: 참고', ['참고', '노트'], '결론이나 덧붙일 내용'),
  alert('tip', '알림: 팁', ['팁'], '더 쉬운 방법'),
  alert('important', '알림: 중요', ['중요'], '꼭 알아야 할 내용'),
  alert('warning', '알림: 주의', ['주의', '경고'], '문제가 생길 수 있는 곳'),
  alert('caution', '알림: 위험', ['위험', '금지'], '되돌릴 수 없는 결과'),
];

export const HEADINGS: Insert[] = [
  { id: 'h2', label: '제목 2', names: ['heading 2', 'h2', '큰 제목', '##'], hint: '목차에 나온다', change: prefix('## ') },
  { id: 'h3', label: '제목 3', names: ['heading 3', 'h3', '작은 제목', '###'], hint: '제목 2 아래', change: prefix('### ') },
  { id: 'h4', label: '제목 4', names: ['heading 4', 'h4', '####'], hint: '목차에 나오지 않는다', change: prefix('#### ') },
];

export const LISTS: Insert[] = [
  { id: 'list', label: '목록', names: ['list', 'bullet', 'ul', '점 목록'], hint: '- 항목', change: prefix('- ') },
  { id: 'numbers', label: '번호 목록', names: ['목록', 'numbered list', 'ordered', 'ol', '순서', '절차'], hint: '1. 단계', change: prefix('1. ') },
  { id: 'task', label: '할 일', names: ['체크리스트', 'task', 'todo', 'checklist', 'checkbox'], hint: '- [ ] 항목', change: prefix('- [ ] ') },
];

export const TABLE: Insert = {
  id: 'table', label: '표', names: ['table', '테이블'], hint: '2열 표',
  change: block('| «항목» | 설명 |\n|---|---|\n|  |  |'),
};
export const CODE: Insert = {
  id: 'code', label: '코드', names: ['code', 'code block', '코드 블록', 'fence'], hint: '언어를 적는다',
  change: (state) => block(state.selection.main.empty ? '```«text»\n\n```' : '```«text»\n§\n```')(state),
};
export const MERMAID: Insert = {
  id: 'mermaid', label: 'mermaid 도표', names: ['도표', '다이어그램', 'diagram', 'flowchart', '그림', 'chart'], hint: '순서, 구조, 상태',
  change: block('```mermaid\nflowchart LR\n  A[«시작»] --> B[끝]\n```'),
};
export const LINK: Insert = { id: 'link', label: '링크', names: ['link', 'url', '주소', '외부 링크'], hint: '다른 사이트', change: link };
export const POST_LINK: Insert = {
  id: 'post-link', label: '내부 글 링크', names: ['글 링크', '위키 글', 'post', 'internal link', 'wiki link'], hint: '위키의 글을 찾는다', change: 'post-link',
};
export const LINK_LIST: Insert = {
  id: 'link-list', label: '링크 목록', names: ['link list', 'links', '관련 문서', '참고'], hint: '줄 전체를 누르는 목록',
  change: block('- [«제목»](주소): 짧은 설명\n- [제목](주소): 짧은 설명'),
};
export const DETAILS: Insert = {
  id: 'details', label: '접기', names: ['details', 'toggle', 'summary', '토글', '펼치기', 'collapse'], hint: '누르면 펼쳐진다',
  change: (state) => block(state.selection.main.empty ? '<details>\n<summary>«제목»</summary>\n\n내용\n\n</details>' : '<details>\n<summary>«제목»</summary>\n\n§\n\n</details>')(state),
};
export const IMAGE: Insert = { id: 'image', label: '이미지', names: ['image', 'picture', '사진', '그림', '캡처', 'screenshot'], hint: '파일에서 고른다', change: 'image' };

/** In the order of the `/` menu */
export const INSERTS: Insert[] = [...HEADINGS, ...LISTS, TABLE, CODE, ...ALERTS, MERMAID, LINK, POST_LINK, LINK_LIST, DETAILS, IMAGE];
