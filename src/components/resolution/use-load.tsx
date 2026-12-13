'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, errorText } from './api';

const CACHE_TTL_MS = 60_000;
const loadCache = new Map<string, { value: unknown; storedAt: number }>();
let cacheEpoch = 0;

/**
 * Clears all cached page snapshots and invalidates any in-flight loads so a slow response
 * from a previous session can never refill the cache after sign-out or session expiry.
 */
export function clearLoadCache() {
  cacheEpoch += 1;
  loadCache.clear();
}

function readCached<T>(key: string | undefined): T | null {
  if (!key) return null;
  const hit = loadCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.storedAt > CACHE_TTL_MS) {
    loadCache.delete(key);
    return null;
  }
  return hit.value as T;
}

/**
 * Loads data for a page; keeps the last good value while reloading. Pass `cacheKey` for
 * list pages so returning to them renders immediately while refreshing quietly in the background.
 * `unavailable` is true when the server answered that the record is missing or not shared
 * (404 or 403), which trying again cannot change.
 */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[], cacheKey?: string) {
  const [data, setData] = useState<T | null>(() => readCached<T>(cacheKey));
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const [loading, setLoading] = useState(() => readCached<T>(cacheKey) === null);
  const loader = useRef(load);
  loader.current = load;
  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;
  const sequence = useRef(0);
  const reload = useCallback(async () => {
    const id = ++sequence.current;
    const key = keyRef.current;
    const startedEpoch = cacheEpoch;
    setLoading(true);
    try {
      const value = await loader.current();
      if (id !== sequence.current) return;
      if (key && cacheEpoch === startedEpoch) {
        loadCache.set(key, { value, storedAt: Date.now() });
      }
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
    const cached = readCached<T>(cacheKey);
    if (cached !== null) setData(cached);
    void reload();
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, setData, error, unavailable, loading, reload };
}
