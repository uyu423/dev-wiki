import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { recall, remember } from './settings.ts';

const MIN = 25;
const MAX = 75;
const clamp = (value: number): number => Math.min(MAX, Math.max(MIN, Math.round(value * 10) / 10));

/** Two panes with a border that is moved with the pointer or the arrow keys. */
export function Split({ left, right, tab }: { left: ReactNode; right: ReactNode; tab: 'edit' | 'preview' }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(() => clamp(Number(recall('split')) || 50));
  const [isMoving, setMoving] = useState(false);
  const choose = (value: number): void => {
    setSize(clamp(value));
    remember('split', String(clamp(value)));
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    const to = { ArrowLeft: size - 2, ArrowRight: size + 2, Home: MIN, End: MAX, Enter: 50 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    choose(to);
  };
  const onPointerMove = (event: PointerEvent): void => {
    const area = box.current?.getBoundingClientRect();
    if (isMoving && area) choose(((event.clientX - area.left) / area.width) * 100);
  };
  return (
    <div className={`split ${tab}${isMoving ? ' moving' : ''}`} ref={box} style={{ '--left': `${size}%` } as React.CSSProperties}>
      {left}
      <div
        className="border"
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label="편집기 너비"
        aria-valuenow={Math.round(size)}
        aria-valuemin={MIN}
        aria-valuemax={MAX}
        title="끌거나 ← →로 너비를 바꾼다. 두 번 누르면 반으로 나눈다"
        onKeyDown={onKeyDown}
        onDoubleClick={() => choose(50)}
        onPointerDown={(event) => {
          // With the capture the preview does not take the movement.
          event.currentTarget.setPointerCapture(event.pointerId);
          setMoving(true);
        }}
        onPointerMove={onPointerMove}
        onPointerUp={() => setMoving(false)}
        onPointerCancel={() => setMoving(false)}
      />
      {right}
    </div>
  );
}
