import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ALERTS, CODE, DETAILS, HEADINGS, IMAGE, INSERTS, link, LINK_LIST, LISTS, MERMAID, POST_LINK, TABLE, wrap, type Change, type Insert } from '../editor/inserts.ts';
import { Icon } from './Icon.tsx';
import { Menu } from './Menu.tsx';

const mod = /Mac|iP/.test(navigator.platform) ? '⌘' : 'Ctrl+';

interface Props {
  apply: (change: Change) => void;
  insert: (insert: Insert) => void;
}

export function Toolbar({ apply, insert }: Props) {
  const box = useRef<HTMLDivElement>(null);
  /** One button takes part in the order of Tab, the arrow keys reach the others. */
  const [current, setCurrent] = useState('bold');
  const index = (id: string): number => (id === current ? 0 : -1);

  const onKeyDown = (event: KeyboardEvent): void => {
    const buttons = [...(box.current?.querySelectorAll<HTMLButtonElement>('.tool') ?? [])].filter((button) => button.checkVisibility());
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: -1 }[event.key];
    if (at < 0 || to === undefined) return;
    event.preventDefault();
    buttons.at(to % buttons.length)?.focus();
  };
  const format = (id: string, label: string, key: string, icon: Parameters<typeof Icon>[0]['name'], change: Change): ReactNode => (
    <button type="button" className="tool icon-only" tabIndex={index(id)} onFocus={() => setCurrent(id)} title={`${label} (${mod}${key})`} aria-label={label} onClick={() => apply(change)}>
      <Icon name={icon} />
    </button>
  );
  const button = (item: Insert, label = item.label, title = item.hint, className = 'wide-only'): ReactNode => (
    <button type="button" className={`tool ${className}`} tabIndex={index(item.id)} onFocus={() => setCurrent(item.id)} title={title} onClick={() => insert(item)}>
      {label}
    </button>
  );
  const menu = (id: string, label: string, items: Insert[], className = 'wide-only'): ReactNode => (
    <div onFocus={() => setCurrent(id)} className={className}>
      <Menu label={label} tabIndex={index(id)} items={items.map((item) => ({ id: item.id, label: item.label, hint: item.hint, run: () => insert(item) }))} />
    </div>
  );

  return (
    <div className="toolbar" role="toolbar" aria-label="서식과 넣기" ref={box} onKeyDown={onKeyDown}>
      {format('bold', '굵게', 'B', 'bold', wrap('**'))}
      {format('italic', '기울임', 'I', 'italic', wrap('*'))}
      {format('inline-code', '코드', 'E', 'code', wrap('`'))}
      {format('link', '링크', 'K', 'link', link)}
      <span className="rule" />
      {menu('headings', '제목', HEADINGS)}
      {menu('lists', '목록', LISTS)}
      {menu('alerts', '알림', ALERTS)}
      <span className="rule wide-only" />
      {button(TABLE)}
      {button(CODE, '코드 블록')}
      {button(MERMAID, '도표', 'mermaid: 순서, 구조, 상태')}
      {button(DETAILS)}
      <span className="rule wide-only" />
      {button(POST_LINK, '글 링크', `위키의 글을 찾는다 (${mod}Shift+K)`)}
      {button(LINK_LIST)}
      {button(IMAGE, IMAGE.label, IMAGE.hint, '')}
      {menu('all', '넣기', INSERTS, 'narrow-only')}
    </div>
  );
}
