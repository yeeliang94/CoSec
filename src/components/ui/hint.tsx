'use client';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './icon';
import { anchorName, anchorStyle, anchoredStyle, hidePopover, showPopover } from './anchor';

/** True where the browser opens hints itself from `interestfor` (newer Chrome and Edge). */
function nativeInterest() {
  return (
    typeof HTMLButtonElement !== 'undefined' && 'interestForElement' in HTMLButtonElement.prototype
  );
}

/**
 * One short sentence shown on hover and keyboard focus (DESIGN.md "More about something").
 *
 * With no children it draws the information icon as the trigger. With children it wraps them
 * (a disabled button, a cut-short cell) and shows the hint when the pointer or focus is on them.
 * Built on `popover="hint"` with `interestfor`; where the browser does not open it from
 * `interestfor` yet, hover and focus listeners open it instead. Never the only place a blocker is
 * stated.
 */
export function Hint({
  text,
  children,
  label = 'More information',
  focusable = false,
  block = false,
  disabled = false,
  align = 'start',
  onActivate,
  shouldOpen,
}: {
  text: ReactNode;
  children?: ReactNode;
  /** The information icon's accessible name, when there are no children. */
  label?: string;
  /** Put the wrapped content in the tab order (for text that is not itself focusable). */
  focusable?: boolean;
  /** Fill the width of the parent (a table cell or key fact), so cut text can be measured. */
  block?: boolean;
  /** Keep the wrapper but never show the hint (for example text that fits after all). */
  disabled?: boolean;
  /** Which edge of the trigger the hint lines up with. */
  align?: 'start' | 'end';
  /**
   * What a click, Enter or Space on the wrapped content does while it is off: for a disabled
   * Save, go to the first problem.
   */
  onActivate?: () => void;
  /** Optional lazy check run on hover/focus; returning false suppresses the popover. */
  shouldOpen?: () => boolean;
}) {
  const reactId = useId();
  const hintId = `hint-${reactId}`;
  const anchor = anchorName('hint', reactId);
  const host = useRef<HTMLElement>(null);
  const pop = useRef<HTMLSpanElement>(null);
  const shouldOpenRef = useRef(shouldOpen);
  shouldOpenRef.current = shouldOpen;
  const icon = !children;

  // Wrapped content a keyboard cannot reach on its own (a disabled button, plain text) puts the
  // wrapper in the tab order, so its hint shows on keyboard focus too.
  useLayoutEffect(() => {
    const element = host.current;
    if (!element || icon) return;
    const reachable = element.querySelector(
      'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    );
    if (!disabled && (focusable || !reachable)) element.tabIndex = 0;
    else element.removeAttribute('tabindex');
  }, [disabled, focusable, icon]);

  useEffect(() => {
    const trigger = host.current;
    if (!trigger || disabled || (icon && nativeInterest())) return;
    const open = () => {
      if (shouldOpenRef.current && !shouldOpenRef.current()) return;
      showPopover(pop.current);
    };
    const close = () => hidePopover(pop.current);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && pop.current?.matches(':popover-open')) {
        event.stopPropagation();
        close();
      }
    };
    trigger.addEventListener('pointerenter', open);
    trigger.addEventListener('pointerleave', close);
    trigger.addEventListener('focusin', open);
    trigger.addEventListener('focusout', close);
    trigger.addEventListener('keydown', onKey);
    return () => {
      trigger.removeEventListener('pointerenter', open);
      trigger.removeEventListener('pointerleave', close);
      trigger.removeEventListener('focusin', open);
      trigger.removeEventListener('focusout', close);
      trigger.removeEventListener('keydown', onKey);
      close();
    };
  }, [disabled, icon]);

  const popover = disabled ? null : (
    <span
      ref={pop}
      id={hintId}
      className="hint"
      data-align={align}
      role="tooltip"
      style={anchoredStyle(anchor)}
      {...{ popover: 'hint' }}
    >
      {text}
    </span>
  );

  if (icon)
    return (
      <>
        <button
          ref={host as React.RefObject<HTMLButtonElement>}
          type="button"
          className="hint-icon"
          aria-label={label}
          aria-describedby={hintId}
          style={anchorStyle(anchor)}
          {...{ interestfor: hintId }}
        >
          <Icon kind="info" />
        </button>
        {popover}
      </>
    );

  return (
    <span
      ref={host as React.RefObject<HTMLSpanElement>}
      className={block ? 'hint-host block' : 'hint-host'}
      aria-describedby={disabled ? undefined : hintId}
      data-jump={onActivate ? '' : undefined}
      style={anchorStyle(anchor)}
      onClick={onActivate}
      onKeyDown={
        onActivate
          ? (event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              onActivate();
            }
          : undefined
      }
    >
      {children}
      {popover}
    </span>
  );
}

// One shared ResizeObserver for all CutText cells on the page, instead of 150-200 observers per table.
const cutListeners = new WeakMap<Element, () => void>();
let sharedCutObserver: ResizeObserver | null = null;
function observeCut(element: Element, onResize: () => void) {
  if (!sharedCutObserver && typeof ResizeObserver !== 'undefined') {
    sharedCutObserver = new ResizeObserver((entries) => {
      for (const entry of entries) cutListeners.get(entry.target)?.();
    });
  }
  cutListeners.set(element, onResize);
  sharedCutObserver?.observe(element);
  return () => {
    cutListeners.delete(element);
    sharedCutObserver?.unobserve(element);
  };
}

/**
 * Words in a table cell or key fact that may be cut short with an ellipsis. When they are cut,
 * the full text shows in a hint on hover and keyboard focus. Never use it for numbers, dates,
 * amounts or registration numbers: make their column wide enough instead.
 */
export function CutText({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  const figure = isFigure(text);
  useEffect(() => {
    const element = ref.current;
    if (!element || figure) return;
    const measure = () => setCut(element.scrollWidth > element.clientWidth + 1);
    const frame = window.requestAnimationFrame(measure);
    const stop = observeCut(element, measure);
    return () => {
      window.cancelAnimationFrame(frame);
      stop();
    };
  }, [text, figure]);
  // A date, number, amount or registration number is never cut: its column is made wide enough.
  if (figure) return <span className={className}>{text}</span>;
  return (
    <Hint text={text} block focusable={cut} disabled={!cut}>
      <span ref={ref} className={className ? `cut ${className}` : 'cut'}>
        {text}
      </span>
    </Hint>
  );
}

/** A date ("5 Nov 2026"), number, amount or registration number: never cut short. */
export function isFigure(text: string) {
  const value = text.trim();
  return (
    /^\d{1,2} [A-Z][a-z]{2} \d{4}(, \d{1,2}:\d{2})?$/.test(value) ||
    /^[-+(]?[\d][\d.,\s/%-]*\)?$/.test(value)
  );
}
