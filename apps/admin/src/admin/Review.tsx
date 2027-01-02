// Reading a translation beside the Korean text, correcting it, and deciding about what a person wrote before.
import { useEffect, useRef, useState } from 'react';
import { LANG_NAMES, type Lang } from '../../../../src/i18n/langs.ts';
import type { Target } from '../../server/ai/index.ts';
import type { ProposedPart, TranslationPart } from '../../server/api.ts';
import { Icon } from '../ui/Icon.tsx';
import type { Problem } from './api.ts';
import { Words as Changes } from './Diff.tsx';
import { describeFinding, whereOf } from './findings.ts';
import { diffWords } from './merge.ts';
import { Lite, Warning } from './parts.tsx';
import { nameOf, partsOf, type Fixes, type Words } from './pull-state.ts';
import { canForce } from './SaveDialog.tsx';

export interface Reading {
  lang: Target;
  text: Words;
  /** In the pull request. Before that it can be read, but not corrected. */
  isSaved: boolean;
  isRead: boolean;
  notes: string[];
}
export interface Correcting {
  isBusy: boolean;
  problem: Problem | undefined;
}
interface Props {
  korean: Words;
  readings: Reading[];
  lang: Lang;
  onLang: (lang: Target) => void;
  onRead: (reading: Reading, isRead: boolean) => void;
  fixes: Fixes | undefined;
  onFixes: (lang: Lang, fixes: Fixes | undefined) => void;
  saving: Correcting;
  onSave: (reading: Reading, edits: Record<number, string>, isForced: boolean) => void;
}

const nameOfPart = (i: number): string => (i === 0 ? '제목' : i === 1 ? '부제목' : `${i - 1}번째 문단`);

