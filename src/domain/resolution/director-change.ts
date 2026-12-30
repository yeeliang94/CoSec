/**
 * Pure rules for director resolutions, kept free of React so they can be tested on their own:
 * telling apart people with the same name, spotting a date before the chosen director's
 * appointment, and reading the register change a completed resolution records.
 */
import type { AnswerValue, PersonSnapshot, ResolutionCase } from './model';
import type { FormField, FormModel } from './form';

/**
 * A short muted detail that tells one person from another: the end of their ID, else an email
 * (their service email, else their People record's).
 */
export function personDetail(person: PersonSnapshot): string {
  const id = person.particulars?.identityNumber?.trim();
  if (id) {
    // A masked number (for staff without identity access) is shown as it is, never guessed at.
    if (id.includes('*')) return `ID ${id}`;
    const tail = id.replace(/[^A-Za-z0-9]/g, '').slice(-4);
    if (tail) return `ID ending ${tail}`;
  }
  return person.particulars?.serviceEmail?.trim() || person.email?.trim() || '';
}

/**
 * The detail to show beside each person whose name appears more than once in a list. People with
 * a unique name get none, so a short list stays plain.
 */
export function duplicateNameDetails(pool: PersonSnapshot[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const person of pool) {
    const key = person.name.trim().toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const details = new Map<string, string>();
  for (const person of pool)
    if ((counts.get(person.name.trim().toLowerCase()) ?? 0) > 1) {
      const detail = personDetail(person);
      if (detail) details.set(person.id, detail);
    }
  return details;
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

export type DateWarning = DateBeforeAppointment & { unit: string };
/** Every warning of a form, with the group each sits in ('@shared' or a wording key). */
export function formDateWarnings(form: Pick<FormModel, 'shared' | 'clauses'>): DateWarning[] {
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
  /** The recognised appointment or resignation date, or null when it needs confirmation. */
  date: string | null;
  /** The people the resolution chose from, for the person list in the update drawer. */
  choices: PersonSnapshot[];
};

/**
 * Reads the person and date from a director appointment or resignation's saved answers: the
 * person chosen from the proposed people (appointment) or current directors (resignation), and the
 * explicitly named appointment or resignation date. Unrecognised dates need confirmation in the
 * update drawer; field order never decides a register date. Board resolutions record no single change.
 */
export function directorChangeOf(
  kind: ResolutionCase['kind'],
  form: Pick<FormModel, 'shared' | 'clauses'> | null | undefined,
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
        field.active &&
        field.valueType === 'recordReference' &&
        field.record?.context === context &&
        typeof field.value === 'string' &&
        field.value,
    );
    if (!pick) continue;
    const personId = pick.value as string;
    const person = pick.choices?.find((p) => p.id === personId);
    const dates = [fields, ...groups.filter((group) => group !== fields)]
      .flat()
      .filter((field) => field.active && field.valueType === 'date' && !field.repeatScope);
    const dated =
      dates.find((field) => field.id === `${change}_date`) ??
      dates.find((field) => {
        const label = field.label.trim().toLowerCase().replace(/\s+/g, ' ');
        return (
          label === `${change} date` ||
          label === `${change} effective date` ||
          label === (change === 'appointment' ? 'appointed on' : 'resigned on')
        );
      });
    const date = dated && isDate(dated.value) ? dated.value.slice(0, 10) : null;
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

/** What a completed director resolution changed, and whether the company's register shows it. */
export type RegisterStatus = {
  change: Omit<DirectorChange, 'choices'> | null;
  matches: boolean;
};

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
      (date === null || row.startDate === null || row.startDate <= date) &&
      (!row.endDate || (date !== null && row.endDate > date)),
  );
}

/**
 * True when the company's director list already shows the change: an appointed person is a
 * director on the date, and a resigning director has no open-ended term that began by then. A
 * resignation the register records on another date (a corrected date, or one already entered)
 * still counts, so the change is never recorded twice.
 */
export function registerMatches(change: DirectorChange, rows: RegisterRow[]) {
  if (change.kind === 'appointment')
    return directorRowsInForce(rows, change.personId, change.date).length > 0;
  return !rows.some(
    (row) =>
      row.personId === change.personId &&
      row.role === 'director' &&
      !row.endDate &&
      !(change.date !== null && row.startDate !== null && row.startDate > change.date),
  );
}
