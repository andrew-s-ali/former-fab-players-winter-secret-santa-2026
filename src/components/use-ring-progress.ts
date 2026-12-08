"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

/** Nothing else writes this key while the page is open. */
const subscribe = () => () => {};

/**
 * How many pairings have been revealed, remembered through a reload.
 *
 * `sessionStorage` rather than `localStorage`: a refresh in the middle of
 * presenting should carry on where it was, but somebody opening the page
 * afresh should get the whole reveal from the start.
 *
 * Restored through `useSyncExternalStore` so the server render and the first
 * client render agree. Storage is best-effort — once a button has been pressed
 * React state is what counts, so a blocked store only costs the memory.
 */
export function useRingProgress(
  key: string,
  total: number
): [number, (next: number) => void] {
  const getSnapshot = useCallback(() => {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  }, [key]);
  const stored = useSyncExternalStore(subscribe, getSnapshot, () => null);
  const [chosen, setChosen] = useState<number | null>(null);

  const restored = Number(stored);
  const taken =
    chosen ??
    (Number.isInteger(restored) ? Math.min(Math.max(restored, 0), total) : 0);

  const setTaken = useCallback(
    (next: number) => {
      setChosen(next);
      try {
        sessionStorage.setItem(key, String(next));
      } catch {
        // Nothing useful to say; a reload just starts from the beginning.
      }
    },
    [key]
  );

  return [taken, setTaken];
}
