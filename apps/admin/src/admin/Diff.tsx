import { Fragment, useMemo, useState, type ReactNode } from 'react';
import type { Draft, Meta } from '../post/post-file.ts';
import { Icon } from '../ui/Icon.tsx';
import type { Choice, FieldClash, Mark } from './drafts.ts';
import { changesIn, diffLines, diffWords, type Part } from './merge.ts';

/** One text with what was added and taken away marked in it */
export const Words = ({ parts, only }: { parts: Part[]; only?: 'add' | 'del' }) => (
  <>
    {parts.map((part, i) => {
      if (part.kind === 'same') return <Fragment key={i}>{part.text}</Fragment>;
      if (only && part.kind !== only) return null;
      return part.kind === 'add' ? <ins key={i}>{part.text}</ins> : <del key={i}>{part.text}</del>;
    })}
  </>
);

interface Line {
  kind: 'same' | 'add' | 'del';
  text: string;
  words?: Part[];
  /** Line in the text of the editor */
  at?: number;
}
function linesOf(before: string, after: string): Line[] {
  const lines: Line[] = [];
  let at = 0;
  for (const part of diffLines(before, after)) lines.push({ ...part, ...(part.kind !== 'del' && { at: ++at }) });
  // A deleted line and the added one that took its place are compared word by word.
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.kind !== 'del') continue;
    let end = i;
    while (lines[end]?.kind === 'del') end++;
    for (let n = 0; i + n < end && lines[end + n]?.kind === 'add'; n++) {
      const words = diffWords(lines[i + n]!.text, lines[end + n]!.text);
      if (words.some(({ kind, text }) => kind === 'same' && text.trim())) lines[i + n]!.words = lines[end + n]!.words = words;
    }
    i = end;
  }
  return lines;
}
/** Equal lines that stay around a change */
const CONTEXT = 2;

const FIELDS = [['title', '제목'], ['description', '부제목'], ['tags', '태그']] as const;
const FIELD_NAMES = Object.fromEntries(FIELDS) as Record<FieldClash['name'], string>;
const changedFields = (before: Meta, after: Meta): (typeof FIELDS)[number][] => FIELDS.filter(([name]) => String(before[name]) !== String(after[name]));
export const changesOf = (before: Draft, after: Draft): number => changedFields(before, after).length + changesIn(before.body, after.body);

export function DiffView({ before, after }: { before: Draft; after: Draft }) {
  const lines = useMemo(() => linesOf(before.body, after.body), [before.body, after.body]);
  const [open, setOpen] = useState<number[]>([]);
  const fields = changedFields(before, after);
  const isChanged = before.body !== after.body;
  if (!fields.length && !isChanged) return <p className="pane-note">게시된 글과 같습니다. 고치면 바뀐 곳이 여기에 보입니다.</p>;

  const out: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.kind !== 'same') {
      out.push(<Row key={i} line={line} />);
      continue;
    }
    const start = i;
    let end = i;
    while (lines[end]?.kind === 'same') end++;
    const from = i === 0 ? 0 : i + CONTEXT;
    const to = end === lines.length ? end : end - CONTEXT;
    const isFolded = to - from > 3 && !open.includes(start);
    for (let n = i; n < (isFolded ? from : end); n++) out.push(<Row key={n} line={lines[n]!} />);
    if (isFolded) {
      out.push(
        <button type="button" key={`fold-${i}`} className="fold-lines" onClick={() => setOpen([...open, start])}>
          <Icon name="chevron" />
          같은 줄 {to - from}개 펼치기
        </button>,
      );
      for (let n = to; n < end; n++) out.push(<Row key={n} line={lines[n]!} />);
    }
    i = end - 1;
  }
  return (
    <div className="diff">
      <p className="legend">
        <span><del>지운 글</del></span>
        <span><ins>더한 글</ins></span>
        <span className="muted">줄 번호는 지금 쓰는 글 기준입니다</span>
      </p>
      {fields.map(([name, label]) => (
        <div className="diff-field" key={name}>
          <span className="muted">{label}</span>
          <p><Words parts={diffWords([before[name]].flat().join(', '), [after[name]].flat().join(', '))} /></p>
        </div>
      ))}
      {isChanged && <div className="lines">{out}</div>}
    </div>
  );
}

