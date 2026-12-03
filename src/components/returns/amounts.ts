import { formatMyr, normaliseAmount } from '@/domain/ar1/money';
import { isMoney, ringgit, sen } from '@/domain/ar1/shares';

/**
 * How B Share capital reads and checks the amounts typed into its boxes. Pure, so tests can pin
 * the wording and the screen and the server agree on what is accepted.
 */

/** An amount the server accepts once grouping commas and spaces are dropped. */
const AMOUNT = /^\d{1,15}(\.\d{1,4})?$/;
/** A count of shares: whole numbers only. */
const COUNT = /^\d{1,15}$/;

export type BoxKind = 'amount' | 'count';

/** True when the box can be saved as typed (empty is fine: nothing to record). */
export function boxValid(value: string | undefined, kind: BoxKind) {
  const v = normaliseAmount(value ?? '');
  return v === '' || (kind === 'amount' ? AMOUNT : COUNT).test(v);
}

/** What to do about a box that cannot be saved, in the app's words. */
export function boxProblem(kind: BoxKind) {
  return kind === 'amount' ? 'enter an amount such as 1,000.00' : 'enter a whole number';
}

/**
 * An amount as the box shows it: thousands separators and two decimals ("2,500.00"). Anything the
 * box cannot read cleanly (a typing mistake, more than two decimals) is left as typed.
 */
export function showAmount(value: string | undefined) {
  const v = normaliseAmount(value ?? '');
  return v && isMoney(v) ? formatMyr(v) : (value ?? '');
}

/** A count as the box shows it: thousands separators ("12,000"); a mistake is left as typed. */
export function showCount(value: string | undefined) {
  const v = normaliseAmount(value ?? '');
  return v && COUNT.test(v) ? BigInt(v).toLocaleString('en') : (value ?? '');
}

/**
 * The value an amount stands for, so "2,500.00" typed over a saved "2500" is not a change.
 * Counts and anything unreadable compare as typed, without separators.
 */
export function sameValue(value: string | undefined, kind: BoxKind) {
  const v = normaliseAmount(value ?? '');
  return kind === 'amount' && v && isMoney(v) ? ringgit(sen(v)) : v;
}
