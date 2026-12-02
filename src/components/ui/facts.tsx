import type { ReactNode } from 'react';
import { CutText } from './hint';

export type Fact = {
  label: ReactNode;
  value: ReactNode;
  /** Let a long value (an address) wrap instead of cutting it short. Put it in the first column. */
  wrap?: boolean;
};

/**
 * Key facts (DESIGN.md ".facts"): a 12px muted label over each value, 16px between rows, on the
 * page's table column lines (first column half the width, the others a quarter each). A string
 * value that does not fit is cut short with the full text in a hint.
 *
 * `columns`: 3 (default, half and two quarters), 2 (two halves) or 1 (a drawer or narrow panel).
 */
export function Facts({
  items,
  columns = 3,
  className,
}: {
  items: Fact[];
  columns?: 1 | 2 | 3;
  className?: string;
}) {
  const classes = ['facts', columns === 2 ? 'two' : columns === 1 ? 'one' : '', className ?? '']
    .filter(Boolean)
    .join(' ');
  return (
    <dl className={classes}>
      {items.map((item, index) => (
        <div className="fact-i" key={index}>
          <dt className="fl">{item.label}</dt>
          <dd className={item.wrap ? 'fv wrap' : 'fv'}>
            {typeof item.value === 'string' && !item.wrap ? (
              <CutText text={item.value} />
            ) : (
              item.value
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
