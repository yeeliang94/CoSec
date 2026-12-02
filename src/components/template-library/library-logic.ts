/** Pure rules for the Templates lists and their New drawers (DESIGN.md Grouping 4, Behaviour). */

/** Search and a filter appear only on lists longer than this many rows. */
export const FILTER_MIN_ROWS = 10;

export function needsFilter(rowCount: number) {
  return rowCount > FILTER_MIN_ROWS;
}

/** True when `term` (already trimmed and lower case) is empty or found in any of the words. */
export function matchesSearch(term: string, ...words: (string | undefined | null)[]) {
  return !term || words.some((word) => (word ?? '').toLowerCase().includes(term));
}

/** One error sentence per field, keyed by the field's name. Empty when the form can be sent. */
export type FormErrors = Record<string, string>;

export function validateNewWording(form: {
  name: string;
  usageContexts: readonly string[];
  displayOrder?: string;
}) {
  const errors: FormErrors = {};
  if (!form.name.trim()) errors.name = 'Enter a name for this wording.';
  const order = form.displayOrder?.trim() ?? '';
  if (order && !(Number.isInteger(Number(order)) && Number(order) >= 0))
    errors.displayOrder = 'Enter a display order of 0 or more.';
  if (!form.usageContexts.length) errors.usageContexts = 'Choose where this wording is used.';
  return errors;
}

export function validateNewLayout(form: {
  name: string;
  outputTypeId: string;
  usageContexts: readonly string[];
}) {
  const errors: FormErrors = {};
  if (!form.name.trim()) errors.name = 'Enter a name for this layout.';
  if (!form.outputTypeId) errors.outputTypeId = 'Choose a document type.';
  if (!form.usageContexts.length) errors.usageContexts = 'Choose where this layout is used.';
  return errors;
}

export function validateNewDocumentType(form: { name: string }) {
  const errors: FormErrors = {};
  if (!form.name.trim()) errors.name = 'Enter a name for this document type.';
  return errors;
}
