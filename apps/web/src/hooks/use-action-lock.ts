'use client';

import { useCallback, useRef, useState } from 'react';

/**
 * Prevents accidental double-clicks on async buttons using both a synchronous
 * ref lock (blocks rapid clicks before React re-renders) and reactive state
 * so buttons can disable and show progress feedback.
 */
export function useActionLock() {
  const lockedRef = useRef<Set<string>>(new Set());
  const [busyKeys, setBusyKeys] = useState<Set<string>>(new Set());

  const runLocked = useCallback(async <T,>(key: string, fn: () => Promise<T>): Promise<T | undefined> => {
    if (lockedRef.current.has(key)) return undefined;
    lockedRef.current.add(key);
    setBusyKeys(new Set(lockedRef.current));
    try {
      return await fn();
    } finally {
      lockedRef.current.delete(key);
      setBusyKeys(new Set(lockedRef.current));
    }
  }, []);

  const isBusy = useCallback((key: string) => busyKeys.has(key), [busyKeys]);

  return { runLocked, isBusy, anyBusy: busyKeys.size > 0 };
}
