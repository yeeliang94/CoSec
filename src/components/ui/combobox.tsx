'use client';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Icon } from './icon';
import { anchorName, anchorStyle, anchoredStyle, hidePopover, showPopover } from './anchor';
import { chooseSide, listboxKey } from './listbox';
import { announceChoice } from './dropdown';
import {
  filterOptions,
  initialActive,
  pickOnLeave,
  searchKey,
  type ComboboxOption,
  type ComboboxResults,
} from './combobox-logic';

export type { ComboboxOption } from './combobox-logic';

export type ComboboxProps = {
  /** The chosen value ('' for none). Always controlled. */
  value: string;
  onChange: (value: string, option: ComboboxOption | null) => void;
  /** A list held on the page, filtered as the person types. */
  options?: ComboboxOption[];
  /**
   * Asks the server instead (people, MSIC codes). `complete: false` means the answer was cut
   * short, so it cannot prove a typed name is unique.
   */
  search?: (query: string) => Promise<{ options: ComboboxOption[]; complete?: boolean }>;
  /** Letters needed before `search` runs. */
  minQuery?: number;
  /** The chosen value's words when it is not among the options (a saved code, a loaded person). */
  valueLabel?: string;
  /** A first row that empties an optional field ("No code"), shown while something is chosen. */
  clearLabel?: string;
  /** A last row for the typed text itself ("Someone new: Lee Mei"); null offers none. */
  create?: (query: string) => ComboboxOption | null;
  placeholder?: string;
  searchPlaceholder?: string;
  /** Words shown when nothing matches. */
  emptyText?: string;
  name?: string;
  form?: string;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  className?: string;
};

const SEARCH_DELAY = 250;
const LIST_MAX = 320;
const ROW = 36;

/**
 * The searchable dropdown (DESIGN.md "Pick from a long list"): the Dropdown's button and floating
 * list, with a search field at the top of the open list that filters the rows as the person types.
 * Works on a list held on the page (`options`) or on the server's answers (`search`).
 *
 * A typed text that exactly matches one option's name (`match`, else its label) is the row under
 * the arrow keys, so Enter takes it; leaving the field (Tab, a click elsewhere) also takes it, even
 * when the server answers after the person left. Namesakes take nothing: the person must choose.
 */
