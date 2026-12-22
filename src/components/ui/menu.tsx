'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Icon } from './icon';
import { anchorName, anchorStyle, anchoredStyle, hidePopover, showPopover } from './anchor';
import { chooseSide } from './listbox';

export type RowMenuItem = {
  label: string;
  onSelect: () => void;
  /** Ask once more inside the menu before acting. */
  confirm?: { label: string; cancelLabel: string };
  /** Shown in red (Archive, Delete). */
  danger?: boolean;
  /** One of several settings, or a setting that is on or off: a tick shows when it is on. */
  checked?: boolean;
};

const ITEM = 36;
const MENU_PADDING = 18;

/**
 * A row's other actions (DESIGN.md "RowMenu"): one compact "More actions" button per row that
 * opens a menu. With `trigger`, the button is a link with those words instead (a section
 * heading's "Record entry" link that offers several kinds of entry). The menu is a `popover` placed by the browser against its button (CSS anchor
 * positioning), so a table's own scrolling cannot clip it and it follows the row as the page
 * scrolls. It opens upwards when there is no room below. Arrow keys, Home and End move; Escape
 * closes and returns focus to the button; a click outside closes it.
 */
export function RowMenu({
  name,
  items,
  disabled,
  trigger,
}: {
  /** What the menu acts on ("Aster Advisory"), or the menu's own name when `trigger` is given. */
  name: string;
  items: RowMenuItem[];
  disabled?: boolean;
  /** The words of a link-style trigger, in place of the "More actions" icon button. */
  trigger?: ReactNode;
}) {
  const reactId = useId();
  const menuId = `row-menu-${reactId}`;
  const anchor = anchorName('row-menu', reactId);
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<'bottom' | 'top'>('bottom');
  const [confirming, setConfirming] = useState<RowMenuItem | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const dismissedByPointer = useRef(false);
  const entries = () => [
    ...(menu.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []),
  ];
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
      if (next) return;
      setConfirming(null);
      // Closed by Escape or a click outside while focus was inside: bring focus home.
      if (element.contains(document.activeElement)) button.current?.focus();
    };
    element.addEventListener('toggle', onToggle);
    return () => element.removeEventListener('toggle', onToggle);
  }, []);

  useEffect(() => {
    if (!open) return;
    // Start on the first action; when asking to confirm, start on the safe choice.
    const list = entries();
    (confirming ? list.at(-1) : list[0])?.focus();
  }, [open, confirming]);

  const shown = confirming ? 2 : items.length;
  return (
    <>
      <button
        ref={button}
        type="button"
        className={trigger ? 'link' : 'quiet icon compact tl-more'}
        aria-label={trigger ? undefined : `More actions for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        disabled={disabled}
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
          setSide(chooseSide(rect, shown * ITEM + MENU_PADDING, window.innerHeight));
          showPopover(menu.current);
        }}
        onKeyDown={(event) => {
          // Down on the closed button opens the menu, as on a dropdown.
          if (event.key !== 'ArrowDown' || open) return;
          event.preventDefault();
          button.current?.click();
        }}
      >
        {trigger ?? <Icon kind="more" />}
      </button>
      <div
        ref={menu}
        id={menuId}
        popover="auto"
        className="menu"
        data-side={side}
        role="menu"
        aria-label={trigger ? name : `Actions for ${name}`}
        style={anchoredStyle(anchor)}
        onKeyDown={(event) => {
          const list = entries();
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
        {confirming ? (
          <>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="menu-item danger"
              onClick={() => {
                const chosen = confirming;
                close();
                chosen.onSelect();
              }}
            >
              {confirming.confirm!.label}
            </button>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="menu-item"
              onClick={() => close()}
            >
              {confirming.confirm!.cancelLabel}
            </button>
          </>
        ) : (
          items.map((item) => (
            <button
              type="button"
              role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
              aria-checked={item.checked}
              tabIndex={-1}
              key={item.label}
              className={item.danger ? 'menu-item danger' : 'menu-item'}
              onClick={() => {
                if (item.confirm) return setConfirming(item);
                close();
                item.onSelect();
              }}
            >
              {item.label}
              {item.checked ? <Icon kind="tick" className="menu-check" /> : null}
            </button>
          ))
        )}
      </div>
    </>
  );
}
