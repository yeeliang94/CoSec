'use client';
import { useEffect, useRef, useState } from 'react';
import { request, RequestError } from '@/components/workspace';
import { StatusLine } from '@/components/ui';
import type { TeamRow, UserRow } from '@/server/users';

export type { TeamRow, UserRow };

/** An action's result for a StatusLine: a new key per result restarts its fade. */
export type Result = { key: number; text: string; failure: boolean } | null;
export function useResult() {
  const [result, setResult] = useState<Result>(null);
  const count = useRef(0);
  const show = (text: string, failure = false) =>
    setResult({ key: ++count.current, text, failure });
  const line = result ? (
    <StatusLine key={result.key} failure={result.failure} onExpire={() => setResult(null)}>
      {result.text}
    </StatusLine>
  ) : null;
  return { line, show, clear: () => setResult(null) };
}
export const errorOf = (e: unknown, fallback: string) =>
  e instanceof Error ? e.message : fallback;

/**
 * A drawer form's save error. One the server ties to a field shows under that field; any other
 * shows at the top of the form. Either goes as soon as the form is edited.
 */
export function useFormError(fields: string[]) {
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const owned = error?.field !== undefined && fields.includes(error.field);
  return {
    fail: (e: unknown, fallback: string) =>
      setError({
        text: errorOf(e, fallback),
        field: e instanceof RequestError ? e.field : undefined,
      }),
    clear: () => setError(null),
    /** The error for one field, if it is about that field. */
    at: (field: string) => (owned && error?.field === field ? error.text : undefined),
    /** The error no field on this form owns, for the top of the form. */
    general: error && !owned ? error.text : '',
  };
}

/** Marks a form as changed for the edit guard, and clears the mark once it is saved. */
export function markDirty(form: HTMLFormElement | null, dirty: boolean) {
  if (form) form.dataset.dirty = dirty ? 'true' : 'false';
}

/** Every account and team, loaded once for the Users and Teams tabs and a person's page. */
export function useStaff() {
  const [staff, setStaff] = useState<{ users: UserRow[]; teams: TeamRow[] } | null>(null);
  const [error, setError] = useState('');
  async function load() {
    try {
      setStaff(
        await request<{ users: UserRow[]; teams: TeamRow[] }>('/api/users', undefined, 'GET'),
      );
      setError('');
    } catch (e) {
      setError(errorOf(e, 'Users could not be loaded'));
    }
  }
  useEffect(() => {
    void load();
  }, []);
  return { staff, error, reload: load };
}
