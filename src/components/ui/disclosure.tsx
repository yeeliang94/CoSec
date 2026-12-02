import type { ReactNode } from 'react';
import { Icon } from '@/components/workspace';

/**
 * Secondary detail (DESIGN.md "Disclosure"): a native `details` whose label reads as a link with a
 * small chevron that turns up when open. Its height opens smoothly through `interpolate-size`.
 */
export function Disclosure({
  summary,
  children,
  open,
  onToggle,
  className,
}: {
  summary: ReactNode;
  children: ReactNode;
  /** Start open (uncontrolled). */
  open?: boolean;
  onToggle?: (open: boolean) => void;
  className?: string;
}) {
  return (
    <details
      className={className ? `disc ${className}` : 'disc'}
      open={open}
      onToggle={(event) => onToggle?.(event.currentTarget.open)}
    >
      <summary>
        <span>{summary}</span>
        <Icon kind="chevron" />
      </summary>
      <div className="disc-body">{children}</div>
    </details>
  );
}
