'use client';

import { useEffect, useRef } from 'react';

/**
 * Silently invokes `callback` every `intervalMs` (default 15s) while the browser
 * tab is visible and `enabled` is true.
 */
export function useAutoRefresh(
  callback: () => void | Promise<void>,
  intervalMs = 15000,
  enabled = true,
) {
  const savedCallback = useRef(callback);

  useEffect(() => {
    savedCallback.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled) return;

    const tick = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      void savedCallback.current();
    };

    const id = window.setInterval(tick, intervalMs);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void savedCallback.current();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [intervalMs, enabled]);
}
