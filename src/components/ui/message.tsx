'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from '@/components/workspace';

/**
 * Something needs attention (DESIGN.md "Message"): one line with the outlined warning icon and a
 * fact in eight words or fewer, and the link that fixes it at the right end.
 *
 * - `warning` (default): muted icon.
 * - `blocker`: red icon, for a true blocker only.
 * - `failure`: a failed action, red text on `--danger-fill`, no icon. Announced as an alert.
 *
 * Sits at the top of the content it concerns, never between a title and its tabs.
 */
export function Message({
  kind = 'warning',
  children,
  action,
  id,
  role,
  className,
}: {
  kind?: 'warning' | 'blocker' | 'failure';
  children: ReactNode;
  /** The fix, as a link (or a `button.link`), shown at the right end of the line. */
  action?: ReactNode;
  id?: string;
  role?: 'alert' | 'status';
  className?: string;
}) {
  const classes = ['msg', kind === 'warning' ? '' : kind, className ?? '']
    .filter(Boolean)
    .join(' ');
  return (
    <div className={classes} id={id} role={role ?? (kind === 'failure' ? 'alert' : undefined)}>
      <span className="msg-fact">
        {kind === 'failure' ? null : <Icon kind="warning" />}
        <span>{children}</span>
      </span>
      {action ? <span className="msg-action">{action}</span> : null}
    </div>
  );
}

export const STATUS_FADE_MS = 6000;

/**
 * A brief result of an action (DESIGN.md "Status line"): a muted tick and the result in a few
 * words, with Undo at the right end when it can be undone. Fades after 6 seconds; the screen
 * removes it sooner on the next action. A failure stays, as red text on `--danger-fill`, until the
 * screen clears it.
 *
 * Give it a new `key` for each result so the 6 seconds start again.
 */
export function StatusLine({
  children,
  onUndo,
  undoLabel = 'Undo',
  failure = false,
  onExpire,
}: {
  children: ReactNode;
  onUndo?: () => void;
  undoLabel?: string;
  failure?: boolean;
  /** Called once the line has faded, so the screen can drop it from state. */
  onExpire?: () => void;
}) {
  const [phase, setPhase] = useState<'shown' | 'fading' | 'gone'>('shown');
  useEffect(() => {
    if (failure) return;
    const fade = window.setTimeout(() => setPhase('fading'), STATUS_FADE_MS);
    return () => window.clearTimeout(fade);
  }, [failure]);
  useEffect(() => {
    if (phase !== 'fading') return;
    // Matches --t-panel, the fade's length in parts.css.
    const gone = window.setTimeout(() => {
      setPhase('gone');
      onExpire?.();
    }, 240);
    return () => window.clearTimeout(gone);
  }, [phase, onExpire]);

  if (failure)
    return (
      <Message kind="failure" action={undefined}>
        {children}
      </Message>
    );
  if (phase === 'gone') return null;
  return (
    <div className={phase === 'fading' ? 'status-line fading' : 'status-line'} role="status">
      <span className="msg-fact">
        <Icon kind="tick" />
        <span>{children}</span>
      </span>
      {onUndo ? (
        <span className="msg-action">
          <button type="button" className="link" onClick={onUndo}>
            {undoLabel}
          </button>
        </span>
      ) : null}
    </div>
  );
}
