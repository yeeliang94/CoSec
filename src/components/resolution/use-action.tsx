'use client';
import { useRef, useState } from 'react';
import { Message, StatusLine } from '@/components/ui';
import { ApiError, errorText } from './api';

/** Pending, error and result state for one consequential action. */
export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [status, setStatus] = useState('');
  /** Code of the last failure, readable straight after `run` resolves. */
  const lastCode = useRef('');
  async function run<T>(fn: () => Promise<T>, done = ''): Promise<T | undefined> {
    setPending(true);
    setError('');
    setStatus('');
    setConflict(false);
    lastCode.current = '';
    try {
      const result = await fn();
      setStatus(done);
      return result;
    } catch (e) {
      setConflict(e instanceof ApiError && e.status === 409);
      lastCode.current = e instanceof ApiError ? e.code : 'ERROR';
      setError(errorText(e));
      return undefined;
    } finally {
      setPending(false);
    }
  }
  return { pending, error, status, conflict, run, setError, setStatus, lastCode };
}

/**
 * The result of an action, where the action happened: a failure as a red line that stays (with
 * "Reload latest" when someone else changed the record), a success as a status line that fades.
 */
export function ActionFeedback({
  error,
  status,
  conflict,
  onReload,
}: {
  error: string;
  status: string;
  conflict?: boolean;
  onReload?: () => void;
}) {
  return (
    <>
      {error ? (
        <Message
          kind="failure"
          action={
            conflict && onReload ? (
              <button type="button" className="link" onClick={onReload}>
                Reload latest
              </button>
            ) : undefined
          }
        >
          {error}
        </Message>
      ) : null}
      {status && !error ? <StatusLine key={status}>{status}</StatusLine> : null}
    </>
  );
}
