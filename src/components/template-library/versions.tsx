'use client';
import { useEffect, useState } from 'react';
import { formatDay } from '@/components/workspace';
import { Empty, Message, StatusLine, type ErrorItem } from '@/components/ui';
import { statusOf } from '@/components/resolution/api';
import type { FormErrors } from './library-logic';

/** One version value for a list cell: "v2 draft (v1 published)". */
export function versionText<T extends { id: string; version: number; status: string }>(
  versions: T[],
) {
  const { last, published } = statusOf(versions);
  if (!last) return '';
  const current = `v${last.version} ${last.status.toLowerCase()}`;
  return published && published.id !== last.id
    ? `${current} (v${published.version} published)`
    : current;
}

/** The day the latest version last changed. */
export function updatedText<T extends { version: number; status: string; updatedAt: string }>(
  versions: T[],
) {
  const { last } = statusOf(versions);
  return last ? formatDay(last.updatedAt) : '';
}

/** The filtered-empty state: muted words with the way out underneath. */
export function NoMatches({ onClear }: { onClear: () => void }) {
  return (
    <Empty
      action={
        <button type="button" className="link" onClick={onClear}>
          Clear search
        </button>
      }
    >
      Nothing matches
    </Empty>
  );
}

/**
 * The result of a row action, at the top of the list it concerns: a status line that fades, or a
 * failure that stays. A clash with someone else's change offers "Reload latest".
 */
export function ListFeedback({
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
  if (error)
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
  return status ? <StatusLine key={status}>{status}</StatusLine> : null;
}

/**
 * A long form's problems for the shared "N to fix" list. Each problem moves focus to its field;
 * the same sentences sit under the fields.
 */
export function formErrorItems(errors: FormErrors, formId: string): ErrorItem[] {
  return Object.entries(errors).map(([name, text]) => ({
    key: name,
    text,
    onSelect: () => focusField(formId, name),
  }));
}

/** The id of a form's control for one field, so an error in the list can move focus to it. */
export const fieldId = (formId: string, name: string) => `${formId}-${name}`;

function focusField(formId: string, name: string) {
  document.getElementById(fieldId(formId, name))?.focus();
}

/**
 * The muted line that stands where the rows will be (DESIGN.md "Waiting for a page"), shown only
 * after 300ms so a quick load shows nothing.
 */
export function Loading({ label }: { label: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setShow(true), 300);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <p className="tl-loading" role="status">
      {show ? `Loading ${label}…` : ''}
    </p>
  );
}
