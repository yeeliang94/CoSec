/**
 * How the annual return screens show dates and counts (DESIGN.md "Dates and figures"). Pure, so the
 * list and the steps read the same and tests can pin the wording.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dayMonthYear(day: number, month: number, year: number) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/**
 * A calendar date read from a record or a workbook as the screens show it, "15 Jan 2027". Takes
 * an ISO date (2027-01-15) or mTool's dd/mm/yyyy. Anything else, such as a name, a number or a
 * timestamp (use formatDay, which reads it in Kuala Lumpur time), comes back unchanged; an empty
 * value stays empty.
 */
export function readableDate(value: string | null | undefined): string {
  if (!value) return '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (iso) return dayMonthYear(Number(iso[3]), Number(iso[2]), Number(iso[1])) ?? value;
  const mtool = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (mtool) return dayMonthYear(Number(mtool[1]), Number(mtool[2]), Number(mtool[3])) ?? value;
  return value;
}

const dayCount = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** How long a return is overdue on `today` ("1 day", "273 days"), or empty when it is not. */
export function overdueText(dueDate: string, today: string): string {
  const days = dayCount(dueDate, today);
  if (days <= 0) return '';
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

/** A list of problems starts as a count (DESIGN.md "Wording"): "1 to fix", "7 to fix". */
export const toFixText = (count: number) => `${count} to fix`;

/**
 * Why Download Excel is off, for the hint on the disabled button, or null when it can be used:
 * no blank yet, a blank that does not match the return, or problems that stop the workbook.
 */
export function downloadBlockedReason(input: {
  hasBlank: boolean;
  differences: number;
  blockers: number;
}): string | null {
  if (!input.hasBlank) return 'Upload the blank workbook from mTool first';
  if (input.differences) return 'Upload a blank workbook that matches this return first';
  if (input.blockers)
    return `Fix the ${input.blockers} ${input.blockers === 1 ? 'problem' : 'problems'} above first`;
  return null;
}
