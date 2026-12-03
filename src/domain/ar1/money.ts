import { ringgit, sen } from './shares';

/**
 * MYR for reading, with thousands separators and two decimals: "1,234,567.50". Takes an amount as
 * stored ("1234567.5") or as integer sen. Exact for any size, unlike formatting a JavaScript number.
 */
export function formatMyr(value: string | bigint): string {
  const text = ringgit(typeof value === 'bigint' ? value : sen(value));
  const [whole, fraction] = text.split('.');
  const sign = whole.startsWith('-') ? '-' : '';
  const digits = sign ? whole.slice(1) : whole;
  return `${sign}${digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`;
}

/**
 * An amount as typed ("1,000.50", " 1 000.50 ") made ready to check and store ("1000.50"): drops
 * grouping commas and spaces, the same way the share allotment form does. It does not validate.
 */
export function normaliseAmount(value: string): string {
  return value.replace(/[,\s]/g, '');
}
