import { useId, type ReactNode } from 'react';
import { LANG_NAMES, LANGS, type Lang } from '../../../../src/i18n/langs.ts';
import { descriptionHint, pathHint, splitTags, tagsHint, titleHint, type Hint } from '../post/hints.ts';
import type { Meta } from '../post/post-file.ts';
import type { WikiData } from '../wiki-data.ts';
import { Icon } from './Icon.tsx';
import { PathPicker } from './PathPicker.tsx';

interface FieldProps {
  name: string;
  label: string;
  hint?: Hint;
  /** Stands beside the input */
  after?: ReactNode;
  children: (ids: { id: string; 'aria-describedby': string | undefined }) => ReactNode;
}

function Field({ name, label, hint, after, children }: FieldProps) {
  const id = useId();
  const input = children({ id, 'aria-describedby': hint ? `${id}-hint` : undefined });
  return (
    <div className={`field ${name}`} data-field={name}>
      <label htmlFor={id}>{label}</label>
      {after ? <div className="with-button">{input}{after}</div> : input}
      {hint && (
        <p id={`${id}-hint`} className={hint.isWarning ? 'hint warn' : 'hint'}>
          {hint.isWarning && <Icon name="warning" />}
          <span>{hint.text}</span>
        </p>
      )}
    </div>
  );
}

interface Props {
  meta: Meta;
  /** As typed, with commas and spaces that are not tags yet */
  tagText: string;
  data: WikiData;
  onChange: (change: Partial<Meta>, tagText?: string) => void;
  /** Why the address stays as it is. Without it the post is new. */
  fixedPath?: string | undefined;
  /** A translation has the tags of its Korean post. */
  isTranslation?: boolean;
  /** What stands beside the title, the path of a new post and the tags of an old one */
  after?: { title: ReactNode; path: ReactNode };
  panel?: ReactNode;
}

export function PostForm({ meta, tagText, data, onChange, fixedPath, isTranslation = false, after, panel }: Props) {
  const isFixed = fixedPath !== undefined;
  const lang = after && meta.lang;
  return (
    <div className={isFixed ? 'form published' : 'form'} role="group" aria-label="글 정보">
      <Field name="title" label="제목" hint={titleHint(meta)} after={after?.title}>
        {(ids) => <input {...ids} value={meta.title} autoComplete="off" lang={lang} onChange={(event) => onChange({ title: event.target.value })} />}
      </Field>
      {isFixed ? (
        <Field name="path" label="경로" hint={{ text: fixedPath, isWarning: false }}>
          {(ids) => <input {...ids} value={meta.path} readOnly />}
        </Field>
      ) : (
        <Field name="path" label="경로" hint={pathHint(meta, data.posts)} after={after?.path}>
          {(ids) => <PathPicker {...ids} value={meta.path} posts={data.posts} onChange={(path) => onChange({ path })} />}
        </Field>
      )}
      {!isFixed && (
        <Field name="lang" label="언어">
          {(ids) => (
            <select {...ids} value={meta.lang} onChange={(event) => onChange({ lang: event.target.value as Lang })}>
              {LANGS.map((lang) => (
                <option key={lang} value={lang}>
                  {LANG_NAMES[lang]}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      <Field name="description" label="부제목" hint={descriptionHint(meta)}>
        {(ids) => <input {...ids} value={meta.description} autoComplete="off" lang={lang} onChange={(event) => onChange({ description: event.target.value })} />}
      </Field>
      {isTranslation ? (
        <Field name="tags" label="태그" hint={{ text: '번역은 한국어 글의 태그를 그대로 씁니다', isWarning: false }}>
          {(ids) => <input {...ids} value={tagText} readOnly />}
        </Field>
      ) : (
        <Field name="tags" label="태그" hint={tagsHint(meta, data.tags)} after={isFixed ? after?.path : undefined}>
          {(ids) => (
            <input
              {...ids}
              value={tagText}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="쉼표나 빈칸으로 나눈다"
              onChange={(event) => onChange({ tags: splitTags(event.target.value) }, event.target.value)}
            />
          )}
        </Field>
      )}
      {panel}
    </div>
  );
}