export function Review({ korean, readings, lang, onLang, onRead, fixes, onFixes, saving, onSave }: Props) {
  const [open, setOpen] = useState<number>();
  const [text, setText] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const reading = readings.find((other) => other.lang === lang) ?? readings[0]!;
  const name = nameOf(reading.text);
  useEffect(() => setOpen(undefined), [reading.lang]);

  const source = partsOf(korean);
  const target = partsOf(reading.text);
  const isOther = !!fixes && fixes.of !== name;
  const edits = fixes && !isOther ? fixes.edits : {};
  const waiting = Object.keys(edits).length;
  const now = (i: number): string => edits[i] ?? target[i] ?? '';
  const close = (i: number): void => {
    setOpen(undefined);
    setTimeout(() => list.current?.querySelector<HTMLElement>(`[data-edit="${i}"]`)?.focus());
  };
  const keep = (i: number): void => {
    const { [i]: _, ...others } = edits;
    onFixes(reading.lang, { of: name, edits: text.trim() && text.trim() !== target[i] ? { ...others, [i]: text } : others });
    close(i);
  };
  const findings = saving.problem?.details.findings?.filter(({ severity }) => severity === 'error') ?? [];

  return (
    <>
      <div className="review-bar">
        <div role="group" aria-label="읽을 번역" className="review-langs">
          {readings.map((other) => (
            <button key={other.lang} type="button" aria-pressed={other === reading} onClick={() => onLang(other.lang)}>
              {LANG_NAMES[other.lang]}
              <small lang="ko">{other.isRead ? '읽음' : '읽지 않음'}</small>
            </button>
          ))}
        </div>
        {waiting > 0 ? (
          <button type="button" className="button main" aria-disabled={saving.isBusy} onClick={() => !saving.isBusy && onSave(reading, edits, false)}>
            {saving.isBusy ? '저장하는 중' : `고친 ${waiting}곳 PR에 저장`}
          </button>
        ) : (
          <button type="button" className="tool toggle read" aria-pressed={reading.isRead} onClick={() => onRead(reading, !reading.isRead)}>
            <span className="box">{reading.isRead && <Icon name="check" />}</span>
            {LANG_NAMES[reading.lang]} 다 읽음
          </button>
        )}
      </div>
      {saving.problem && !saving.isBusy && (
        <div className="review-note">
          <Warning isAlert>{saving.problem.message}. 고친 번역은 이 브라우저에 그대로 있습니다.</Warning>
          {findings.length > 0 && <ul>{findings.map((finding, i) => <li key={i}><b>{whereOf(finding)}</b> {describeFinding(finding)}</li>)}</ul>}
          {findings.length > 0 && canForce(findings) && (
            <div className="row-actions"><button type="button" className="button" onClick={() => onSave(reading, edits, true)}>{findings.some(({ id }) => id) ? '확인했음, 저장' : '고치지 않고 저장'}</button></div>
          )}
        </div>
      )}
      {waiting > 0 && !saving.problem && <p className="hint pending">저장하면 검사를 다시 합니다(약 3분). 더 고칠 곳이 있으면 함께 고치세요.</p>}
      {!reading.isSaved && <p className="hint pending">아직 PR에 저장하지 않은 번역입니다. 저장되면 고칠 수 있습니다.</p>}
      {reading.notes.length > 0 && <div className="review-note">{reading.notes.map((note) => <Warning key={note}>{note}</Warning>)}</div>}
      {isOther && (
        <div className="review-note">
          <Warning>고치던 번역이 그사이 바뀌었습니다. 고친 글을 자동으로 넣지 않았습니다.</Warning>
          <details>
            <summary>고치던 글 {Object.keys(fixes.edits).length}곳 보기</summary>
            <ul>{Object.entries(fixes.edits).map(([i, edit]) => <li key={i}><b>{nameOfPart(Number(i))}</b> <span lang={reading.lang}>{edit}</span></li>)}</ul>
            <button type="button" className="button" onClick={() => onFixes(reading.lang, undefined)}>지우기</button>
          </details>
        </div>
      )}
      {source.length !== target.length && <p className="hint pending">원문과 번역의 문단 수가 달라서 아래쪽은 짝이 맞지 않을 수 있습니다.</p>}
      <div className="pairs" ref={list}>
        <div className="pair pair-head wide-only" aria-hidden="true"><span>한국어 원문</span><span>{LANG_NAMES[reading.lang]}</span></div>
        {Array.from({ length: Math.max(source.length, target.length) }, (_, i) => (
          <div className={`pair${i === 0 ? ' pair-title' : ''}${i in edits ? ' edited' : ''}`} key={i}>
            <div className="source" lang="ko">{source[i] !== undefined && <Lite text={source[i]} />}</div>
            <div className="target" lang={reading.lang}>
              {open === i ? (
                <form onSubmit={(event) => { event.preventDefault(); keep(i); }}>
                  <textarea
                    aria-label={`${LANG_NAMES[reading.lang]} ${nameOfPart(i)}`} autoFocus value={text} rows={Math.max(3, Math.ceil(now(i).length / 46) + 1)}
                    onChange={(event) => setText(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Escape' && !event.nativeEvent.isComposing) close(i); }}
                  />
                  <div className="row-actions" lang="ko">
                    <button type="submit" className="button main">고치기</button>
                    <button type="button" className="button" onClick={() => close(i)}>취소</button>
                  </div>
                </form>
              ) : (
                target[i] !== undefined && (
                  <>
                    <div><Lite text={now(i)} /></div>
                    {reading.isSaved && (
                      <button
                        type="button" className="tool icon-only" lang="ko" data-edit={i} aria-label={`${nameOfPart(i)} 고치기`} title="고치기"
                        onClick={() => {
                          setText(now(i));
                          setOpen(i);
                        }}
                      >
                        <Icon name="edit" />
                      </button>
                    )}
                  </>
                )
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

interface ChooseProps {
  part: TranslationPart & { proposed: ProposedPart[] };
  isBusy: boolean;
  onTake: (at: number[] | 'all') => void;
}
/** A person wrote these sections, and their Korean text has changed since. The model only proposes. */
export function Choose({ part: { lang, proposed }, isBusy, onTake }: ChooseProps) {
  const [chosen, setChosen] = useState<Record<number, 'mine' | 'new'>>({});
  const isWhole = proposed.some(({ at }) => at === undefined);
  const open = proposed.filter((_, i) => !chosen[i]).length;
  return (
    <form
      className="conflict"
      onSubmit={(event) => {
        event.preventDefault();
        if (open || isBusy) return;
        const taken = proposed.flatMap(({ at }, i) => (chosen[i] === 'new' ? [at] : []));
        onTake(isWhole ? (taken.length ? 'all' : []) : taken.filter((at) => at !== undefined));
      }}
    >
      <h2>직접 쓴 {LANG_NAMES[lang]} 번역 {proposed.length}곳</h2>
      <p className="muted">한국어 원문이 바뀌었지만 직접 고친 번역이라서 덮어쓰지 않았습니다. 남길 글을 고르세요.</p>
      {proposed.map(({ source, text, proposal }, i) => (
        <fieldset key={i}>
          <legend>{isWhole ? '글 전체' : `${i + 1}번째`}</legend>
          {source && <details><summary>지금 한국어 원문</summary><p className="chosen">{source}</p></details>}
          <label className="side">
            <input type="radio" name={`choose-${i}`} checked={chosen[i] === 'mine'} onChange={() => setChosen({ ...chosen, [i]: 'mine' })} />
            <span className="side-title"><b>직접 쓴 번역</b> <small>그대로 둠</small></span>
            <span className="side-text" lang={lang}>{text}</span>
          </label>
          {proposal === undefined ? (
            <p className="hint">AI가 이곳의 새 번역을 만들지 못했습니다.</p>
          ) : (
            <label className="side">
              <input type="radio" name={`choose-${i}`} checked={chosen[i] === 'new'} onChange={() => setChosen({ ...chosen, [i]: 'new' })} />
              <span className="side-title"><b>AI가 제안한 번역</b> <small>바탕색이 있는 글이 바뀐 부분</small></span>
              <span className="side-text" lang={lang}><Changes parts={diffWords(text, proposal)} only="add" /></span>
            </label>
          )}
        </fieldset>
      ))}
      <div className="row-actions">
        <span className="muted" role="status">{open ? `${open}곳 남음` : '모두 골랐습니다'}</span>
        <button type="submit" className="button main" aria-disabled={open > 0 || isBusy}>고른 대로 하기</button>
      </div>
    </form>
  );
}
