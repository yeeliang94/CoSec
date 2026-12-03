import type { CSSProperties } from 'react';

/** A CSS anchor name built from a React id (which may hold characters a CSS ident cannot). */
export function anchorName(prefix: string, reactId: string) {
  return `--${prefix}-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

/** Style for the element others are placed against (CSS anchor positioning). */
export function anchorStyle(name: string): CSSProperties {
  return { anchorName: name } as CSSProperties;
}

/** Style for a popover placed against `name`. */
export function anchoredStyle(name: string): CSSProperties {
  return { positionAnchor: name } as CSSProperties;
}

/** Shows a popover if it is not already open; older engines throw on a repeat call. */
export function showPopover(element: HTMLElement | null) {
  if (!element || element.matches(':popover-open')) return;
  try {
    element.showPopover();
  } catch {
    // Disconnected or already shown by the browser itself: nothing to do.
  }
}
export function hidePopover(element: HTMLElement | null) {
  if (!element || !element.matches(':popover-open')) return;
  try {
    element.hidePopover();
  } catch {
    // Already hidden.
  }
}
