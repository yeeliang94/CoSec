'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, errorText } from './api';

/**
 * Loads data for a page; keeps the last good value while reloading. `unavailable` is true when the
 * server answered that the record is missing or not shared (404 or 403), which trying again
 * cannot change.
 */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const loader = useRef(load);
  loader.current = load;
  const sequence = useRef(0);
  const reload = useCallback(async () => {
    const id = ++sequence.current;
    setLoading(true);
    try {
      const value = await loader.current();
      if (id !== sequence.current) return;
      setData(value);
      setError('');
      setUnavailable(false);
    } catch (e) {
      if (id !== sequence.current) return;
      setError(errorText(e));
      setUnavailable(e instanceof ApiError && (e.status === 404 || e.status === 403));
    } finally {
      if (id === sequence.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, setData, error, unavailable, loading, reload };
}
