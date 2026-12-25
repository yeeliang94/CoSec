import Link from 'next/link';
import type { ReactNode } from 'react';
import { Icon } from './icon';

/** Back to the list (DESIGN.md "BackLink"): 12px, muted, arrow first, no underline. One per page. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link className="back" href={href}>
      <Icon kind="back" size={12} />
      <span>{children}</span>
    </Link>
  );
}

/**
 * Page title and actions (DESIGN.md "PageHeader"): an optional back link, the title with its
 * actions on the right, and for a company its registration number under the title. Nothing else
 * goes between the title and the tabs.
 */
export function PageHeader({
  title,
  back,
  meta,
  actions,
  status,
  titleId,
}: {
  title: ReactNode;
  back?: { href: string; label: string };
  /** A registration number or similar, 12px muted under the title. */
  meta?: ReactNode;
  /** Links, or at most one primary button, at the right end of the title line. */
  actions?: ReactNode;
  /** An action's result (a StatusLine), on the title line just before the actions. */
  status?: ReactNode;
  titleId?: string;
}) {
  return (
    <header className="pagehead">
      {back ? <BackLink href={back.href}>{back.label}</BackLink> : null}
      <div className="pagehead-row">
        <h1 id={titleId}>{title}</h1>
        {actions || status ? (
          <div className="pagehead-actions">
            {status}
            {actions}
          </div>
        ) : null}
      </div>
      {meta ? <p className="regno">{meta}</p> : null}
    </header>
  );
}

/**
 * A section heading with its one action as a link at the right end of the line (DESIGN.md
 * Grouping 5). It sits 8px above text and 16px above a table, list, facts or form.
 */
export function SectionHead({
  title,
  action,
  status,
  id,
  level = 2,
}: {
  title: ReactNode;
  action?: ReactNode;
  /**
   * An action's result (a StatusLine), at the right end of the heading line just before the link,
   * so nothing under the heading moves when it appears or fades.
   */
  status?: ReactNode;
  id?: string;
  level?: 2 | 3;
}) {
  const Heading = level === 3 ? 'h3' : 'h2';
  return (
    <div className="sechead">
      <Heading id={id}>{title}</Heading>
      {/* Kept whenever the screen shows results here, even with none showing, so the link is not
          rebuilt (losing keyboard focus) as a result appears or fades. */}
      {status !== undefined ? (
        <div className="sechead-end">
          {status}
          {action}
        </div>
      ) : (
        action
      )}
    </div>
  );
}

/** Nothing to show (DESIGN.md "Empty"): "No [things]", no full stop, with the action under it. */
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <span>{children}</span>
      {action}
    </div>
  );
}
