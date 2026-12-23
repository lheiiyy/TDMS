import { useEffect, useRef, type ReactNode } from 'react';
import { FailedState } from './ScreenFrame';
import type { LoadState } from './useLoad';

/**
 * The box a row opens into (user detail, setting history, lookup items). It takes the focus and
 * scrolls into view when it opens, so the result of the button is seen and read out wherever the list
 * was scrolled to. Give it a new `key` per opening. `status` is the load state of its content: when
 * that changes, the panel scrolls again (the content grew) and takes back a focus that was lost with a
 * removed button, but leaves a person who moved on alone.
 */
export function DetailPanel({
  label,
  status,
  children,
}: {
  label: string;
  status?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const panel = ref.current;
    if (panel === null) return;
    if (document.activeElement === document.body) panel.focus({ preventScroll: true });
    if (panel.contains(document.activeElement)) panel.scrollIntoView({ block: 'start' });
  }, [status]);
  return (
    // The scroll margin keeps the panel clear of the sticky header.
    <div ref={ref} role="group" aria-label={label} tabIndex={-1} className="scroll-mt-20">
      {children}
    </div>
  );
}

/** The content of a panel that loads: loading, denied, failed with a retry button, or the data. */
export function PanelContent<T>({
  state,
  failedText,
  onRetry,
  children,
}: {
  state: LoadState<T>;
  failedText: string;
  onRetry: () => void;
  children: (data: T) => ReactNode;
}) {
  if (state.status === 'loading') {
    return (
      <p role="status" className="text-sm text-ink-muted">
        Loading
      </p>
    );
  }
  if (state.status === 'error') {
    return <FailedState error={state.error} text={failedText} onRetry={onRetry} />;
  }
  return children(state.data);
}
