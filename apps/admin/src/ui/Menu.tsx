import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from './Icon.tsx';

export interface MenuItem {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
}

interface Props {
  label: ReactNode;
  items: MenuItem[];
  className?: string;
  /** From the toolbar, which has one place in the order of Tab */
  tabIndex?: number;
  align?: 'left' | 'right';
}

/** A button with a list of actions: arrow keys, Home and End, Escape, and the first letter */
export function Menu({ label, items, className = '', tabIndex, align = 'left' }: Props) {
  const [isOpen, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  const entries = (): HTMLButtonElement[] => [...(box.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]') ?? [])];
  useEffect(() => {
    if (!isOpen) return;
    entries()[0]?.focus();
    const onPointer = (event: PointerEvent): void => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    // A press in the preview only shows as the loss of the focus.
    const onBlur = (): void => setOpen(false);
    addEventListener('pointerdown', onPointer);
    addEventListener('blur', onBlur);
    return () => {
      removeEventListener('pointerdown', onPointer);
      removeEventListener('blur', onBlur);
    };
  }, [isOpen]);

  const close = (): void => {
    setOpen(false);
    button.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!isOpen) {
      if (event.key !== 'ArrowDown') return;
      event.preventDefault();
      setOpen(true);
      return;
    }
    // The toolbar around has arrow keys of its own.
    event.stopPropagation();
    const all = entries();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const move = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[event.key];
    if (move !== undefined) {
      event.preventDefault();
      all.at(move % all.length)?.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab') setOpen(false);
  };

  return (
    <div className={`menu ${align} ${className}`} ref={box} onKeyDown={onKeyDown}>
      <button
        type="button"
        className="tool"
        ref={button}
        tabIndex={tabIndex}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? id : undefined}
        onClick={() => setOpen(!isOpen)}
      >
        {label}
        <Icon name="chevron" />
      </button>
      {isOpen && (
        <div role="menu" id={id} className="popup">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                close();
                item.run();
              }}
            >
              <span>{item.label}</span>
              {item.hint && <small>{item.hint}</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
