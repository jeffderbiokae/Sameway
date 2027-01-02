import { useCallback, useEffect, useState } from 'react';

// Loads data for a screen, and loads it again on request (for example
// after the person posts a ride).
//
// While new data loads, the last data stays on screen, so a slow connection
// never blanks a list the person is reading.

export type Load<T> = {
  data: T | null;
  error: unknown;
  loading: boolean;
  reload: () => void;
};

type Result<T> = { key: string; data: T | null; error: unknown };

export function useLoad<T>(load: () => Promise<T>, deps: readonly unknown[] = []): Load<T> {
  const [count, setCount] = useState(0);
  const [result, setResult] = useState<Result<T> | null>(null);
  const key = JSON.stringify([count, ...deps]);

  useEffect(() => {
    let active = true;
    load().then(
      (data) => {
        if (active) setResult({ key, data, error: null });
      },
      (error: unknown) => {
        if (active) setResult((last) => ({ key, data: last?.data ?? null, error }));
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
    reload,
  };
}
