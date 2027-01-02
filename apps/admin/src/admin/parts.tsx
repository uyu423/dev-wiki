// Pieces that several screens of the admin are made of.
import { useEffect, useRef, type ReactNode } from 'react';
import { Icon, type IconName } from '../ui/Icon.tsx';
import { useAdmin } from './context.ts';

export const GitHubMark = () => (
  <svg className="icon github" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 2C6.480 2 2 6.580 2 12.250c0 4.530 2.870 8.370 6.840 9.730.500.090.680-.220.680-.490v-1.710c-2.780.620-3.370-1.370-3.370-1.370-.450-1.180-1.110-1.500-1.110-1.500-.910-.640.070-.620.070-.620 1 .070 1.530 1.060 1.530 1.060.890 1.560 2.340 1.110 2.910.850.090-.660.350-1.110.630-1.370-2.220-.260-4.560-1.140-4.560-5.070 0-1.120.390-2.030 1.030-2.750-.100-.260-.450-1.300.100-2.710 0 0 .840-.270 2.750 1.050a9.300 9.300 0 0 1 5 0c1.910-1.320 2.750-1.050 2.750-1.050.550 1.410.200 2.450.100 2.710.640.720 1.030 1.630 1.030 2.750 0 3.940-2.340 4.810-4.570 5.060.360.320.680.940.680 1.900v2.810c0 .270.180.590.690.490A10.140 10.140 0 0 0 22 12.250C22 6.580 17.520 2 12 2z" />
  </svg>
);

type Tone = 'bad' | 'wait' | 'good' | 'plain';
const TONE_ICONS: Record<Tone, IconName> = { bad: 'warning', wait: 'clock', good: 'check', plain: 'circle' };

/** A message that belongs to the whole screen and stays until its cause is gone */
export function Banner({ tone, title, children, actions }: { tone: Tone; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={`banner ${tone}`} role={tone === 'bad' ? 'alert' : 'status'}>
      <Icon name={TONE_ICONS[tone]} />
      <div className="banner-text">
        <strong>{title}</strong>
        {children}
      </div>
      {actions && <div className="banner-actions">{actions}</div>}
    </div>
  );
}

/** The session is over. What was written stays, and the login leads back here. */
export function LoggedOut({ children }: { children: ReactNode }) {
  const { isLoggedOut, login } = useAdmin();
  if (!isLoggedOut) return null;
  return (
    <Banner tone="bad" title="로그인이 끝났습니다" actions={<button type="button" className="button" onClick={() => login()}>다시 로그인</button>}>
      <p>{children}</p>
    </Banner>
  );
}

/** Always the same line where something went wrong: the text is not lost. */
export const Safe = ({ text }: { text: string }) => (
  <p className="safe">
    <Icon name="check" />
    <span>{text}</span>
  </p>
);

export const Warning = ({ children, isAlert = false }: { children: ReactNode; isAlert?: boolean }) => (
  <p className="hint warn" role={isAlert ? 'alert' : undefined}>
    <Icon name="warning" />
    <span>{children}</span>
  </p>
);

interface WaitingProps {
  label: string;
  usual: string;
  seconds: number;
  /** From here on it says that no answer came. */
  slow: number;
  onCancel: () => void;
  onRetry: () => void;
  onWait: () => void;
}
/** Work of the model that is under way */
export function Waiting({ label, usual, seconds, slow, onCancel, onRetry, onWait }: WaitingProps) {
  const isSlow = seconds >= slow;
  const box = useRef<HTMLDivElement>(null);
  // The button that began it is gone. Whoever has gone on writing keeps the focus.
  useEffect(() => {
    if (!document.activeElement || document.activeElement === document.body) box.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="waiting" ref={box} tabIndex={-1}>
      {isSlow ? (
        <>
          <Warning isAlert>오래 걸리고 있습니다. {Math.floor(slow)}초가 지났습니다. 쓰던 글은 그대로 있습니다.</Warning>
          <div className="row-actions">
            <button type="button" className="button" onClick={onRetry}>다시 하기</button>
            <button type="button" className="button" onClick={onWait}>더 기다리기</button>
            <button type="button" className="button" onClick={onCancel}>취소</button>
          </div>
        </>
      ) : (
        <>
          <p role="status">{label}</p>
          <div className="running" aria-hidden="true" />
          <div className="row-actions">
            <span className="muted" aria-hidden="true">
              {Math.floor(seconds)}초 지남, 보통 {usual}
            </span>
            <button type="button" className="button" onClick={onCancel}>취소</button>
          </div>
        </>
      )}
    </div>
  );
}

export const themeLabel = (theme: 'light' | 'dark'): string => (theme === 'dark' ? '밝은 테마로 바꾸기' : '어두운 테마로 바꾸기');
export function ThemeButton() {
  const { theme, flipTheme } = useAdmin();
  const label = themeLabel(theme);
  return (
    <button type="button" className="tool icon-only theme" aria-label={label} title={label} onClick={flipTheme}>
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
    </button>
  );
}

/** The one main action of a screen that can wait for something: it stays reachable and says why. */
export function MainButton({ children, why, onClick, className = 'main' }: { children: ReactNode; why?: string | undefined; onClick: () => void; className?: string }) {
  const { say } = useAdmin();
  return (
    <button type="button" className={`button ${className}`} aria-disabled={!!why} title={why} onClick={() => (why ? say(why) : onClick())}>
      {children}
    </button>
  );
}

export const BackLink = () => (
  <a className="tool back" href="#posts" aria-label="글 목록으로">
    <Icon name="back" />
    <span className="wide-only">글 목록</span>
  </a>
);

/** To GitHub, in a window of its own */
export const Away = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer">
    {children}
    <Icon name="out" />
    <span className="sr"> 새 창</span>
  </a>
);

const inline = (text: string): ReactNode[] =>
  text.split(/(`[^`]+`|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*)/).map((part, i) => {
    if (/^`/.test(part)) return <code key={i}>{part.slice(1, -1)}</code>;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (link) return <span key={i} className="link" title={link[2]}>{inline(link[1]!)}</span>;
    if (/^\*\*[^*]/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>;
    return part;
  });

/** A block of markdown, as far as it takes to read two languages side by side. Only text: no address becomes a link. */
export function Lite({ text }: { text: string }) {
  const heading = /^(#{2,4}) (.*)/.exec(text);
  if (heading) return <p className={`lite-h h${heading[1]!.length}`}>{inline(heading[2]!)}</p>;
  if (/^\s*(?:```|~~~)/.test(text)) return <pre tabIndex={0}>{text.split('\n').slice(1, -1).join('\n')}</pre>;
  if (/^\|/.test(text)) return <pre tabIndex={0}>{text}</pre>;
  if (/^>/.test(text)) return <blockquote>{text.split('\n').map((line, i) => <p key={i}>{inline(line.replace(/^> ?(?:- )?/, ''))}</p>)}</blockquote>;
  if (/^(?:[-*]|\d+\.) /.test(text)) return <ul>{text.split('\n').map((line, i) => <li key={i}>{inline(line.replace(/^\s*(?:[-*]|\d+\.) /, ''))}</li>)}</ul>;
  const image = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(text);
  if (image) return <p className="muted">이미지: {image[1]}</p>;
  return <p>{inline(text)}</p>;
}
