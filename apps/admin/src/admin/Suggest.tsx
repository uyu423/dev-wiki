// Suggestions at the fields of a post. They change nothing until one is chosen and put in.
import { useEffect, useState, type ReactNode } from 'react';
import type { Lang } from '../../../../src/i18n/langs.ts';
import type { Draft, Meta } from '../post/post-file.ts';
import { Icon } from '../ui/Icon.tsx';
import { api } from './api.ts';
import { placeName, useAdmin } from './context.ts';
import { Waiting, Warning } from './parts.tsx';
import { useQuestion } from './useJob.ts';

export type HelpField = 'title' | 'path';

interface Props {
  field: HelpField;
  meta: Meta;
  /** The text as it is now */
  draft: () => Draft;
  /** The address of a published post stays. */
  isPathFixed: boolean;
  onApply: (change: Partial<Meta>) => void;
  onClose: () => void;
}
interface OptionProps {
  name: string;
  value: string;
  note: ReactNode;
  isChosen: boolean;
  lang?: Lang;
  onChoose: () => void;
}
const Option = ({ name, value, note, isChosen, lang, onChoose }: OptionProps) => (
  <label className="option">
    <input type="radio" name={name} checked={isChosen} onChange={onChoose} />
    <span>
      <span lang={lang}>{value}</span>
      <small>{note}</small>
    </span>
  </label>
);
const invented = (numbers: string[]): string => (numbers.length ? `, 본문에 없는 숫자: ${numbers.join(', ')}` : '');

