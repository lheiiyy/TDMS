// FS-16-FIX: "the server is starting" timing. True once `active` has lasted `delayMs`; false again
// as soon as it stops. The delay and the timers are injectable so tests do not wait.
import { useEffect, useState } from 'react';
import { browserTimers, STARTING_MESSAGE_DELAY_MS, type Timers } from './client';

/** Calls `onSlow` once after `delayMs`; returns a function that cancels it. */
export function startSlowTimer(delayMs: number, onSlow: () => void, timers: Timers): () => void {
  const id = timers.setTimeout(onSlow, delayMs);
  return () => {
    timers.clearTimeout(id);
  };
}

export function useSlowAfter(
  active: boolean,
  delayMs: number = STARTING_MESSAGE_DELAY_MS,
  timers: Timers = browserTimers,
): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active || delayMs <= 0) return;
    const cancel = startSlowTimer(
      delayMs,
      () => {
        setSlow(true);
      },
      timers,
    );
    return () => {
      cancel();
      setSlow(false);
    };
  }, [active, delayMs, timers]);
  // A delay of 0 or less shows the message at once (used by the render tests).
  return active && (delayMs <= 0 || slow);
}
