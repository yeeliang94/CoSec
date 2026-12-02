'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Message } from '@/components/ui';
import { errorText } from './api';

/** Loads data for a page; keeps the last good value while reloading. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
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
    } catch (e) {
      if (id !== sequence.current) return;
      setError(errorText(e));
    } finally {
      if (id === sequence.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, setData, error, loading, reload };
}

/**
 * Waiting for a page (DESIGN.md Behaviour): one muted line where the rows will be, only after
 * 300ms so a quick load shows nothing; a failure as one red line with Retry.
 */
export function LoadState({
  loading,
  error,
  reload,
  label,
}: {
  loading: boolean;
  error: string;
  reload: () => void;
  label: string;
}) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!loading) {
      setLate(false);
      return;
    }
    const timer = window.setTimeout(() => setLate(true), 300);
    return () => window.clearTimeout(timer);
  }, [loading]);
  if (error)
    return (
      <Message
        kind="failure"
        action={
          <button type="button" className="link" onClick={reload}>
            Retry
          </button>
        }
      >
        {error}
      </Message>
    );
  if (loading)
    return (
      <p className="muted loading-line" role="status">
        {late ? `Loading ${label}…` : ''}
      </p>
    );
  return null;
}
