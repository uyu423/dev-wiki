// What the model does with the text, in the pane beside it. Nothing here changes the post until a button says so.
import { useState } from 'react';
import type { Kind } from '../../server/ai/write.ts';
import type { DraftJob } from '../../server/api.ts';
import { api } from './api.ts';
import { count, placeTo, useAdmin } from './context.ts';
import { Words } from './Diff.tsx';
import type { Notes } from './drafts.ts';
import { diffWords } from './merge.ts';
import { Waiting, Warning } from './parts.tsx';
import { useQuestion } from './useJob.ts';

/** As many characters as the server takes at once: MAX_TEXT in server/ai/write.ts */
export const LIMIT = 8000;
export type DraftResult = NonNullable<DraftJob['result']>;

interface Props {
  memo: string;
  onMemo: (memo: string) => void;
  /** What is selected in the editor */
  chosen: string;
  isBodyEmpty: boolean;
  /** Of a draft that was put into the text */
  notes: Notes | undefined;
  onForget: () => void;
  onInsert: (draft: DraftResult) => void;
  /** Remembers the place of the selection, which may move while the model answers */
  onBegin: () => void;
  /** False when the text at that place is not the same any more */
  onReplace: (before: string, after: string) => boolean;
  onPickAgain: () => void;
}

/** What a person has to know before trusting a draft */
export function DraftNotes({ notes, unsupported }: { notes: Notes; unsupported?: number }) {
  const { questions, unknownNumbers, calculatedNumbers, removedLinks, sameTopic, isChecked } = notes;
  return (
    <div className="draft-notes">
      {!isChecked && <Warning>메모에 없는 내용이 있는지 확인하지 못했습니다. 메모와 직접 비교하세요.</Warning>}
      {!!unsupported && <Warning>메모에 없는 문장이 {unsupported}개 있습니다. 본문에 넣으면 그 자리를 표시하고 하나씩 보여 줍니다.</Warning>}
      {unknownNumbers.length > 0 && <Warning>메모에 없는 숫자: {unknownNumbers.join(', ')}</Warning>}
      {calculatedNumbers.length > 0 && <p className="hint">메모의 숫자로 계산한 값: {calculatedNumbers.map(({ number, from }) => `${number} (${from})`).join(', ')}</p>}
      {removedLinks.length > 0 && <p className="hint">메모와 위키에 없어서 뺀 주소: {removedLinks.join(', ')}</p>}
      {questions.length > 0 && (
        <>
          <h3>메모에 없어서 쓰지 못한 것</h3>
          <ul>{questions.map((text) => <li key={text}>{text}</li>)}</ul>
        </>
      )}
      {sameTopic.length > 0 && (
        <>
          <h3>같은 주제의 글이 이미 있습니다</h3>
          <p className="hint">새로 쓰는 대신 그 글을 고치는 편이 나을 수 있습니다.</p>
          <ul>{sameTopic.map(({ path, title }) => <li key={path}><a href={placeTo.edit('ko', path)} target="_blank" rel="noopener">{title}<span className="sr"> 새 창</span></a></li>)}</ul>
        </>
      )}
    </div>
  );
}

