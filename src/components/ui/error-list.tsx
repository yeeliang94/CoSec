'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from '@/components/workspace';
import { toFixText } from './list-logic';

export type ErrorItem = {
  key: string;
  /** The problem in one sentence. */
  text: ReactNode;
  /** Where it is ("Directors wording, paragraph 2"), muted after the sentence. */
  place?: ReactNode;
  /** Goes to the problem (focuses its field or opens its place). */
  onSelect?: () => void;
  /** Something to check rather than fix: muted. */
  muted?: boolean;
};

/**
 * A long form's or a version's problems (DESIGN.md "Wording": a list of problems starts as a
 * count, which opens the list). The count line carries the warning icon, red while any problem
 * blocks; each problem is a link to its place when it has one. `openKey` changing (a refused
 * submit) opens the list and brings it into view.
 */
export function ErrorList({
  items,
  summary,
  blocking = true,
  label = 'Problems to fix',
  open,
  openKey = 0,
  alert,
  className,
}: {
  items: ErrorItem[];
  /** Defaults to "N to fix". */
  summary?: ReactNode;
  blocking?: boolean;
  label?: string;
  /** Start open. */
  open?: boolean;
  openKey?: number;
  /** Announce it when it appears (a form's errors after a refused save). */
  alert?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!openKey || !ref.current) return;
    ref.current.open = true;
    ref.current.scrollIntoView({ block: 'nearest' });
    ref.current.querySelector('summary')?.focus();
  }, [openKey]);
  if (!items.length) return null;
  return (
    <details
      ref={ref}
      className={
        'disc errlist' + (blocking ? ' blocking' : '') + (className ? ` ${className}` : '')
      }
      role={alert ? 'alert' : 'region'}
      aria-label={label}
      open={open}
    >
      <summary>
        <span className="errlist-count">
          <Icon kind="warning" />
          {summary ?? toFixText(items.length)}
        </span>
        <Icon kind="chevron" />
      </summary>
      <ul className="errlist-items">
        {items.map((item) => (
          <li key={item.key} className={item.muted ? 'muted' : undefined}>
            {item.onSelect ? (
              <button type="button" className="link" onClick={item.onSelect}>
                {item.text}
              </button>
            ) : (
              item.text
            )}
            {item.place ? <span className="errlist-place">, {item.place}</span> : null}
          </li>
        ))}
      </ul>
    </details>
  );
}
