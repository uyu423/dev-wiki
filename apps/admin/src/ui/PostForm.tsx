import { useId, useMemo, type ReactNode } from 'react';
import { LANG_NAMES, LANGS, type Lang } from '../../../../src/i18n/langs.ts';
import { ancestry, folderOf } from '../../../../src/lib/site-index.ts';
import { descriptionHint, pathHint, splitTags, tagsHint, titleHint, type Hint } from '../post/hints.ts';
import type { Meta } from '../post/post-file.ts';
import type { WikiData } from '../wiki-data.ts';
import { Icon } from './Icon.tsx';

interface FieldProps {
  name: string;
  label: string;
  hint?: Hint;
  children: (ids: { id: string; 'aria-describedby': string | undefined }) => ReactNode;
}

function Field({ name, label, hint, children }: FieldProps) {
  const id = useId();
  return (
    <div className={`field ${name}`}>
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-describedby': hint ? `${id}-hint` : undefined })}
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
}

export function PostForm({ meta, tagText, data, onChange }: Props) {
  const folders = useMemo(() => [...new Set(data.posts.flatMap((post) => ancestry(folderOf(post.path))))].sort(), [data]);
  return (
    <div className="form" role="group" aria-label="글 정보">
      <Field name="title" label="제목" hint={titleHint(meta)}>
        {(ids) => <input {...ids} value={meta.title} autoComplete="off" onChange={(event) => onChange({ title: event.target.value })} />}
      </Field>
      <Field name="path" label="경로" hint={pathHint(meta, data.posts)}>
        {(ids) => (
          <>
            <input {...ids} value={meta.path} list="folders" autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={(event) => onChange({ path: event.target.value })} />
            <datalist id="folders">
              {folders.map((folder) => (
                <option key={folder} value={`${folder}/`} />
              ))}
            </datalist>
          </>
        )}
      </Field>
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
      <Field name="description" label="부제목" hint={descriptionHint(meta)}>
        {(ids) => <input {...ids} value={meta.description} autoComplete="off" onChange={(event) => onChange({ description: event.target.value })} />}
      </Field>
      <Field name="tags" label="태그" hint={tagsHint(meta, data.tags)}>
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
    </div>
  );
}