export function Combobox({
  value,
  onChange,
  options,
  search,
  minQuery = 2,
  valueLabel,
  create,
  clearLabel,
  placeholder = '',
  searchPlaceholder = 'Search',
  emptyText = 'No matches',
  name,
  form,
  required,
  disabled,
  id,
  className,
  ...aria
}: ComboboxProps) {
  const reactId = useId();
  const buttonId = id ?? `cb-${reactId}`;
  const listId = `cb-list-${reactId}`;
  const anchor = anchorName('cb', reactId);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [answer, setAnswer] = useState<ComboboxResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(-1);
  const [side, setSide] = useState<'bottom' | 'top'>('bottom');
  const [label, setLabel] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const native = useRef<HTMLSelectElement>(null);
  const announce = useRef(false);
  const dismissedByPointer = useRef(false);
  /** How the list is closing: chosen and Escape keep the value; anything else is "leaving". */
  const closing = useRef<'choose' | 'escape' | null>(null);
  /** Text the person left with before its answer arrived, settled when it does. */
  const leftWith = useRef('');
  const valueRef = useRef(value);
  valueRef.current = value;

  const typed = query.trim();
  // The answer the rows show: the page's own list filtered now, or the server's latest answer.
  const results: ComboboxResults | null = useMemo(() => {
    if (options) return { query: typed, options: filterOptions(options, typed), complete: true };
    if (typed.length < minQuery) return null;
    return answer?.query === typed ? answer : null;
  }, [options, typed, minQuery, answer]);
  const createOption = typed && create ? create(typed) : null;
  const clearRow: ComboboxOption | null =
    clearLabel && value && !typed ? { value: '', label: clearLabel } : null;
  const rows = useMemo(
    () => [
      ...(clearRow ? [clearRow] : []),
      ...(results?.options ?? []),
      ...(createOption ? [createOption] : []),
    ],
    // clearRow and createOption are rebuilt every render; their words name them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [results, createOption?.value, clearRow?.label],
  );

  const known =
    options?.find((o) => o.value === value) ?? answer?.options.find((o) => o.value === value);
  const shownLabel = value ? (known?.label ?? valueLabel ?? label ?? value) : '';

  const choose = useCallback(
    (option: ComboboxOption | null | undefined, focusButton = true) => {
      if (!option || option.disabled) return;
      setLabel(option.label);
      leftWith.current = '';
      if (list.current?.matches(':popover-open')) {
        closing.current = 'choose';
        hidePopover(list.current);
      }
      if (focusButton) button.current?.focus();
      if (option.value === valueRef.current) return;
      announce.current = true;
      onChange(option.value, option);
    },
    [onChange],
  );

  // The server's answer for what was typed, a moment after typing stops.
  useEffect(() => {
    if (!search) return;
    const q = query.trim();
    if (q.length < minQuery) {
      setLoading(false);
      return;
    }
    let live = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      search(q)
        .then((r) => {
          if (!live) return;
          setAnswer({ query: q, options: r.options, complete: r.complete !== false });
        })
        .catch(() => live && setAnswer({ query: q, options: [], complete: false }))
        .finally(() => live && setLoading(false));
    }, SEARCH_DELAY);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // `search` is usually an inline function; the typed text is what asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, minQuery]);

  // The row under the arrow keys follows the rows: the exact match, else the first.
  useEffect(() => {
    if (open) setActive(initialActive(rows, typed));
  }, [rows, typed, open]);

  // A text left before its answer arrived is settled when the answer comes.
  useEffect(() => {
    const left = leftWith.current;
    if (!left || open) return;
    const picked = pickOnLeave(results, left, createOption);
    if (picked) choose(picked, false);
    else if (results?.query === left && !loading) leftWith.current = '';
  }, [results, open, loading, createOption, choose]);

  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  // The popover can close on its own (a click outside, Escape): follow it.
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const onToggle = (event: Event) => {
      const next = (event as ToggleEvent).newState === 'open';
      setOpen(next);
      if (next) return;
      const reason = closing.current;
      closing.current = null;
      setActive(-1);
      // Text still waiting for its answer keeps its search running.
      if (!reason && leaveRef.current()) return;
      setQuery('');
    };
    element.addEventListener('toggle', onToggle);
    return () => element.removeEventListener('toggle', onToggle);
  }, []);

  // Tell the form about a choice, the same way a native select would.
  useEffect(() => {
    if (!announce.current) return;
    announce.current = false;
    if (native.current) announceChoice(native.current);
  }, [value]);

  useEffect(() => {
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, listId]);

  /**
   * Leaving with typed text: take the one exact match, or the new row. Returns true while the
   * text waits for the server's answer.
   */
  function leave() {
    const text = query.trim();
    if (!text) return false;
    const picked = pickOnLeave(results, text, createOption);
    if (picked) {
      choose(picked, false);
      return false;
    }
    const waiting = Boolean(search) && (loading || results?.query !== text);
    leftWith.current = waiting ? text : '';
    return waiting;
  }

  const show = (initial = '') => {
    if (!button.current || !list.current) return;
    setSide(chooseSide(button.current.getBoundingClientRect(), LIST_MAX, window.innerHeight));
    leftWith.current = '';
    setQuery(initial);
    showPopover(list.current);
    input.current?.focus();
  };
  const close = () => {
    closing.current = 'escape';
    hidePopover(list.current);
    button.current?.focus();
  };

  const onButtonKey = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key.length === 1 && event.key !== ' ') {
      // Typing on the closed field starts the search with that letter.
      event.preventDefault();
      show(event.key);
      return;
    }
    const { action, preventDefault } = listboxKey(
      event.key,
      { open: false, active: -1, selected: -1 },
      [],
    );
    if (preventDefault) event.preventDefault();
    if (action.type === 'open') show();
  };

  const onSearchKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const { action, preventDefault } = searchKey(
      event.key,
      { active, selected: rows.findIndex((o) => o.value === value) },
      rows,
      { alt: event.altKey, ctrl: event.ctrlKey, meta: event.metaKey, shift: event.shiftKey },
    );
    if (preventDefault) event.preventDefault();
    switch (action.type) {
      case 'move':
        setActive(action.active);
        break;
      case 'choose':
        choose(rows[action.index]);
        break;
      case 'close':
        // Escape closes the list only; it must not also close the drawer around it.
        event.stopPropagation();
        close();
        break;
      // Tab: focus moves on by itself; the blur below closes the list and settles the text.
    }
  };

  const status = loading
    ? 'Searching…'
    : search && typed.length < minQuery
      ? `Type ${minQuery} or more letters`
      : !rows.length
        ? emptyText
        : '';

  const classes = ['dd', 'cb', open ? 'open' : '', className ?? ''].filter(Boolean).join(' ');
  const activeId = active >= 0 && rows[active] ? `${listId}-${active}` : undefined;

  return (
    <div className={classes} ref={root}>
      <button
        ref={button}
        id={buttonId}
        type="button"
        className="dd-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-required={required || undefined}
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
          if (open) close();
          else show();
        }}
        onKeyDown={onButtonKey}
        {...aria}
      >
        <span className="dd-value">
          <span className={shownLabel ? 'dd-label' : 'dd-label dd-placeholder'}>
            {shownLabel || placeholder}
          </span>
        </span>
        <Icon kind="chevron" className="dd-chev" />
      </button>
      <div
        ref={list}
        id={listId}
        popover="auto"
        className="dd-list"
        data-side={side}
        style={{ ...anchoredStyle(anchor), maxHeight: LIST_MAX }}
      >
        <div className="dd-search">
          <Icon kind="search" />
          <input
            ref={input}
            type="text"
            role="combobox"
            className="dd-search-input"
            autoComplete="off"
            spellCheck={false}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            aria-expanded={open}
            aria-controls={`${listId}-opts`}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onSearchKey}
            onBlur={(event) => {
              const next = event.relatedTarget as Node | null;
              if (next && root.current?.contains(next)) return;
              // Focus left the field (Tab or a click elsewhere): close and settle the text.
              hidePopover(list.current);
            }}
          />
        </div>
        <div
          className="dd-opts"
          role="listbox"
          id={`${listId}-opts`}
          aria-labelledby={buttonId}
          style={{ minHeight: rows.length ? undefined : ROW }}
        >
          {rows.map((option, index) => (
            <div
              key={option.value}
              id={`${listId}-${index}`}
              role="option"
              className="dd-opt"
              data-active={index === active ? '' : undefined}
              aria-selected={option.value === value}
              aria-disabled={option.disabled || undefined}
              onPointerDown={(event) => event.preventDefault()}
              onPointerMove={() => {
                if (!option.disabled && index !== active) setActive(index);
              }}
              onClick={() => choose(option)}
            >
              <span className="dd-opt-label">
                {option.label}
                {option.note ? <span className="dd-opt-note">{option.note}</span> : null}
              </span>
              <span className="dd-opt-end">
                {option.value === value ? <Icon kind="tick" className="dd-tick" /> : null}
              </span>
            </div>
          ))}
          {status ? (
            <p className="dd-status" role="status">
              {status}
            </p>
          ) : null}
        </div>
      </div>
      <select
        ref={native}
        className="dd-native"
        name={name}
        form={form}
        value={value}
        required={required}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
        onChange={() => {}}
        onFocus={() => button.current?.focus()}
      >
        <option value="" />
        {value ? <option value={value}>{shownLabel}</option> : null}
      </select>
    </div>
  );
}
