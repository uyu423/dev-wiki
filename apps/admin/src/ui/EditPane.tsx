// The left pane, and the dialogs that put something into the text.
import type { ReactNode } from 'react';
import { postPath } from '../../../../src/lib/urls.ts';
import { apply, runInsert } from '../editor/editor.ts';
import { linkTo } from '../editor/inserts.ts';
import { ImageDialog, PostLinkDialog } from './dialogs.tsx';
import { Toolbar } from './Toolbar.tsx';
import type { Editing, Pane } from './useEditing.ts';

/** `children` stand between the toolbar and the text. */
export function EditPane({ editing, children }: { editing: Editing; children?: ReactNode }) {
  const { view, facts, openDialog, lead } = editing;
  return (
    <section className="pane edit" id="pane-edit" aria-label="편집" onWheel={lead} onPointerMove={lead} onTouchStart={lead} onKeyDownCapture={lead}>
      <Toolbar apply={(change) => view.current && apply(view.current, change)} insert={(insert) => view.current && runInsert(view.current, insert, openDialog)} />
      {children}
      <div className="editor" ref={editing.editorBox} />
      <footer>
        <span>{facts.characters.toLocaleString('ko-KR')}자</span>
        <span>읽는 시간 {facts.minutes}분</span>
        <span className="wide-only">편집기에서 나가기: Esc, Tab</span>
      </footer>
    </section>
  );
}

export function PaneTabs({ tab, onTab }: { tab: Pane; onTab: (tab: Pane) => void }) {
  return (
    <div className="tabs narrow-only" role="tablist" aria-label="화면">
      {(['edit', 'preview'] as const).map((name) => (
        <button
          key={name}
          type="button"
          role="tab"
          id={`tab-${name}`}
          aria-selected={tab === name}
          aria-controls={`pane-${name}`}
          tabIndex={tab === name ? 0 : -1}
          onClick={() => onTab(name)}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            const other = name === 'edit' ? 'preview' : 'edit';
            onTab(other);
            document.getElementById(`tab-${other}`)?.focus();
          }}
        >
          {name === 'edit' ? '편집' : '미리보기'}
        </button>
      ))}
    </div>
  );
}

export function EditDialogs({ editing }: { editing: Editing }) {
  const { open, setOpen, later, images, data, meta, events, view } = editing;
  const file = open?.kind === 'images' ? open.files[open.done] : undefined;
  return (
    <>
      <input
        type="file" accept="image/*" multiple hidden ref={editing.picker} data-picker="image"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          if (files.length) events.files(files, view.current?.state.selection.main.head ?? 0);
        }}
      />
      {open?.kind === 'post-link' && (
        <PostLinkDialog
          posts={data.posts}
          lang={meta.lang}
          onClose={() => {
            setOpen(undefined);
            later((editor) => editor.focus());
          }}
          onChoose={(post) => {
            setOpen(undefined);
            later((editor) => apply(editor, linkTo(post.title, postPath(post.lang, post.path))));
          }}
        />
      )}
      {open?.kind === 'images' && file && (
        <ImageDialog
          key={open.done}
          file={file}
          count={open.files.length > 1 ? ` ${open.done + 1} / ${open.files.length}` : ''}
          isTaken={(name) => [...images.map((image) => image.address), ...Object.keys(data.sizes)].some((address) => address.replace(/\.\w+$/, '') === `/files/${name}`)}
          onInsert={editing.insertImage}
          onClose={editing.nextImage}
        />
      )}
    </>
  );
}