export function AiPane({ memo, onMemo, chosen, isBodyEmpty, notes, onForget, onInsert, onBegin, onReplace, onPickAgain }: Props) {
  const { say } = useAdmin();
  const [task, setTask] = useState<'draft' | 'refine'>();
  const draft = useQuestion<'draft'>(30, (step) => say(step === 'done' ? '초안이 나왔습니다' : '초안을 쓰지 못했습니다'));
  const refine = useQuestion<'refine'>(20, (step) => say(step === 'done' ? '다듬은 글이 나왔습니다' : '글을 다듬지 못했습니다'));
  const [kind, setKind] = useState<Kind>('wiki');
  const [wish, setWish] = useState('');
  const [target, setTarget] = useState('');
  const [isGone, setGone] = useState(false);

  const startDraft = (): void => {
    setTask('draft');
    say('초안을 쓰기 시작했습니다');
    draft.ask(() => api.draft({ memo, kind }));
  };
  const askRefine = (text: string): void => {
    setGone(false);
    setTask('refine');
    say('글을 다듬기 시작했습니다');
    refine.ask(() => api.refine({ text, wish, kind }));
  };

  // ---- Draft ----
  if (task === 'draft' && (draft.step === 'wait' || draft.step === 'done')) {
    const { job } = draft;
    const result = draft.step === 'done' ? job?.result : undefined;
    const text = result?.body ?? job?.text ?? '';
    const isChecking = job?.step === 'checking';
    return (
      <div className="ai">
        <h2>{result ? '메모로 쓴 초안' : '초안을 쓰는 중'}</h2>
        {!result && (
          <Waiting
            label={isChecking ? '다 쓴 초안을 메모와 비교하고 있습니다. 본문은 계속 쓸 수 있습니다.' : '메모를 읽고 초안을 쓰고 있습니다. 본문은 계속 쓸 수 있습니다.'}
            usual="5~20초" seconds={draft.seconds} slow={draft.slow} onRetry={startDraft} onWait={draft.waitOn}
            onCancel={() => {
              draft.cancel();
              setTask(undefined);
              say('취소했습니다. 메모는 그대로 있습니다.');
            }}
          />
        )}
        {result && (
          <>
            <DraftNotes notes={result} unsupported={result.unsupported.length} />
            {result.notes.filter((note) => !note.startsWith('메모에 없는 내용')).map((note) => <Warning key={note}>{note}</Warning>)}
            <div className="row-actions top">
              <button
                type="button" className="button main"
                onClick={() => {
                  onInsert(result);
                  setTask(undefined);
                  draft.reset();
                }}
              >
                {isBodyEmpty ? '본문에 넣기' : '커서가 있는 곳에 넣기'}
              </button>
              <button type="button" className="button" onClick={startDraft}>다시 쓰기</button>
              <button type="button" className="button" onClick={() => setTask(undefined)}>메모 고치기</button>
            </div>
          </>
        )}
        {text && <pre className="answer" tabIndex={0} aria-label="초안">{result ? <Doubted text={text} places={result.unsupported} /> : text}</pre>}
      </div>
    );
  }

  // ---- Refining ----
  if (task === 'refine' && refine.step === 'wait') {
    return (
      <div className="ai">
        <h2>고른 글을 다듬는 중</h2>
        <Waiting label="본문은 바뀌지 않습니다. 계속 쓸 수 있습니다." usual="2~6초" seconds={refine.seconds} slow={refine.slow} onCancel={refine.cancel} onRetry={() => askRefine(target)} onWait={refine.waitOn} />
        <blockquote className="chosen">{target}</blockquote>
      </div>
    );
  }
  const refined = refine.job?.result;
  if (task === 'refine' && refine.step === 'done' && refined) {
    return (
      <div className="ai">
        <h2>다듬은 글</h2>
        {isGone && <Warning isAlert>그사이 본문에서 이 글이 바뀌었습니다. 바꿀 곳을 다시 고르세요.</Warning>}
        {refined.state === 'same' && <p>고칠 곳을 찾지 못했습니다.</p>}
        {refined.state === 'rejected' && (
          <>
            <Warning isAlert>다듬은 글이 바뀌면 안 되는 것을 바꿔서 쓰지 않았습니다.</Warning>
            <ul>{refined.problems.map(({ message }) => <li key={message}>{message}</li>)}</ul>
          </>
        )}
        {refined.state === 'changed' && <p className="refined">{refined.text}</p>}
        {refined.notes.map((note) => <Warning key={note}>{note}</Warning>)}
        <div className="row-actions top">
          {refined.state === 'changed' && (
            <button
              type="button" className="button main"
              onClick={() => {
                if (onReplace(target, refined.text)) setTask(undefined);
                else setGone(true);
              }}
            >
              이 글로 바꾸기
            </button>
          )}
          <button type="button" className="button" onClick={() => setTask(undefined)}>그대로 두기</button>
        </div>
        {refined.state === 'changed' && (
          <>
            <h3>바뀐 곳</h3>
            <p className="changes"><Words parts={diffWords(target, refined.text)} /></p>
          </>
        )}
        <form className="again" onSubmit={(event) => { event.preventDefault(); askRefine(target); }}>
          <label htmlFor="wish-again">다르게 다듬기</label>
          <div className="with-button">
            <input id="wish-again" value={wish} maxLength={300} autoComplete="off" placeholder="예: 더 짧게, -다로 끝나게" onChange={(event) => setWish(event.target.value)} />
            <button type="submit" className="button">다시 다듬기</button>
          </div>
        </form>
      </div>
    );
  }

  // ---- The two forms ----
  const size = [...memo].length;
  const isDraftable = memo.trim() !== '' && size <= LIMIT;
  const draftForm = (
    <form key="draft" className="ai-form" onSubmit={(event) => { event.preventDefault(); if (isDraftable) startDraft(); }}>
      <h2>메모로 초안 쓰기</h2>
      {draft.step === 'cancelled' && <p className="hint">취소했습니다. 메모는 그대로 있습니다.</p>}
      {draft.step === 'failed' && <Warning isAlert>{draft.problem?.message}. 메모는 그대로 있습니다.</Warning>}
      <label htmlFor="memo">메모</label>
      <textarea id="memo" rows={7} value={memo} aria-describedby="memo-hint" onChange={(event) => onMemo(event.target.value)} />
      <p id="memo-hint" className={size > LIMIT ? 'hint warn' : 'hint'}>
        {size > LIMIT ? `${count(size - LIMIT)}자 줄이세요. ${count(LIMIT)}자까지 보냅니다` : `${count(size)}/${count(LIMIT)}자. 메모에 없는 경험과 수치는 쓰지 않습니다`}
      </p>
      <fieldset className="kinds">
        <legend>글의 성격</legend>
        <label><input type="radio" name="kind" checked={kind === 'wiki'} onChange={() => setKind('wiki')} /><span>위키 <small>답을 찾으러 온 사람에게</small></span></label>
        <label><input type="radio" name="kind" checked={kind === 'blog'} onChange={() => setKind('blog')} /><span>기술 블로그 <small>겪은 일을 따라 읽는 사람에게</small></span></label>
      </fieldset>
      <div className="row-actions">
        <button type="submit" className="button" aria-disabled={!isDraftable}>초안 쓰기</button>
        {draft.step === 'done' && <button type="button" className="button" onClick={() => setTask('draft')}>지난 초안 보기</button>}
      </div>
    </form>
  );
  const isLong = [...chosen].length > LIMIT;
  const refineForm = (
    <form
      key="refine" className="ai-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!chosen.trim() || isLong) return;
        setTarget(chosen);
        onBegin();
        askRefine(chosen);
      }}
    >
      <h2>고른 글 다듬기</h2>
      {refine.step === 'cancelled' && <p className="hint">취소했습니다. 본문은 바뀌지 않았습니다.</p>}
      {refine.step === 'failed' && <Warning isAlert>{refine.problem?.message}. 본문은 바뀌지 않았습니다.</Warning>}
      {chosen.trim() ? (
        <>
          <blockquote className="chosen">{chosen.length > 260 ? `${chosen.slice(0, 260)}…` : chosen}</blockquote>
          {isLong ? (
            <Warning isAlert>{count([...chosen].length)}자를 골랐습니다. 한 번에 {count(LIMIT)}자까지 다듬습니다. {count([...chosen].length - LIMIT)}자 줄여 고르세요.</Warning>
          ) : (
            <p className="hint">{count([...chosen].length)}자를 골랐습니다</p>
          )}
          <label htmlFor="wish">바라는 점 <small>쓰지 않아도 됩니다</small></label>
          <input id="wish" value={wish} maxLength={300} autoComplete="off" placeholder="예: 더 짧게, -다로 끝나게" onChange={(event) => setWish(event.target.value)} />
          <div className="row-actions">
            {/* Different keys: as one element it would turn into the submit button in the middle of the click. */}
            {isLong ? <button key="shorter" type="button" className="button" onClick={onPickAgain}>앞에서부터 {count(LIMIT)}자 안으로 고르기</button> : <button key="refine" type="submit" className="button">다듬기</button>}
          </div>
        </>
      ) : (
        <p>본문에서 다듬을 곳을 고르면 여기에 보입니다.</p>
      )}
    </form>
  );
  return (
    <div className="ai">
      {notes && (
        <section className="ai-form" aria-labelledby="notes-title">
          <h2 id="notes-title">초안에서 확인할 것</h2>
          <DraftNotes notes={notes} />
          <div className="row-actions"><button type="button" className="button" onClick={onForget}>다 확인했습니다</button></div>
        </section>
      )}
      {isBodyEmpty ? [draftForm, refineForm] : [refineForm, draftForm]}
    </div>
  );
}

/** The sentences that the notes do not have, marked in the draft */
function Doubted({ text, places }: { text: string; places: DraftResult['unsupported'] }) {
  const sorted = [...places].sort((a, b) => a.start - b.start);
  let at = 0;
  const out = sorted.flatMap(({ start, end }, i) => {
    if (start < at) return [];
    const parts = [text.slice(at, start), <mark key={i}>{text.slice(start, end)}</mark>];
    at = end;
    return parts;
  });
  return <>{out}{text.slice(at)}</>;
}
