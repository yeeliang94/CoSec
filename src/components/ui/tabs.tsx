'use client';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Where roving focus moves when a tab receives `key`, or null when the key is
 * not a tablist key. Arrows wrap at both ends; Home and End go to the edges.
 */
export function rovingIndex(key: string, index: number, length: number): number | null {
  switch (key) {
    case 'ArrowRight':
      return (index + 1) % length;
    case 'ArrowLeft':
      return (index - 1 + length) % length;
    case 'Home':
      return 0;
    case 'End':
      return length - 1;
    default:
      return null;
  }
}

/** The element id of one tab button. */
export const tabId = (idPrefix: string, id: string) => `${idPrefix}-tab-${id}`;
/** The element id of the panel one tab opens. */
export const tabPanelId = (idPrefix: string, id: string) => `${idPrefix}-panel-${id}`;

export type TabItem<T extends string> = { id: T; label: string };

/**
 * Views of one record (DESIGN.md "Tabs"): a row of tabs (role=tablist) with roving keyboard
 * focus: only the selected tab is in the tab order, and Arrow, Home and End move between tabs.
 *
 * With no `className` the strip is the design system's `.tabs` (words on one line over a
 * hairline, the chosen tab ink, 600, with a slate underline). Older screens pass their own
 * `className`, `tabClassName` and `activeClassName`; those keep working until the screen moves.
 * With `controls`, every tab points at that one panel; otherwise each tab controls
 * `tabPanelId(idPrefix, id)`.
 */
export function Tabs<T extends string>({
  tabs,
  selected,
  onChange,
  ariaLabel,
  idPrefix,
  className = 'tabs',
  tabClassName,
  activeClassName,
  controls,
}: {
  tabs: TabItem<T>[];
  selected: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  idPrefix: string;
  className?: string;
  tabClassName?: string;
  activeClassName?: string;
  controls?: string;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const sliding = className === 'tabs';
  const [bar, setBar] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    if (!sliding) return;
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      const activeEl = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (!activeEl) {
        setBar(null);
        return;
      }
      setBar((prev) =>
        prev && prev.left === activeEl.offsetLeft && prev.width === activeEl.offsetWidth
          ? prev
          : { left: activeEl.offsetLeft, width: activeEl.offsetWidth },
      );
    };
    measure();
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(list);
    for (const child of list.querySelectorAll<HTMLElement>('[role="tab"]')) {
      observer?.observe(child);
    }
    return () => observer?.disconnect();
  }, [sliding, selected, tabs]);
  return (
    <div
      ref={listRef}
      className={bar ? `${className} tabs-sliding` : className}
      role="tablist"
      aria-label={ariaLabel}
    >
      {tabs.map((tab, index) => {
        const active = tab.id === selected;
        const classes = [tabClassName, active ? activeClassName : ''].filter(Boolean).join(' ');
        return (
          <button
            type="button"
            role="tab"
            key={tab.id}
            id={tabId(idPrefix, tab.id)}
            className={classes || undefined}
            aria-selected={active}
            aria-controls={controls ?? tabPanelId(idPrefix, tab.id)}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => {
              const next = rovingIndex(event.key, index, tabs.length);
              if (next === null) return;
              event.preventDefault();
              onChange(tabs[next].id);
              document.getElementById(tabId(idPrefix, tabs[next].id))?.focus();
            }}
          >
            {tab.label}
          </button>
        );
      })}
      {sliding && bar ? (
        <span
          className="tabs-indicator"
          aria-hidden="true"
          style={{ transform: `translateX(${bar.left}px) scaleX(${bar.width})` }}
        />
      ) : null}
    </div>
  );
}

/**
 * The panel a tab opens. Pass `hidden` to keep an inactive panel mounted but
 * out of view; pass `id` when one panel serves every tab and `tabKey` names
 * the tab currently shown in it. New screens pass `className="tabpanel"` (16px under the tabs).
 */
export function TabPanel({
  idPrefix,
  tabKey,
  id,
  hidden,
  className,
  children,
}: {
  idPrefix: string;
  tabKey: string;
  id?: string;
  hidden?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={className}
      role="tabpanel"
      id={id ?? tabPanelId(idPrefix, tabKey)}
      aria-labelledby={tabId(idPrefix, tabKey)}
      hidden={hidden || undefined}
    >
      {children}
    </div>
  );
}
