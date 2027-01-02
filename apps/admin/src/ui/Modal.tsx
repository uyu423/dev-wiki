import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  /** The heading gets the focus: what the dialog is about is heard, and Enter presses nothing yet. */
  startsAtTitle?: boolean;
}

/** `dialog` of the browser: it keeps the focus inside, closes with Escape and gives the focus back. */
export function Modal({ title, onClose, children, className, startsAtTitle = false }: Props) {
  const box = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  // In the layout phase: the dialog has to be closed before it leaves the page, or the focus is lost.
  useLayoutEffect(() => {
    const dialog = box.current;
    dialog?.showModal();
    if (startsAtTitle) heading.current?.focus();
    return () => dialog?.close();
  }, [startsAtTitle]);
  return (
    <dialog
      ref={box}
      className={className}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id={id} ref={heading} tabIndex={startsAtTitle ? -1 : undefined}>{title}</h2>
      {children}
    </dialog>
  );
}
