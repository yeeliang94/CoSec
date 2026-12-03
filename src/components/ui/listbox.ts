/**
 * Pure keyboard model for the Dropdown (DESIGN.md "Pick from a list"), kept free of React and the
 * DOM so it can be tested on its own.
 *
 * Keys: Down or Up opens it; arrows, Home and End move; typing jumps to a match; Enter or Space
 * chooses; Escape closes; Tab closes and moves on.
 */
export type ListboxOption = { value: string; label: string; disabled?: boolean };

export type ListboxState = {
  open: boolean;
  /** Index of the row under the arrow keys, or -1 for none. */
  active: number;
  /** Index of the chosen row, or -1 when nothing is chosen. */
  selected: number;
};

export type ListboxAction =
  | { type: 'open'; active: number }
  | { type: 'move'; active: number }
  | { type: 'choose'; index: number }
  | { type: 'close' }
  /** Tab: close and let the browser move focus on. */
  | { type: 'close-and-leave' }
  /** A printable character: the caller adds it to the typeahead buffer. */
  | { type: 'type'; char: string }
  | { type: 'none' };

export type ListboxResult = { action: ListboxAction; preventDefault: boolean };

const none: ListboxResult = { action: { type: 'none' }, preventDefault: false };

/** The next enabled index from `from` in `step` direction (no wrapping), or `from` if none. */
export function nextEnabled(options: readonly ListboxOption[], from: number, step: 1 | -1) {
  for (let i = from + step; i >= 0 && i < options.length; i += step)
    if (!options[i].disabled) return i;
  return from;
}
export function firstEnabled(options: readonly ListboxOption[]) {
  return nextEnabled(options, -1, 1);
}
export function lastEnabled(options: readonly ListboxOption[]) {
  return nextEnabled(options, options.length, -1);
}

/** What a key press on the dropdown button does, given the current state. */
export function listboxKey(
  key: string,
  state: ListboxState,
  options: readonly ListboxOption[],
  modifiers: { alt?: boolean; ctrl?: boolean; meta?: boolean } = {},
): ListboxResult {
  if (modifiers.ctrl || modifiers.meta) return none;
  const start = state.selected >= 0 ? state.selected : firstEnabled(options);
  if (!state.open) {
    switch (key) {
      case 'ArrowDown':
      case 'ArrowUp':
      case 'Enter':
      case ' ':
        return { action: { type: 'open', active: start }, preventDefault: true };
      case 'Home':
        return { action: { type: 'open', active: firstEnabled(options) }, preventDefault: true };
      case 'End':
        return { action: { type: 'open', active: lastEnabled(options) }, preventDefault: true };
      default:
        return printable(key, modifiers.alt);
    }
  }
  switch (key) {
    case 'ArrowDown':
      if (modifiers.alt) return none;
      return {
        action: { type: 'move', active: nextEnabled(options, state.active, 1) },
        preventDefault: true,
      };
    case 'ArrowUp':
      if (modifiers.alt)
        return state.active >= 0
          ? { action: { type: 'choose', index: state.active }, preventDefault: true }
          : { action: { type: 'close' }, preventDefault: true };
      return {
        action: {
          type: 'move',
          active: state.active < 0 ? lastEnabled(options) : nextEnabled(options, state.active, -1),
        },
        preventDefault: true,
      };
    case 'Home':
      return { action: { type: 'move', active: firstEnabled(options) }, preventDefault: true };
    case 'End':
      return { action: { type: 'move', active: lastEnabled(options) }, preventDefault: true };
    case 'Enter':
    case ' ':
      // Never let Enter or Space reach a form: it would submit it.
      return state.active >= 0 && !options[state.active]?.disabled
        ? { action: { type: 'choose', index: state.active }, preventDefault: true }
        : { action: { type: 'close' }, preventDefault: true };
    case 'Escape':
      return { action: { type: 'close' }, preventDefault: true };
    case 'Tab':
      return { action: { type: 'close-and-leave' }, preventDefault: false };
    default:
      return printable(key, modifiers.alt);
  }
}

function printable(key: string, alt?: boolean): ListboxResult {
  if (alt || key.length !== 1 || key === ' ') return none;
  return { action: { type: 'type', char: key }, preventDefault: true };
}

/**
 * The option a typeahead buffer jumps to. Searches from the row after `from`, wrapping, for a label
 * that starts with the buffer. Typing one letter again cycles through the labels starting with it.
 */
export function typeaheadMatch(
  options: readonly ListboxOption[],
  buffer: string,
  from: number,
): number {
  const query = buffer.toLowerCase();
  if (!query) return -1;
  const repeated = query.length > 1 && [...query].every((char) => char === query[0]);
  const needle = repeated ? query[0] : query;
  // A longer buffer refines the current match, so it may stay on the current row.
  const offset = needle.length > 1 ? 0 : 1;
  const start = from < 0 ? 0 : from + offset;
  for (let step = 0; step < options.length; step++) {
    const index = (start + step) % options.length;
    const option = options[index];
    if (!option.disabled && option.label.toLowerCase().startsWith(needle)) return index;
  }
  return -1;
}

/**
 * Whether a floating list opens below or above its button: below unless there is not room for it
 * there and there is more room above.
 */
export function chooseSide(
  button: { top: number; bottom: number },
  listHeight: number,
  viewportHeight: number,
  gap = 4,
): 'bottom' | 'top' {
  const below = viewportHeight - button.bottom - gap;
  const above = button.top - gap;
  return listHeight > below && above > below ? 'top' : 'bottom';
}
