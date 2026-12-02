'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { getReturn } from '@/server/ar1/returns';
import type { ReturnIssue } from '@/domain/ar1/build';
import { newRequestId, postJson } from '@/components/resolution/api';
import { useAction } from '@/components/resolution/use-action';
import { Disclosure, Hint, Message, StatusLine } from '@/components/ui';
import { issueFix } from './issue-fix';
import { toFixText } from './display';

/** The annual return as GET /api/annual-returns/:id returns it. */
export type ReturnView = Awaited<ReturnType<typeof getReturn>>;
export type FixTarget = ReturnIssue['target'];
export type OnFix = (target: FixTarget) => void;
type Action = ReturnType<typeof useAction>;

/** One issue as a Message: the fact on the left, its fix as a link at the right end. */
function IssueLine({
  issue,
  companyId,
  onFix,
}: {
  issue: ReturnIssue;
  companyId: string;
  onFix: OnFix;
}) {
  const fix = issueFix(issue, companyId);
  return (
    <Message
      kind={issue.severity === 'blocker' ? 'blocker' : 'warning'}
      action={
        fix.href ? (
          <Link href={fix.href}>{fix.label}</Link>
        ) : (
          <button type="button" className="link" onClick={() => onFix(issue.target)}>
            {fix.label}
          </button>
        )
      }
    >
      {issue.message}
    </Message>
  );
}

/**
 * Issues at the top of a step. One is shown in full; more start as a count ("3 to fix") that opens
 * the list (DESIGN.md "Wording").
 */
export function StepIssues({
  issues,
  companyId,
  onFix,
}: {
  issues: ReturnIssue[];
  companyId: string;
  onFix: OnFix;
}) {
  if (!issues.length) return null;
  const lines = issues.map((issue, i) => (
    <IssueLine key={i} issue={issue} companyId={companyId} onFix={onFix} />
  ));
  if (issues.length === 1) return <div className="ar-issues">{lines}</div>;
  return (
    <Disclosure className="ar-issues" summary={toFixText(issues.length)}>
      {lines}
    </Disclosure>
  );
}

/** Save a change to the return's own answers. */
export function useSave(view: ReturnView, onSaved: () => Promise<void>) {
  const action = useAction();
  const save = (patch: Record<string, unknown>) =>
    action.run(async () => {
      await postJson(`/api/annual-returns/${view.record.id}`, {
        action: 'save',
        requestId: newRequestId(),
        expectedRevision: view.record.revision,
        ...patch,
      });
      await onSaved();
    }, 'Saved');
  return { action, save };
}

/**
 * An action's result: a failure as a red line that stays (with Reload latest when someone else
 * changed the return), or a status line that fades.
 */
export function ActionResult({ action, onReload }: { action: Action; onReload?: () => void }) {
  if (action.error)
    return (
      <Message
        kind="failure"
        action={
          action.conflict && onReload ? (
            <button type="button" className="link" onClick={onReload}>
              Reload latest
            </button>
          ) : undefined
        }
      >
        {action.error}
      </Message>
    );
  if (action.status) return <StatusLine>{action.status}</StatusLine>;
  return null;
}

/**
 * The in-step Save, a secondary button. While nothing has changed it is off, with a hint saying
 * why; while saving it says so.
 */
export function SaveButton({ action, dirty }: { action: Action; dirty: boolean }) {
  if (action.pending) return <button disabled>Saving…</button>;
  if (!dirty)
    return (
      <Hint text="No changes to save">
        <button type="button" disabled>
          Save
        </button>
      </Hint>
    );
  return <button>Save</button>;
}

/**
 * Waiting for the page (DESIGN.md "Behaviour"): nothing for 300ms, then one muted line where the
 * content will be. A failed load says what happened, with Retry.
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
  if (loading && late)
    return (
      <p className="muted ar-loading" role="status">
        Loading {label}…
      </p>
    );
  return null;
}
