/**
 * Pure logic behind the searchable dropdown (`Combobox`), kept free of React and the DOM so it
 * can be tested on its own. Keys follow DESIGN.md "Pick from a list"; in the search field,
 * letters and Space type into the search instead of jumping.
 */
import { listboxKey, type ListboxResult, type ListboxState } from './listbox';
import type { DropdownOption } from './dropdown';

export type ComboboxOption = DropdownOption & {
  /**
   * The text an exact typed match is compared with (a person's full name when the label adds a
   * reference). Defaults to the label.
   */
  match?: string;
  /** More words the search looks in (a code's description), never shown. */
  keywords?: string;
};

/** One search's answer, kept with the text it was made for. */
export type ComboboxResults = {
  query: string;
  options: ComboboxOption[];
  /** False when the answer was cut short, so it cannot prove a name is unique. */
  complete: boolean;
};

const fold = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * The options whose label (or match text or keywords) holds every typed word, in any order.
 * Labels that start with the typed text come first; otherwise the list keeps its order.
 */
export function filterOptions<O extends ComboboxOption>(options: readonly O[], query: string): O[] {
  const needle = fold(query);
  if (!needle) return [...options];
  const words = needle.split(' ');
  const starts: O[] = [];
  const rest: O[] = [];
  for (const option of options) {
    const text = fold(`${option.label} ${option.match ?? ''} ${option.keywords ?? ''}`);
    if (!words.every((word) => text.includes(word))) continue;
    const head = fold(option.match ?? option.label);
    (head.startsWith(needle) || fold(option.label).startsWith(needle) ? starts : rest).push(option);
  }
  return [...starts, ...rest];
}

/** The only option whose match text equals the typed text (any case), or undefined. */
export function exactUnique<O extends ComboboxOption>(options: readonly O[], query: string) {
  const typed = fold(query);
  if (!typed) return undefined;
  const named = options.filter((o) => !o.disabled && fold(o.match ?? o.label) === typed);
  return named.length === 1 ? named[0] : undefined;
}

/**
 * The option a typed text settles on once the answer for exactly that text is in: the one exact
 * match. An answer for older text, or one cut short, cannot prove a name is unique.
 */
export function settleQuery<O extends ComboboxOption>(
  results: { query: string; options: readonly O[]; complete: boolean } | null,
  query: string,
): O | undefined {
  if (!results || !results.complete || fold(results.query) !== fold(query)) return undefined;
  return exactUnique(results.options, query);
}

/**
 * What leaving the search (Tab, or a click elsewhere) with typed text and no choice picks: the one
 * exact match, or the "new" row when nothing at all has that name. Namesakes pick nothing, so the
 * person must choose which one.
 */
export function pickOnLeave<O extends ComboboxOption>(
  results: { query: string; options: readonly O[]; complete: boolean } | null,
  query: string,
  create?: O | null,
): O | undefined {
  const settled = settleQuery(results, query);
  if (settled) return settled;
  if (!create || !results || !results.complete || fold(results.query) !== fold(query))
    return undefined;
  const typed = fold(query);
  const namesakes = results.options.filter((o) => fold(o.match ?? o.label) === typed);
  return namesakes.length ? undefined : create;
}

/** The row under the arrow keys when the shown rows change: the exact match, else the first. */
export function initialActive(options: readonly ComboboxOption[], query: string) {
  const exact = exactUnique(options, query);
  if (exact) return options.indexOf(exact);
  return options.findIndex((o) => !o.disabled);
}

/**
 * What a key press in the open list's search field does. Arrows, Home, End, Enter, Escape and Tab
 * act on the list as in the Dropdown; letters and Space type into the search.
 */
export function searchKey(
  key: string,
  state: Omit<ListboxState, 'open'>,
  options: readonly ComboboxOption[],
  modifiers: { alt?: boolean; ctrl?: boolean; meta?: boolean; shift?: boolean } = {},
): ListboxResult {
  const none: ListboxResult = { action: { type: 'none' }, preventDefault: false };
  if (key === ' ' || key.length === 1) return none;
  // Shift+Home and Shift+End select text in the search, as in any field.
  if ((key === 'Home' || key === 'End') && modifiers.shift) return none;
  return listboxKey(key, { ...state, open: true }, options, modifiers);
}
