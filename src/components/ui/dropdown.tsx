'use client';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Icon } from '@/components/workspace';
import { anchorName, anchorStyle, anchoredStyle, hidePopover, showPopover } from './anchor';
import { chooseSide, listboxKey, typeaheadMatch, type ListboxOption } from './listbox';

export type DropdownOption = ListboxOption & {
  /** Muted words after the label, before the tick (for example a count of uses). */
  note?: ReactNode;
};

export type DropdownProps = {
  options: DropdownOption[];
  /** Controlled value. Leave out and use `defaultValue` for a form-owned (uncontrolled) list. */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** Field name: the value is sent with the form, and form `onChange`/`onInput` see changes. */
  name?: string;
  /** Ties the hidden value to a form elsewhere on the page (a drawer's fixed action bar). */
  form?: string;
  required?: boolean;
  disabled?: boolean;
  /** Muted words shown while nothing is chosen ("Choose a company"). */
  placeholder?: string;
  /** The button's id, so a `<label htmlFor>` (or `Field`) names it. */
  id?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  /**
   * "bare": no edge or padding, list as wide as its widest choice; used inside `ListFilter`.
   * "compact": 28px high with 8px sides, filling its table cell (`td.ctl`).
   */
  variant?: 'field' | 'bare' | 'compact';
  className?: string;
  /** A row under the choices, split by a hairline (for example "Manage document types"). */
  footer?: ReactNode;
};

const TYPEAHEAD_MS = 500;
const ROW = 36;
const LIST_PADDING = 18; // 8px padding top and bottom plus the 1px see-through edge.
const LIST_MAX = 320;

/**
 * Our own dropdown (DESIGN.md "Pick from a list"): a 36px button in the field look and a floating
 * list built on `popover`, placed by CSS anchor positioning. Focus stays on the button; the row
 * under the arrow keys is announced with aria-activedescendant. Enter and Space choose without
 * ever submitting a form. Inside a form, a hidden `select` mirrors the value so FormData, native
 * `required` checks, form reset and React's form `onChange`/`onInput` all keep working.
 */
