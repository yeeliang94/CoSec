'use client';
import { useEffect, useState } from 'react';
import { Hint, Message } from '@/components/ui';
import { canLeaveEditing } from '@/components/edit-guard';

/**
 * Waiting for a list (DESIGN.md Behaviour): one muted line where the rows will be, only after
 * 300ms, so a quick load shows nothing. A failed load is a failure message with Try again.
 */
export function LoadLine({
  loading,
  error,
  reload,
  label,
}: {
  loading: boolean;
  error: string;
  reload: () => void;
  /** What is loading, plural: "charges". */
  label: string;
}) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!loading) return setLate(false);
    const timer = window.setTimeout(() => setLate(true), 300);
    return () => window.clearTimeout(timer);
  }, [loading]);
  if (error)
    return (
      <Message
        kind="failure"
        action={
          <button type="button" className="link" onClick={reload}>
            Try again
          </button>
        }
      >
        {error}
      </Message>
    );
  if (loading && late)
    return (
      <p className="loading-line" role="status">
        Loading {label}…
      </p>
    );
  return null;
}

/** A failed save in a drawer: red text on the failure fill, with Reload latest on a conflict. */
export function SaveError({
  error,
  conflict,
  onReload,
}: {
  error: string;
  conflict?: boolean;
  onReload?: () => void;
}) {
  if (!error) return null;
  return (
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
  );
}

/** A drawer's fixed action bar: Cancel first, then the primary that submits `form`. */
export function DrawerActions({
  form,
  label,
  pending,
  blocked,
  onClose,
}: {
  form: string;
  label: string;
  pending?: boolean;
  /** Why the primary is off for now ("Fix the 2 items above first"); it carries this as a hint. */
  blocked?: string;
  onClose: () => void;
}) {
  const primary = (
    <button type="submit" className="primary" form={form} disabled={pending || Boolean(blocked)}>
      {pending ? 'Saving…' : label}
    </button>
  );
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          if (await canLeaveEditing()) onClose();
        }}
      >
        Cancel
      </button>
      {blocked ? <Hint text={blocked}>{primary}</Hint> : primary}
    </>
  );
}
