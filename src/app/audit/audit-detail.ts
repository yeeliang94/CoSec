// Turns a stored audit entry into what a reader needs (finding 12): changed business values as
// labelled words, and every record ID and system detail set apart as technical details. Pure, so
// it can be tested without a browser.
import { PARTICULAR_KEYS, type ParticularKey } from '@/domain/resolution/model';
import { particularLabel } from '@/domain/resolution/particulars';
import { formatDate, sentenceCase } from '@/components/workspace';

export type ChangeRow = { field: string; before: string; after: string };
export type TechnicalRow = { label: string; value: string };

type Change = { path: string; before: unknown; after: unknown };

const REDACTED = '[redacted]';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
/** Keys that hold record IDs, revisions, hashes and bookkeeping rather than business values. */
const TECHNICAL_KEY =
  /^(id|ids|revision|expectedRevision|createdAt|updatedAt|recordedAt|createdBy|updatedBy|actorId|requestId|storageKey|sha256|hash|mimeType|selectionRevision|layoutVersionId|clauseVersionId)$|(Id|Ids)$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A dated particular is stored as a list of { value, effectiveDate }; the last one is current. */
function isDatedList(value: unknown): value is { value: unknown }[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => isPlainObject(item) && 'value' in item)
  );
}

/** One value in words: dates as "5 Nov 2026", yes or no, numbers with separators. */
export function valueText(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  if (value === REDACTED) return 'Hidden';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return value.toLocaleString('en-MY');
  if (typeof value === 'string') {
    if (ISO_DATE.test(value) || ISO_TIME.test(value)) return formatDate(value);
    // A stored amount ("1000.50") reads with separators; whole digit strings (registration and
    // ID numbers) are left as they are.
    if (/^-?\d+\.\d{2}$/.test(value))
      return Number(value).toLocaleString('en-MY', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    // A stored code word ("allotment", "in_review") reads in sentence case.
    if (/^[a-z]+(_[a-z]+)*$/.test(value)) return sentenceCase(value);
    return value;
  }
  if (isDatedList(value)) return valueText(value[value.length - 1].value);
  if (Array.isArray(value)) {
    if (value.every((item) => item === null || typeof item !== 'object'))
      return value.map(valueText).filter(Boolean).join(', ');
    return value.length === 1 ? '1 entry' : `${value.length} entries`;
  }
  if (isPlainObject(value)) {
    const count = Object.keys(value).length;
    return count === 1 ? '1 entry' : `${count} entries`;
  }
  return String(value);
}

/** A field label from a stored path: "particulars.identityType" → "ID type". */
export function fieldName(path: string): string {
  const parts = path.split('.').filter((part) => part && !/^\d+$/.test(part));
  const last = parts[parts.length - 1] ?? path;
  if ((PARTICULAR_KEYS as readonly string[]).includes(last))
    return particularLabel(last as ParticularKey);
  return sentenceCase(last).replace(/\bid(s?)\b/gi, 'ID$1');
}

function technicalKey(path: string) {
  const parts = path.split('.').filter((part) => part && !/^\d+$/.test(part));
  return parts.some((part) => TECHNICAL_KEY.test(part));
}

function technicalValue(value: unknown) {
  return typeof value === 'string' && UUID.test(value);
}

/** Splits nested record values into one change per leaf, so each reads as one field. */
function leaves(change: Change, out: Change[]) {
  const { path, before, after } = change;
  const objectBefore = isPlainObject(before) || before === null || before === undefined;
  const objectAfter = isPlainObject(after) || after === null || after === undefined;
  if (
    objectBefore &&
    objectAfter &&
    (isPlainObject(before) || isPlainObject(after)) &&
    !isDatedList(before) &&
    !isDatedList(after)
  ) {
    const b = isPlainObject(before) ? before : {};
    const a = isPlainObject(after) ? after : {};
    for (const key of new Set([...Object.keys(b), ...Object.keys(a)]))
      leaves({ path: path ? `${path}.${key}` : key, before: b[key], after: a[key] }, out);
    return;
  }
  out.push(change);
}

function empty(value: unknown) {
  return (
    value === undefined ||
    value === null ||
    value === '' ||
    (Array.isArray(value) && value.length === 0) ||
    (isPlainObject(value) && Object.keys(value).length === 0)
  );
}

/**
 * The changes of an entry as business rows (Field, Before, After in words) and the technical rows
 * (IDs, revisions, hashes) that go behind "Technical details". Unchanged and empty leaves are left
 * out. When two rows would share a label, the parent's name is added: "Service address, town".
 */
export function describeChanges(changes: readonly Change[]): {
  rows: ChangeRow[];
  technical: TechnicalRow[];
} {
  const flat: Change[] = [];
  for (const change of changes) leaves(change, flat);
  const rows: (ChangeRow & { path: string })[] = [];
  const technical: TechnicalRow[] = [];
  for (const change of flat) {
    if (empty(change.before) && empty(change.after)) continue;
    if (JSON.stringify(change.before) === JSON.stringify(change.after)) continue;
    if (
      technicalKey(change.path) ||
      technicalValue(change.after) ||
      technicalValue(change.before)
    ) {
      const value = valueText(change.after) || valueText(change.before);
      if (value) technical.push({ label: fieldName(change.path), value });
      continue;
    }
    rows.push({
      path: change.path,
      field: fieldName(change.path),
      before: valueText(change.before),
      after: valueText(change.after),
    });
  }
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.field, (counts.get(row.field) ?? 0) + 1);
  return {
    rows: rows.map(({ path, ...row }) => {
      if ((counts.get(row.field) ?? 0) < 2) return row;
      const parts = path.split('.').filter((part) => part && !/^\d+$/.test(part));
      const parent = parts.length > 1 ? fieldName(parts.slice(0, -1).join('.')) : '';
      return parent ? { ...row, field: `${parent}, ${row.field.toLowerCase()}` } : row;
    }),
    technical,
  };
}

/**
 * The short stored summary of an older entry (JSON written before before-and-after auditing) as
 * technical rows. Unreadable text is kept whole under "Detail".
 */
export function summaryRows(summary: string | null): TechnicalRow[] {
  if (!summary) return [];
  try {
    const value = JSON.parse(summary) as unknown;
    if (!isPlainObject(value)) return [{ label: 'Detail', value: summary }];
    return Object.entries(value)
      .filter(([, v]) => !empty(v))
      .map(([key, v]) => ({
        label: fieldName(key),
        value:
          isPlainObject(v) || (Array.isArray(v) && v.some((x) => typeof x === 'object'))
            ? JSON.stringify(v)
            : valueText(v),
      }));
  } catch {
    return [{ label: 'Detail', value: summary }];
  }
}
