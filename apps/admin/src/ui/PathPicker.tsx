import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { folderOf } from '../../../../src/lib/site-index.ts';
import { foldersOf, levelOf, pathIn, type Folder } from '../post/folders.ts';
import type { KnownPost } from '../wiki-data.ts';
import { Icon } from './Icon.tsx';

interface Props {
  id: string;
  'aria-describedby': string | undefined;
  /** The whole path. It may be changed from outside at any time; the list follows it. */
  value: string;
  posts: readonly KnownPost[];
  onChange: (path: string) => void;
}

/** Stands for the way back in the list. No folder has this path. */
const UP = '..';

/**
 * A combobox whose list shows one level of folders. The focus stays in the text.
 * The level is not kept here: it is the folder of the value, so both always say the same.
 */
export function PathPicker({ value, posts, onChange, ...ids }: Props) {
  const folders = foldersOf(posts);
  const [isOpen, setOpen] = useState(false);
  /** The value as the keyboard left it. After any other change the last part is no search. */
  const [typed, setTyped] = useState<string>();
  /** Path of the option that the arrow keys are at */
  const [active, setActive] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const isChosen = useRef(false);
  const listId = useId();

  const isTyped = typed === value;
  const level = useMemo(() => levelOf(folders, value, isTyped), [folders, value, isTyped]);
  // A file name that is being typed needs no list.
  const isShown = isOpen && (!isTyped || level.choices.length > 0);
  const options = [...(level.path ? [UP] : []), ...level.choices.map((folder) => folder.path)];
  const at = isShown && active !== undefined ? options.indexOf(active) : -1;

  useLayoutEffect(() => {
    if (!isChosen.current) return;
    isChosen.current = false;
    const field = input.current;
    if (!field) return;
    field.setSelectionRange(value.length, value.length);
    field.scrollLeft = field.scrollWidth;
  }, [value]);
  useEffect(() => {
    if (isShown) void box.current?.scrollIntoView({ block: 'nearest' });
  }, [isShown, level.path]);
  useEffect(() => {
    if (at >= 0) void document.getElementById(`${listId}-${at}`)?.scrollIntoView({ block: 'nearest' });
  }, [at, listId]);

  const close = (): void => {
    setOpen(false);
    setActive(undefined);
  };
  const open = (next?: string): void => {
    setTyped(undefined);
    setOpen(true);
    setActive(next);
  };
  const change = (path: string): void => {
    isChosen.current = true;
    setTyped(undefined);
    onChange(path);
  };
  const enter = (folder: Folder, byKey: boolean): void => {
    change(pathIn(folder.path, level.fileName));
    if (folder.folders) setActive(byKey ? folders.children(folder.path)[0]?.path : undefined);
    else close(); // The file name comes next.
  };
  const leave = (byKey: boolean): void => {
    change(pathIn(folderOf(level.path), level.fileName));
    setActive(byKey ? level.path : undefined);
  };
  const choose = (option: string): void => {
    const folder = level.choices.find(({ path }) => path === option);
    if (folder) enter(folder, true);
    else leave(true);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    // Enter and the arrows belong to the input method while a syllable is open.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const option = options[at];
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isShown) {
        open(folders.children(level.path)[0]?.path ?? (level.path ? UP : undefined));
      } else if (at < 0) {
        setActive(event.key === 'ArrowUp' ? options.at(-1) : (level.choices[0]?.path ?? options[0]));
      } else {
        // Past either end the keys are back in the text.
        setActive(options[event.key === 'ArrowDown' ? at + 1 : at - 1]);
      }
    } else if (event.key === 'Escape' && isShown) {
      event.preventDefault();
      close();
    } else if (event.key === 'Enter' && isShown) {
      event.preventDefault();
      if (option === undefined) close();
      else choose(option);
    } else if (event.key === 'ArrowRight' && option !== undefined && option !== UP) {
      event.preventDefault();
      choose(option);
    } else if (event.key === 'ArrowLeft' && option !== undefined && level.path) {
      event.preventDefault();
      leave(true);
    } else if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      setActive(undefined); // These move the cursor: the keys are in the text again.
    }
  };

  const place = ['전체', ...(level.path ? level.path.split('/') : [])].join(' / ');
  const summary = level.isNew ? '새 폴더입니다' : level.choices.length ? `폴더 ${level.choices.length}개` : '하위 폴더가 없습니다';
  return (
    <div className="path-picker" ref={box} data-folders={folders.size || undefined}>
      <input
        {...ids}
        ref={input}
        role="combobox"
        aria-expanded={isShown}
        aria-autocomplete="list"
        aria-controls={listId}
        aria-activedescendant={at >= 0 ? `${listId}-${at}` : undefined}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        value={value}
        onChange={(event) => {
          setTyped(event.target.value);
          setOpen(true);
          setActive(undefined);
          onChange(event.target.value);
        }}
        onClick={() => (isShown ? setActive(undefined) : open())}
        onKeyDown={onKeyDown}
        onBlur={close}
      />
      <button
        type="button"
        className="tool icon-only"
        tabIndex={-1}
        aria-label="폴더 고르기"
        aria-expanded={isShown}
        aria-controls={listId}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (isShown) close();
          else open();
          input.current?.focus();
        }}
      >
        <Icon name="chevron" />
      </button>
      {/* The focus stays in the text while the list is used with the pointer. */}
      <div className="folders" hidden={!isShown} onMouseDown={(event) => event.preventDefault()}>
        <p className="place">
          <b>{place}</b> <span>{summary}</span>
        </p>
        {/* Another list for each level, which starts at its top. Without the tab stop that lists with a scroll bar have. */}
        <ul key={level.path} id={listId} role="listbox" aria-label={`폴더, ${place}`} tabIndex={-1}>
          {isShown && level.path && (
            <li id={`${listId}-0`} role="option" aria-selected={at === 0} className="up" onClick={() => leave(false)}>
              <Icon name="chevron" />
              <span>위 단계: {folderOf(level.path) || '전체'}</span>
            </li>
          )}
          {isShown &&
            level.choices.map((folder) => {
              const i = options.indexOf(folder.path);
              return (
                <li key={folder.path} id={`${listId}-${i}`} role="option" aria-selected={i === at} onClick={() => enter(folder, false)}>
                  <span className="names">
                    <span>{folder.path.slice(level.path ? level.path.length + 1 : 0)}</span>{' '}
                    {folder.title !== folder.name && <small>{folder.title}</small>}
                  </span>{' '}
                  <small>
                    {folder.folders > 0 && `하위 ${folder.folders}개, `}글 {folder.posts}개
                  </small>{' '}
                  {folder.folders > 0 ? <Icon name="chevron" /> : <i />}
                </li>
              );
            })}
        </ul>
      </div>
      <span className="sr" role="status">
        {isShown && `${place}, ${summary}`}
      </span>
    </div>
  );
}
