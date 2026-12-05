import React, { useEffect, useState } from 'react';
import type { ApiErrorAction } from '../api/client';

/**
 * Spec 015: an error notice that says what happened and offers the next step as a button.
 * Uses the existing notice styling (callers pass their own spacing); M3 restyles it.
 */
interface ErrorNoticeProps {
  message: string;
  action?: ApiErrorAction | null;
  /** "Try again": shown for `retry` when given; disabled with a countdown until `afterSeconds` pass. */
  onRetry?: () => void;
  /** "Choose a voice" for `choose-brand`. */
  onChooseVoice?: () => void;
  className?: string;
}

const DEFAULT_CLASS = 'rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-4 py-3 text-xs text-[var(--muted-color)]';
export const NOTICE_BUTTON_CLASS = 'inline-flex items-center rounded-lg border border-[var(--input-border)] bg-[var(--panel-bg)] px-3 py-1.5 text-xs font-medium text-[var(--text-color)] transition-colors hover:border-accent/30 disabled:cursor-not-allowed disabled:opacity-50';

/** "42 s" up to 90 seconds, then whole minutes. */
const formatWait = (seconds: number) => (seconds <= 90 ? `${seconds} s` : `${Math.ceil(seconds / 60)} min`);

function useCountdown(seconds: number | undefined, resetKey: unknown) {
  const [left, setLeft] = useState(seconds && seconds > 0 ? Math.ceil(seconds) : 0);
  useEffect(() => {
    if (!seconds || seconds <= 0) { setLeft(0); return; }
    const until = Date.now() + seconds * 1000;
    setLeft(Math.ceil(seconds));
    const id = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setLeft(remaining);
      if (remaining === 0) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [seconds, resetKey]);
  return left;
}

const ErrorNotice: React.FC<ErrorNoticeProps> = ({ message, action, onRetry, onChooseVoice, className = DEFAULT_CLASS }) => {
  const afterSeconds = action?.type === 'retry' ? action.afterSeconds : undefined;
  // A new error (even with the same wait) restarts the countdown.
  const left = useCountdown(afterSeconds, message);
  // "Copied" only once the clipboard accepted it; a refused write asks the user to copy it by hand.
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const requestId = action?.type === 'contact' ? action.requestId : undefined;

  const copyCode = async () => {
    if (!requestId) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(requestId);
      setCopyState('copied');
      window.setTimeout(() => setCopyState('idle'), 2000);
    } catch {
      setCopyState('failed');
    }
  };

  let control: React.ReactNode = null;
  if (action?.type === 'retry' && onRetry) {
    control = (
      <button type="button" onClick={onRetry} disabled={left > 0} className={NOTICE_BUTTON_CLASS}>
        {left > 0 ? `Try again in ${formatWait(left)}` : 'Try again'}
      </button>
    );
  } else if (action?.type === 'sign-in') {
    // A full load of /login: the session is gone, so nothing on this page is worth keeping in memory.
    control = <a href="/login" className={NOTICE_BUTTON_CLASS}>Sign in again</a>;
  } else if (action?.type === 'choose-brand' && onChooseVoice) {
    control = <button type="button" onClick={onChooseVoice} className={NOTICE_BUTTON_CLASS}>Choose a voice</button>;
  } else if (requestId) {
    control = (
      <span className="inline-flex flex-wrap items-center gap-2">
        <code className="select-all font-mono text-[var(--text-color)]">{requestId}</code>
        <button type="button" onClick={copyCode} className={NOTICE_BUTTON_CLASS}>{copyState === 'copied' ? 'Copied' : 'Copy code'}</button>
        {copyState === 'failed' && <span>Couldn't copy. Select the code and copy it yourself.</span>}
      </span>
    );
  }

  return (
    <div role="alert" className={className}>
      <p>{message}</p>
      {/* Inline controls follow the notice's own text alignment (centred in the empty result area). */}
      {control && <div className="mt-2.5">{control}</div>}
    </div>
  );
};

export default ErrorNotice;
