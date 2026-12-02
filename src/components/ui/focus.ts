/**
 * Focus helpers for drawers and dialogs (DESIGN.md "Drawer", "Dialog": focus returns to the
 * control that opened it).
 */

const FIELD =
  'input:not([type="hidden"]):not([tabindex="-1"]), textarea, select:not(.dd-native), .dd-btn, [contenteditable="true"]';

/** The first field in `root` a person can type in or choose from, if any. */
export function firstField(root: ParentNode | null): HTMLElement | null {
  if (!root) return null;
  for (const element of Array.from(root.querySelectorAll<HTMLElement>(FIELD))) {
    if ((element as HTMLInputElement).disabled || element.closest('[inert], [hidden]')) continue;
    if (element.checkVisibility && !element.checkVisibility()) continue;
    return element;
  }
  return null;
}

/**
 * Where focus goes back to when a drawer or dialog closes: the control that opened it. A control
 * inside a popover that has since closed (a dropdown's "Add person" row, a menu item) cannot take
 * focus, so the popover's own button does; failing that, `fallback`.
 */
export function focusBack(opener: Element | null, fallback?: HTMLElement | null) {
  let target: HTMLElement | null =
    opener instanceof HTMLElement && opener.isConnected ? opener : null;
  const popover = target?.closest('[popover]');
  if (popover && !popover.matches(':popover-open'))
    target = popover.id
      ? document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(popover.id)}"]`)
      : null;
  if (target && target.checkVisibility && !target.checkVisibility()) target = null;
  (target ?? fallback)?.focus({ preventScroll: true });
}
