/** Where an owner or admin sets bulk import up. */
export const IMPORT_SETTINGS_HREF = '/settings?tab=bulk-import';

/**
 * The one line Imports shows while bulk import is not set up. Someone who can change Settings
 * reads every missing item and gets the link to Settings; anyone else is told to ask an
 * administrator, with no settings instructions they cannot follow.
 */
export function setupMessage(
  problem: string | null | undefined,
  canConfigure: boolean,
): { text: string; settingsLink: boolean } | null {
  if (!problem) return null;
  return canConfigure
    ? { text: problem, settingsLink: true }
    : { text: 'Ask an administrator to set up bulk import', settingsLink: false };
}

/** "3,000,000": a whole number with thousands separators, for a limit typed into a field. */
export function groupDigits(value: number): string {
  return Number.isFinite(value) ? Math.trunc(value).toLocaleString('en-US') : '';
}

/** The number in "3,000,000" (spaces and commas ignored), or NaN when it is not a whole number. */
export function readWholeNumber(text: string): number {
  const plain = text.replace(/[\s,]/g, '');
  return /^\d+$/.test(plain) ? Number(plain) : Number.NaN;
}