export function SuggestPanel({ field, meta, draft, isPathFixed, onApply, onClose }: Props) {
  const { say } = useAdmin();
  const label = field === 'title' ? '제목과 부제목 추천' : isPathFixed ? '태그 추천' : '경로와 태그 추천';
  const heard = (step: 'done' | 'failed'): void => say(step === 'done' ? `${label}이 나왔습니다` : `${label}에 실패했습니다`);
  const titles = useQuestion<'titles'>(20, heard);
  const place = useQuestion<'place'>(20, heard);
  const question = field === 'title' ? titles : place;
  /** Undefined: what is there stays. It may still be typed on while the answer is being read. */
  const [title, setTitle] = useState<string>();
  const [description, setDescription] = useState<string>();
  const [path, setPath] = useState<string>();
  const [tags, setTags] = useState<string[]>();
  const [asked, setAsked] = useState('');
  const why = field === 'title' ? !draft().body.trim() && '본문을 먼저 쓰세요. 본문을 읽고 추천합니다.' : !meta.title.trim() && '제목을 먼저 쓰세요. 제목을 보고 추천합니다.';
  /** What the model was told, to see whether it is still so */
  const basis = (): string => (field === 'title' ? draft().body : `${meta.title}\n${meta.description}`);
  const ask = (): void => {
    setAsked(basis());
    say(`${label}을 시작했습니다`);
    if (field === 'title') titles.ask(() => api.titles({ lang: meta.lang, body: draft().body }));
    else place.ask(() => api.place({ title: meta.title, description: meta.description }));
  };
  // Opened by its button: it asks at once.
  useEffect(() => {
    if (!why) ask();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const found = titles.job?.result;
  const where = place.job?.result;
  const chosenTitle = title ?? (meta.title || found?.titles[0]?.text);
  const chosenDescription = description ?? (meta.description || found?.descriptions[0]?.text);
  const chosenPath = path ?? (meta.path || where?.paths[0]?.path);
  // New tags are not chosen at first: a wiki with a tag for each post has none that helps.
  const chosenTags = tags ?? where?.tags.filter(({ isNew }) => !isNew).map(({ tag }) => tag) ?? [];
  const apply = (): void => {
    if (field === 'title') onApply({ title: title ?? (draft().title || chosenTitle || ''), description: description ?? (draft().description || chosenDescription || '') });
    else onApply({ ...(!isPathFixed && { path: path ?? (draft().path || chosenPath || '') }), tags: chosenTags });
  };

  return (
    <div
      className={`help ${field}`}
      role="group"
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="help-head">
        <h2>{label}</h2>
        <button type="button" className="tool icon-only" aria-label="추천 닫기" onClick={onClose}><Icon name="close" /></button>
      </div>
      {why && question.step === 'idle' ? (
        <p>{why}</p>
      ) : question.step === 'failed' ? (
        <>
          <Warning isAlert>{question.problem?.message}</Warning>
          <div className="row-actions"><button type="button" className="button" onClick={ask}>다시 하기</button></div>
        </>
      ) : question.step !== 'done' ? (
        <Waiting
          label={field === 'title' ? '본문을 읽고 제목과 부제목을 고르는 중입니다' : '제목에 맞는 폴더와 태그를 찾는 중입니다'}
          usual="2~4초" seconds={question.seconds} slow={question.slow} onCancel={onClose} onRetry={ask} onWait={question.waitOn}
        />
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            apply();
          }}
        >
          <div className="help-body">
            {asked !== basis() && <Warning isAlert>추천을 부탁한 뒤에 {field === 'title' ? '본문' : '제목이나 부제목'}이 바뀌었습니다.</Warning>}
            {found && (
              <>
                <fieldset>
                  <legend>제목</legend>
                  {meta.title && <Option name="title" value={meta.title} lang={meta.lang} note={`지금 쓴 것, ${[...meta.title].length}자`} isChosen={chosenTitle === meta.title} onChoose={() => setTitle(undefined)} />}
                  {found.titles.filter(({ text }) => text !== meta.title).map(({ text, length, fits, unknownNumbers }) => (
                    <Option key={text} name="title" value={text} lang={meta.lang} note={`${length}자${fits ? '' : ', 알맞은 길이가 아님'}${invented(unknownNumbers)}`} isChosen={chosenTitle === text} onChoose={() => setTitle(text)} />
                  ))}
                </fieldset>
                <fieldset>
                  <legend>부제목</legend>
                  {meta.description && <Option name="description" value={meta.description} lang={meta.lang} note={`지금 쓴 것, ${[...meta.description].length}자`} isChosen={chosenDescription === meta.description} onChoose={() => setDescription(undefined)} />}
                  {found.descriptions.filter(({ text }) => text !== meta.description).map(({ text, length, fits, unknownNumbers }) => (
                    <Option key={text} name="description" value={text} lang={meta.lang} note={`${length}자${fits ? '' : ', 알맞은 길이가 아님'}${invented(unknownNumbers)}`} isChosen={chosenDescription === text} onChoose={() => setDescription(text)} />
                  ))}
                </fieldset>
              </>
            )}
            {where && !isPathFixed && (
              <fieldset>
                <legend>경로</legend>
                {meta.path && !where.paths.some((other) => other.path === meta.path) && (
                  <Option name="path" value={meta.path} note={`지금 쓴 것, ${placeName(meta.path) || '분류 없음'}`} isChosen={chosenPath === meta.path} onChoose={() => setPath(undefined)} />
                )}
                {where.paths.map((one) => (
                  <Option key={one.path} name="path" value={one.path} note={`${placeName(one.path)}, 같은 폴더에 글 ${one.postsInFolder}개`} isChosen={chosenPath === one.path} onChoose={() => setPath(one.path)} />
                ))}
                {!where.paths.length && !meta.path && <p>알맞은 경로를 찾지 못했습니다. 직접 쓰세요.</p>}
              </fieldset>
            )}
            {where && (
              <fieldset>
                <legend>태그 <small>{chosenTags.length}개 고름, 알맞은 수 3~6개</small></legend>
                <div className="tag-options">
                  {where.tags.map(({ tag, posts, isNew }) => (
                    <label className={isNew ? 'option fresh' : 'option'} key={tag}>
                      <input type="checkbox" checked={chosenTags.includes(tag)} onChange={(event) => setTags(where.tags.map((one) => one.tag).filter((other) => (other === tag ? event.target.checked : chosenTags.includes(other))))} />
                      <span><span>{tag}</span> <small>{isNew ? '새 태그' : `글 ${posts}개`}</small></span>
                    </label>
                  ))}
                </div>
                <p className="hint">{where.tags.some(({ isNew }) => isNew) ? '새 태그는 이 글이 처음 씁니다. 비슷한 태그가 있으면 있는 것을 고르세요.' : '고른 태그가 지금 태그를 대신합니다.'}</p>
              </fieldset>
            )}
          </div>
          <div className="actions">
            <button type="button" className="button" onClick={ask}>다시 추천</button>
            <button type="submit" className="button main">고른 것 넣기</button>
          </div>
        </form>
      )}
    </div>
  );
}
