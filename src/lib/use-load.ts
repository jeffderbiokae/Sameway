import { useCallback, useEffect, useState } from 'react';

import { readCache, writeCache } from '@/lib/cache';

// Loads data for a screen, and loads it again on request (for example
// after the person posts a ride).
//
// While new data loads, the last data stays on screen, so a slow connection
// never blanks a list the person is reading. With a cacheKey, the last data
// is also saved on the phone: it shows at once when the screen opens, and
// stays when there is no connection. `savedAt` then says how old it is.

export type Load<T> = {
  data: T | null;
  error: unknown;
  loading: boolean;
  /** When the data shown was saved, if it is a saved copy; otherwise null. */
  savedAt: string | null;
  reload: () => void;
};

type Result<T> = { key: string; data: T | null; error: unknown; savedAt: string | null };

export function useLoad<T>(
  load: () => Promise<T>,
  deps: readonly unknown[] = [],
  options: { cacheKey?: string } = {},
): Load<T> {
  const [count, setCount] = useState(0);
  const [result, setResult] = useState<Result<T> | null>(null);
  const { cacheKey } = options;
  const key = JSON.stringify([count, cacheKey ?? null, ...deps]);

  useEffect(() => {
    let active = true;
    let fresh = false;
    // Show the saved copy at once, unless fresh data is already here.
    const saved = cacheKey ? readCache<T>(cacheKey) : Promise.resolve(null);
    saved.then((cached) => {
      if (!active || fresh || !cached) return;
      setResult((last) =>
        last?.key === key
          ? last
          : { key: `${key}:saved`, data: cached.data, error: null, savedAt: cached.savedAt },
      );
    });
    load().then(
      (data) => {
        fresh = true;
        if (!active) return;
        setResult({ key, data, error: null, savedAt: null });
        if (cacheKey && data != null) void writeCache(cacheKey, data);
      },
      async (error: unknown) => {
        fresh = true;
        // Keep what is on screen; if nothing is, fall back to the saved copy.
        const cached = await saved;
        if (!active) return;
        setResult((last) => {
          if (last?.data != null) return { ...last, key, error };
          return cached
            ? { key, data: cached.data, error, savedAt: cached.savedAt }
            : { key, data: null, error, savedAt: null };
        });
      },
    );
    return () => {
      active = false;
    };
    // The load function is new on every render; `key` says when to run it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const reload = useCallback(() => setCount((c) => c + 1), []);
  return {
    data: result?.data ?? null,
    error: result?.key === key ? result.error : null,
    loading: result?.key !== key,
    savedAt: result?.savedAt ?? null,
    reload,
  };
}
