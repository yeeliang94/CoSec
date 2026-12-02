'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { SHARE_ENTRY_LABELS, type ShareEntryKind } from '@/domain/ar1/shares';
import {
  anchorName,
  anchorStyle,
  anchoredStyle,
  hidePopover,
  showPopover,
} from '@/components/ui/anchor';
import { chooseSide } from '@/components/ui/listbox';

const KINDS: ShareEntryKind[] = ['opening', 'allotment', 'transfer', 'buyback'];
const ITEM = 36;
const MENU_PADDING = 18;

/**
 * The share register's heading link, "Record entry", with a menu of the four kinds of entry
 * (prototype 3a). It uses the row menu's look and keys: a popover placed against the link, its
 * right edge on the link's right edge; arrows, Home and End move; Escape closes and returns focus.
 */
export function RecordEntryMenu({ onChoose }: { onChoose: (kind: ShareEntryKind) => void }) {
  const reactId = useId();
  const menuId = `record-entry-${reactId}`;
  const anchor = anchorName('record-entry', reactId);
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<'bottom' | 'top'>('bottom');
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const dismissedByPointer = useRef(false);
  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
  const close = (restoreFocus = true) => {
    hidePopover(menu.current);
    if (restoreFocus) button.current?.focus();
  };
  useEffect(() => {
    const element = menu.current;
    if (!element) return;
    const onToggle = (event: Event) => {
      const next = (event as ToggleEvent).newState === 'open';
      setOpen(next);
      if (!next && element.contains(document.activeElement)) button.current?.focus();
    };
    element.addEventListener('toggle', onToggle);
    return () => element.removeEventListener('toggle', onToggle);
  }, []);
  useEffect(() => {
    if (open) items()[0]?.focus();
  }, [open]);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="link"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        style={anchorStyle(anchor)}
        onPointerDown={() => {
          dismissedByPointer.current = open;
        }}
        onClick={() => {
          if (dismissedByPointer.current) {
            dismissedByPointer.current = false;
            return;
          }
          if (open) return close();
          const rect = button.current!.getBoundingClientRect();
          setSide(chooseSide(rect, KINDS.length * ITEM + MENU_PADDING, window.innerHeight));
          showPopover(menu.current);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' || open) return;
          event.preventDefault();
          button.current?.click();
        }}
      >
        Record entry
      </button>
      <div
        ref={menu}
        id={menuId}
        popover="auto"
        className="menu"
        data-side={side}
        role="menu"
        aria-label="Record entry"
        style={anchoredStyle(anchor)}
        onKeyDown={(event) => {
          const list = items();
          const index = list.indexOf(document.activeElement as HTMLElement);
          const next =
            event.key === 'ArrowDown'
              ? (index + 1) % list.length
              : event.key === 'ArrowUp'
                ? (index - 1 + list.length) % list.length
                : event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? list.length - 1
                    : null;
          if (next !== null) {
            event.preventDefault();
            list[next]?.focus();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            close();
          } else if (event.key === 'Tab') close(false);
        }}
      >
        {KINDS.map((kind) => (
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            key={kind}
            className="menu-item"
            onClick={() => {
              close();
              onChoose(kind);
            }}
          >
            {SHARE_ENTRY_LABELS[kind]}
          </button>
        ))}
      </div>
    </>
  );
}