const SIGN = { same: '', add: '+', del: '-' };
const SPOKEN = { same: '', add: '더한 줄: ', del: '지운 줄: ' };
const Row = ({ line }: { line: Line }) => (
  <div className={`line ${line.kind}`}>
    <span className="n" aria-hidden="true">{line.at}</span>
    <span className="sign" aria-hidden="true">{SIGN[line.kind]}</span>
    <span className="text">
      {SPOKEN[line.kind] && <span className="sr">{SPOKEN[line.kind]}</span>}
      {line.words && line.kind !== 'same' ? <Words parts={line.words} only={line.kind} /> : line.text}
    </span>
  </div>
);

interface ConflictProps {
  spots: Mark[];
  clashes: FieldClash[];
  merges: { mine: number; theirs: number };
  onSpot: (mark: Mark, choice: Choice) => void;
  onField: (clash: FieldClash, choice: 'mine' | 'theirs') => void;
  onShow: (mark: Mark) => void;
}
/** Only what both sides changed. The rest is brought together already. */
export function ConflictView({ spots, clashes, merges, onSpot, onField, onShow }: ConflictProps) {
  const total = spots.length + clashes.length;
  const side = (group: string, title: string, note: string, base: string, text: string, isChosen: boolean, choose: () => void): ReactNode => (
    <label className="side">
      <input type="radio" name={group} checked={isChosen} onChange={choose} />
      <span className="side-title"><b>{title}</b> <small>{note}</small></span>
      <span className="side-text">{text ? <Words parts={diffWords(base, text)} only="add" /> : <span className="muted">지움</span>}</span>
    </label>
  );
  return (
    <div className="conflict">
      <h2>겹친 곳 {total}개</h2>
      <p className="muted">두 사람이 같은 곳을 다르게 고쳤습니다. 남길 글을 고르면 본문에 넣습니다. 바탕색이 있는 글이 새로 바뀐 부분입니다.</p>
      {clashes.map((clash) => (
        <fieldset key={clash.name}>
          <legend>{FIELD_NAMES[clash.name]}</legend>
          {side(clash.name, '내가 쓴 글', '이 브라우저', clash.theirs, clash.mine, clash.choice === 'mine', () => onField(clash, 'mine'))}
          {side(clash.name, 'GitHub의 글', '다른 곳에서 바뀜', clash.mine, clash.theirs, clash.choice === 'theirs', () => onField(clash, 'theirs'))}
        </fieldset>
      ))}
      {spots.map((mark, i) => {
        const { base, mine, theirs, choice } = mark.spot!;
        return (
          <fieldset key={mark.id}>
            <legend>본문 {i + 1}번째</legend>
            {side(mark.id, '내가 쓴 글', '이 브라우저', base || theirs, mine, choice === 'mine', () => onSpot(mark, 'mine'))}
            {side(mark.id, 'GitHub의 글', '다른 곳에서 바뀜', base || mine, theirs, choice === 'theirs', () => onSpot(mark, 'theirs'))}
            <label className="side">
              <input type="radio" name={mark.id} checked={choice === 'both'} onChange={() => onSpot(mark, 'both')} />
              <span className="side-title"><b>둘 다 넣고 직접 고치기</b></span>
            </label>
            <div className="row-actions"><button type="button" className="button" onClick={() => onShow(mark)}>본문에서 보기</button></div>
          </fieldset>
        );
      })}
      {merges.mine + merges.theirs > 0 && (
        <>
          <h2>겹치지 않은 곳</h2>
          <ul>
            {merges.mine > 0 && <li>내가 고친 {merges.mine}곳은 그대로 있습니다.</li>}
            {merges.theirs > 0 && <li>GitHub에서 바뀐 {merges.theirs}곳을 가져왔습니다.</li>}
          </ul>
        </>
      )}
    </div>
  );
}
