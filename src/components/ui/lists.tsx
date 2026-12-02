'use client';
import { useMemo, useState, type ReactNode } from 'react';
import { Icon } from '@/components/workspace';
import { Dropdown, type DropdownOption } from './dropdown';
import { groupByDay, type DayGroup } from './day-groups';
import { PAGE_STEP, showMoreText } from './list-logic';

/**
 * Search and filter a long list (DESIGN.md "ListFilter"): one 44px row that is the table's top
 * edge, drawn in lines. A search icon, a borderless search field filling the row, and the filter
 * as plain text with a chevron at the right end. Only on lists over 10 rows.
 */
export function ListFilter({
  search,
  onSearch,
  placeholder = 'Search',
  searchLabel,
  filter,
}: {
  search: string;
  onSearch: (value: string) => void;
  placeholder?: string;
  /** The search field's accessible name; defaults to the placeholder. */
  searchLabel?: string;
  filter?: {
    options: DropdownOption[];
    value: string;
    onChange: (value: string) => void;
    label: string;
  };
}) {
  return (
    <div className="lf">
      <Icon kind="search" />
      <input
        type="search"
        className="lf-search"
        value={search}
        placeholder={placeholder}
        aria-label={searchLabel ?? placeholder}
        onChange={(event) => onSearch(event.target.value)}
      />
      {filter ? (
        <Dropdown
          variant="bare"
          options={filter.options}
          value={filter.value}
          onChange={filter.onChange}
          aria-label={filter.label}
        />
      ) : null}
    </div>
  );
}

/** The rows a long list shows now, and the "Show 50 more" step. */
export function useShowMore<T>(items: readonly T[], step = PAGE_STEP) {
  const [shown, setShown] = useState(step);
  return {
    visible: items.slice(0, shown),
    shown: Math.min(shown, items.length),
    total: items.length,
    more: () => setShown((count) => count + step),
    reset: () => setShown(step),
  };
}

/**
 * The line under a long list (DESIGN.md "Rows of records"): the count on the left ("50 of 312
 * people") and "Show 50 more" at the right end. Renders nothing when every row is shown.
 */
export function ShowMore({
  shown,
  total,
  noun,
  onMore,
  step = PAGE_STEP,
}: {
  shown: number;
  total: number;
  /** The plural noun for the rows: "people", "companies". */
  noun: string;
  onMore: () => void;
  step?: number;
}) {
  if (shown >= total) return null;
  const text = showMoreText(shown, total, noun, step);
  return (
    <div className="moreline">
      <span>{text.count}</span>
      {text.more ? (
        <button type="button" className="link" onClick={onMore}>
          {text.more}
        </button>
      ) : null}
    </div>
  );
}

/**
 * A long log grouped by day (DESIGN.md Layout, "Long logs"): a section heading per day ("Today,
 * 2 Dec 2026") with its own table, 32px between days. `render` draws one day's table; give every
 * day's table the same columns so they share one column grid.
 */
export function DayGroups<T>({
  items,
  when,
  render,
  now,
}: {
  items: readonly T[];
  when: (item: T) => string | Date | null | undefined;
  render: (items: T[], group: DayGroup<T>) => ReactNode;
  now?: Date;
}) {
  const groups = useMemo(() => groupByDay(items, when, now), [items, when, now]);
  return (
    <div className="days">
      {groups.map((group) => (
        <section className="day" key={group.key || 'undated'} aria-label={group.heading}>
          <h3>{group.heading}</h3>
          {render(group.items, group)}
        </section>
      ))}
    </div>
  );
}