export function Dropdown({
  options,
  value,
  defaultValue = '',
  onChange,
  name,
  form,
  required,
  disabled,
  placeholder = '',
  id,
  variant = 'field',
  className,
  footer,
  ...aria
}: DropdownProps) {
  const reactId = useId();
  const buttonId = id ?? `dd-${reactId}`;
  const listId = `dd-list-${reactId}`;
  const anchor = anchorName('dd', reactId);
  const [inner, setInner] = useState(defaultValue);
  const current = value !== undefined ? value : inner;
  const selected = options.findIndex((option) => option.value === current);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [side, setSide] = useState<'bottom' | 'top'>('bottom');
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const native = useRef<HTMLSelectElement>(null);
  const typed = useRef({ buffer: '', timer: 0 });
  const dismissedByPointer = useRef(false);
  const announce = useRef(false);
  const bare = variant === 'bare';

  // The popover can close on its own (a click outside, Escape): follow it.
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const onToggle = (event: Event) => {
      const next = (event as ToggleEvent).newState === 'open';
      setOpen(next);
      if (!next) setActive(-1);
    };
    element.addEventListener('toggle', onToggle);
    return () => element.removeEventListener('toggle', onToggle);
  }, []);

  // Tell the form about a choice, the same way a native select would.
  useEffect(() => {
    if (!announce.current) return;
    announce.current = false;
    native.current?.dispatchEvent(new Event('input', { bubbles: true }));
    native.current?.dispatchEvent(new Event('change', { bubbles: true }));
  }, [current]);

  // Form reset returns an uncontrolled dropdown to its first value.
  useEffect(() => {
    const owner = native.current?.form;
    if (!owner || value !== undefined) return;
    const onReset = () => setInner(defaultValue);
    owner.addEventListener('reset', onReset);
    return () => owner.removeEventListener('reset', onReset);
  }, [defaultValue, value]);

  useEffect(() => {
    if (!open || active < 0) return;
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, listId]);

  const show = useCallback(
    (activeIndex: number) => {
      if (!button.current || !list.current) return;
      const height = Math.min(
        LIST_MAX,
        options.length * ROW + LIST_PADDING + (footer ? ROW + 17 : 0),
      );
      setSide(chooseSide(button.current.getBoundingClientRect(), height, window.innerHeight));
      setActive(activeIndex);
      showPopover(list.current);
    },
    [options.length, footer],
  );
  const hide = useCallback(() => hidePopover(list.current), []);

  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    hide();
    button.current?.focus();
    if (option.value === current) return;
    announce.current = true;
    if (value === undefined) setInner(option.value);
    onChange?.(option.value);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const { action, preventDefault } = listboxKey(event.key, { open, active, selected }, options, {
      alt: event.altKey,
      ctrl: event.ctrlKey,
      meta: event.metaKey,
    });
    if (preventDefault) event.preventDefault();
    switch (action.type) {
      case 'open':
        show(action.active);
        break;
      case 'move':
        setActive(action.active);
        break;
      case 'choose':
        choose(action.index);
        break;
      case 'close':
        // Escape closes the list only; it must not also close the drawer around it.
        event.stopPropagation();
        hide();
        break;
      case 'close-and-leave':
        hide();
        break;
      case 'type': {
        window.clearTimeout(typed.current.timer);
        typed.current.buffer += action.char;
        typed.current.timer = window.setTimeout(() => {
          typed.current.buffer = '';
        }, TYPEAHEAD_MS);
        const from = open ? active : selected;
        const match = typeaheadMatch(options, typed.current.buffer, from);
        if (match < 0) break;
        if (open) setActive(match);
        else show(match);
        break;
      }
    }
  };

  const chosen = selected >= 0 ? options[selected] : null;
  const classes = [
    'dd',
    bare ? 'bare' : '',
    variant === 'compact' ? 'compact' : '',
    open ? 'open' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes}>
      <button
        ref={button}
        id={buttonId}
        type="button"
        className="dd-btn"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        aria-required={required || undefined}
        disabled={disabled}
        style={anchorStyle(anchor)}
        onPointerDown={() => {
          // A click on the button while open is the list's own light dismiss: do not reopen.
          dismissedByPointer.current = open;
        }}
        onClick={() => {
          if (dismissedByPointer.current) {
            dismissedByPointer.current = false;
            return;
          }
          if (open) hide();
          else show(selected >= 0 ? selected : options.findIndex((option) => !option.disabled));
        }}
        onKeyDown={onKeyDown}
        {...aria}
      >
        <span className="dd-value">
          <span className={chosen ? 'dd-label' : 'dd-label dd-placeholder'}>
            {chosen ? chosen.label : placeholder}
          </span>
          {bare
            ? null
            : [placeholder, ...options.map((option) => option.label)].map((label, index) => (
                <span className="dd-size" aria-hidden="true" key={index}>
                  {label}
                </span>
              ))}
        </span>
        <Icon kind="chevron" className="dd-chev" />
      </button>
      <div
        ref={list}
        id={listId}
        popover="auto"
        className="dd-list"
        data-side={side}
        style={anchoredStyle(anchor)}
      >
        <div className="dd-opts" role="listbox" aria-labelledby={buttonId}>
          {options.map((option, index) => (
            <div
              key={option.value}
              id={`${listId}-${index}`}
              role="option"
              className="dd-opt"
              data-value={option.value}
              aria-selected={index === selected}
              aria-disabled={option.disabled || undefined}
              data-active={index === active || undefined}
              onPointerMove={() => {
                if (!option.disabled && index !== active) setActive(index);
              }}
              onClick={() => choose(index)}
            >
              <span className="dd-opt-label">{option.label}</span>
              <span className="dd-opt-end">
                {option.note ? <span className="muted">{option.note}</span> : null}
                {index === selected ? <Icon kind="tick" className="dd-tick" /> : null}
              </span>
            </div>
          ))}
        </div>
        {footer ? <div className="dd-foot">{footer}</div> : null}
      </div>
      {name ? (
        <select
          ref={native}
          className="dd-native"
          name={name}
          form={form}
          value={current}
          required={required}
          disabled={disabled}
          tabIndex={-1}
          aria-hidden="true"
          onChange={() => {}}
          onFocus={() => button.current?.focus()}
          onInvalid={() => {
            // The browser focuses the first invalid control; send focus on to the button.
            window.setTimeout(() => button.current?.focus());
          }}
        >
          {options.some((option) => option.value === '') ? null : <option value="" />}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}
