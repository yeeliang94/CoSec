/**
 * Pure rules for director resolutions, kept free of React so they can be tested on their own:
 * telling apart people with the same name, spotting a date before the chosen director's
 * appointment, and reading the register change a completed resolution records.
 */
import type { AnswerValue, PersonSnapshot, ResolutionCase } from '@/domain/resolution/model';
import type { FormField, FormModel } from '@/domain/resolution/form';

/** What the People records add when a snapshot carries no identity or email particulars. */
export type PersonRecordFacts = { email?: string | null; added?: string };

/**
 * A short muted detail that tells one person from another: the end of their ID, else an email,
 * else when the record was added (`added` already formatted for reading).
 */
export function personDetail(person: PersonSnapshot, record?: PersonRecordFacts): string {
  const id = person.particulars?.identityNumber?.trim();
  if (id) {
    // A masked number (for staff without identity access) is shown as it is, never guessed at.
    if (id.includes('*')) return `ID ${id}`;
    const tail = id.replace(/[^A-Za-z0-9]/g, '').slice(-4);
    if (tail) return `ID ending ${tail}`;
  }
  const email = person.particulars?.serviceEmail?.trim() || record?.email?.trim();
  if (email) return email;
  return record?.added ? `Added ${record.added}` : '';
}

/**
 * The detail to show beside each person whose name appears more than once in a list. People with
 * a unique name get none, so a short list stays plain.
 */
export function duplicateNameDetails(
  pool: PersonSnapshot[],
  records?: Map<string, PersonRecordFacts>,
): Map<string, string> {
  const counts = new Map<string, number>();
  for (const person of pool) {
    const key = person.name.trim().toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const details = new Map<string, string>();
  for (const person of pool)
    if ((counts.get(person.name.trim().toLowerCase()) ?? 0) > 1) {
      const detail = personDetail(person, records?.get(person.id));
      if (detail) details.set(person.id, detail);
    }
  return details;
}

/** True when two people in the list share a name. */
export function hasDuplicateNames(pool: PersonSnapshot[]) {
  const names = pool.map((person) => person.name.trim().toLowerCase());
  return new Set(names).size < names.length;
}

/** A date answer in a group that falls before the appointment of the director chosen there. */
export type DateBeforeAppointment = {
  fieldId: string;
  label: string;
  date: string;
  appointedOn: string;
  personName: string;
};

const isDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value);

/**
 * Within one group of questions (the whole resolution, or one wording), every date answer that is
 * earlier than the appointment date of a person chosen in the same group. A director cannot
 * resign, or be removed, before they were appointed; nor can anything else in that group happen
 * to them as a director before then.
 */
export function datesBeforeAppointment(
  fields: FormField[],
  valueOf: (field: FormField) => AnswerValue | unknown,
): DateBeforeAppointment[] {
  const chosen = fields
    .filter((field) => field.valueType === 'recordReference' && field.active !== false)
    .map((field) => {
      const id = valueOf(field);
      return typeof id === 'string' ? field.choices?.find((person) => person.id === id) : undefined;
    })
    .filter((person): person is PersonSnapshot => Boolean(person?.appointedOn));
  if (!chosen.length) return [];
  const found: DateBeforeAppointment[] = [];
  for (const field of fields) {
    if (field.valueType !== 'date' || field.active === false || field.repeatScope) continue;
    const value = valueOf(field);
    if (!isDate(value)) continue;
    const date = value.slice(0, 10);
    for (const person of chosen)
      if (date < person.appointedOn!) {
        found.push({
          fieldId: field.id,
          label: field.label,
          date,
          appointedOn: person.appointedOn!,
          personName: person.name,
        });
        break;
      }
  }
  return found;
}

/** "Resignation effective date" reads as "Resignation" in a one-line warning. */
export function shortDateLabel(label: string) {
  const short = label.replace(/\s+(effective\s+)?date$/i, '').trim();
  return short || label;
}

/** Every warning of a saved form, with the group each sits in ('@shared' or a wording key). */
export function formDateWarnings(form: Pick<FormModel, 'shared' | 'clauses'>) {
  const saved = (field: FormField) => field.value;
  return [
    ...datesBeforeAppointment(form.shared, saved).map((w) => ({ ...w, unit: '@shared' })),
    ...form.clauses.flatMap((clause) =>
      datesBeforeAppointment(clause.fields, saved).map((w) => ({ ...w, unit: clause.key })),
    ),
  ];
}

/** The change to the director list that a director resolution records. */
export type DirectorChange = {
  kind: 'appointment' | 'resignation';
  personId: string;
  personName: string;
  /** The appointment or resignation date, or null when none was answered. */
  date: string | null;
  /** The people the resolution chose from, for the person list in the update drawer. */
  choices: PersonSnapshot[];
};

/**
 * Reads the person and date from a director appointment or resignation's saved answers: the
 * person chosen from the proposed people (appointment) or current directors (resignation), and the
 * first date answered beside them. Board resolutions and other kinds record no single change.
 */
export function directorChangeOf(
  kind: ResolutionCase['kind'],
  form: Pick<FormModel, 'shared' | 'clauses'> | null | undefined,
  fallbackDate: string | null = null,
): DirectorChange | null {
  if (!form) return null;
  const change =
    kind === 'director_appointment'
      ? 'appointment'
      : kind === 'director_resignation'
        ? 'resignation'
        : null;
  if (!change) return null;
  const context = change === 'appointment' ? 'proposedPerson' : 'currentDirectors';
  const groups = [form.shared, ...form.clauses.map((clause) => clause.fields)];
  for (const fields of groups) {
    const pick = fields.find(
      (field) =>
        field.valueType === 'recordReference' &&
        field.record?.context === context &&
        typeof field.value === 'string' &&
        field.value,
    );
    if (!pick) continue;
    const personId = pick.value as string;
    const person = pick.choices?.find((p) => p.id === personId);
    const dated = fields.find(
      (field) => field.valueType === 'date' && !field.repeatScope && isDate(field.value),
    );
    const date = dated
      ? (dated.value as string).slice(0, 10)
      : // A date shared by the whole resolution (or the case's own date) is the next best source.
        (form.shared
          .find((field) => field.valueType === 'date' && isDate(field.value))
          ?.value?.toString()
          .slice(0, 10) ?? fallbackDate);
    return {
      kind: change,
      personId,
      personName: person?.name ?? '',
      date,
      choices: pick.choices ?? [],
    };
  }
  return null;
}

/** The register rows the check needs (the company relationships list). */
export type RegisterRow = {
  id: string;
  personId: string;
  role: string;
  startDate: string | null;
  endDate: string | null;
};

/** The person's director rows still in force on the date (or with no end at all). */
export function directorRowsInForce<R extends RegisterRow>(
  rows: R[],
  personId: string,
  date: string | null,
): R[] {
  return rows.filter(
    (row) =>
      row.personId === personId &&
      row.role === 'director' &&
      (!row.endDate || (date !== null && row.endDate > date)),
  );
}

/**
 * True when the company's director list already shows the change: an appointed person is a
 * director, and a resigning director's appointment has ended on or before the resignation date.
 */
export function registerMatches(change: DirectorChange, rows: RegisterRow[]) {
  const inForce = directorRowsInForce(rows, change.personId, change.date).length > 0;
  return change.kind === 'appointment' ? inForce : !inForce;
}
