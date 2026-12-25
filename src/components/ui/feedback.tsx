'use client';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { canLeaveEditing } from '@/components/edit-guard';
import { toFixHint } from '@/components/form-validation';
import { Hint } from './hint';
import { Message } from './message';

/**
 * Waiting for a page or list (DESIGN.md "Waiting for a page"): one muted line where the content
 * will be, only after 300ms, so a quick load shows nothing (the line's place is kept meanwhile, so
 * nothing moves when the words appear). A failed load is a failure message with Try again.
 */
export function LoadLine({
  loading,
  error,
  reload,
  label,
  className,
}: {
  loading: boolean;
  error: string;
  reload: () => void;
  /** What is loading, plural: "charges", "companies". */
  label: string;
  className?: string;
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
        className={className}
        action={
          <button type="button" className="link" onClick={reload}>
            Try again
          </button>
        }
      >
        {error}
      </Message>
    );
  if (!loading) return null;
  return (
    <p className={className ? `loading-line ${className}` : 'loading-line'} role="status">
      {late ? `Loading ${label}…` : ''}
    </p>
  );
}

/**
 * A failed save (in a drawer or a section): red text on the failure fill, with Reload latest when
 * someone else changed the record first.
 */
export function SaveError({
  error,
  conflict,
  onReload,
}: {
  error: ReactNode;
  conflict?: boolean;
  onReload?: () => void;
}) {
  const id = useId();
  // The error sits at the top of the form; bring it into view, as a long drawer may be scrolled
  // down to the button that was pressed.
  useEffect(() => {
    if (error) document.getElementById(id)?.scrollIntoView({ block: 'nearest' });
  }, [error, id]);
  if (!error) return null;
  return (
    <Message
      id={id}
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

/**
 * A drawer's fixed action bar (DESIGN.md "Drawer"): Cancel first, then the primary that submits
 * `form`. While problems stop the save, the primary is off with a hint naming the problem ("Choose
 * the state first"); a click, Enter or Space on it goes to the first problem.
 */
export function DrawerActions({
  form,
  label,
  pending,
  pendingLabel = 'Saving…',
  blocked,
  problems,
  onClose,
}: {
  form: string;
  label: string;
  pending?: boolean;
  /** The primary's words while it works. */
  pendingLabel?: string;
  /** Why the primary is off for now, when there is no list of problems. */
  blocked?: string;
  /** What stops the save, each able to go to its field (`checkForm`, or the form's own list). */
  problems?: readonly { text: ReactNode; onSelect?: () => void }[];
  onClose: () => void;
}) {
  const why = problems?.length ? toFixHint(problems) : blocked;
  const primary = (
    <button type="submit" className="primary" form={form} disabled={pending || Boolean(why)}>
      {pending ? pendingLabel : label}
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
      {why && !pending ? (
        <Hint text={why} align="end" onActivate={problems?.[0]?.onSelect}>
          {primary}
        </Hint>
      ) : (
        primary
      )}
    </>
  );
}
