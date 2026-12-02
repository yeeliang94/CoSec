import { describe, expect, it } from 'vitest';
import {
  datesBeforeAppointment,
  directorChangeOf,
  duplicateNameDetails,
  formDateWarnings,
  personDetail,
  registerMatches,
  shortDateLabel,
} from '../src/components/resolution/director-change';
import type { FormField, FormModel } from '../src/domain/resolution/form';
import type { PersonSnapshot } from '../src/domain/resolution/model';

const person = (id: string, name: string, extra: Partial<PersonSnapshot> = {}): PersonSnapshot => ({
  id,
  name,
  capacity: '',
  appointedOn: null,
  ceasedOn: null,
  ...extra,
});

const field = (f: Partial<FormField> & { id: string; valueType: string }): FormField =>
  ({ label: f.id, readOnly: false, active: true, value: null, ...f }) as FormField;

describe('telling apart people with the same name', () => {
  it('shows the end of an ID, a masked ID as it is, or an email', () => {
    expect(
      personDetail(person('a', 'Lim', { particulars: { identityNumber: '900101-14-4521' } })),
    ).toBe('ID ending 4521');
    expect(
      personDetail(person('a', 'Lim', { particulars: { identityNumber: '900101-**-****' } })),
    ).toBe('ID 900101-**-****');
    expect(personDetail(person('a', 'Lim', { particulars: { serviceEmail: 'l@x.com' } }))).toBe(
      'l@x.com',
    );
    expect(personDetail(person('a', 'Lim'))).toBe('');
    expect(personDetail(person('a', 'Lim'), { email: 'lim@x.com', added: '2 Dec 2026' })).toBe(
      'lim@x.com',
    );
    expect(personDetail(person('a', 'Lim'), { email: null, added: '2 Dec 2026' })).toBe(
      'Added 2 Dec 2026',
    );
  });
  it('adds a detail only to names that repeat', () => {
    const details = duplicateNameDetails([
      person('a', 'Lim Wei Jie', { particulars: { identityNumber: '900101144521' } }),
      person('b', 'lim wei jie ', { particulars: { identityNumber: '880202107730' } }),
      person('c', 'Ravi Kumar', { particulars: { identityNumber: '770303101111' } }),
    ]);
    expect(Object.fromEntries(details)).toEqual({ a: 'ID ending 4521', b: 'ID ending 7730' });
  });
});

describe('a date before the chosen director was appointed', () => {
  const nadia = person('n', 'Nadia Aziz', { appointedOn: '2020-09-15' });
  const fields = [
    field({
      id: 'resigning_director',
      valueType: 'recordReference',
      choices: [nadia],
      record: { context: 'currentDirectors' },
    }),
    field({ id: 'resignation_date', label: 'Resignation effective date', valueType: 'date' }),
  ];
  it('warns when the date is earlier than the appointment', () => {
    const values: Record<string, string> = {
      resigning_director: 'n',
      resignation_date: '2020-09-14',
    };
    expect(datesBeforeAppointment(fields, (f) => values[f.id])).toEqual([
      {
        fieldId: 'resignation_date',
        label: 'Resignation effective date',
        date: '2020-09-14',
        appointedOn: '2020-09-15',
        personName: 'Nadia Aziz',
      },
    ]);
  });
  it('says nothing on or after the appointment, or with nobody chosen', () => {
    expect(
      datesBeforeAppointment(fields, (f) => (f.id === 'resignation_date' ? '2020-09-15' : 'n')),
    ).toEqual([]);
    expect(
      datesBeforeAppointment(fields, (f) => (f.id === 'resignation_date' ? '2020-01-01' : null)),
    ).toEqual([]);
  });
  it('reads the saved form by group', () => {
    const form = {
      shared: [],
      clauses: [
        {
          key: 'resignation',
          clauseName: 'Resignation of director',
          fields: [
            { ...fields[0], value: 'n' },
            { ...fields[1], value: '2020-09-14' },
          ],
        },
      ],
    } as unknown as FormModel;
    expect(formDateWarnings(form).map((w) => w.unit)).toEqual(['resignation']);
  });
  it('shortens the label for a one-line warning', () => {
    expect(shortDateLabel('Resignation effective date')).toBe('Resignation');
    expect(shortDateLabel('Date')).toBe('Date');
  });
});

describe('the director list change a resolution records', () => {
  const lim = person('l', 'Lim Wei Jie');
  const appointment = {
    shared: [
      field({
        id: 'appointee',
        valueType: 'recordReference',
        value: 'l',
        choices: [lim],
        record: { context: 'proposedPerson' },
      }),
      field({ id: 'appointment_date', valueType: 'date', value: '2026-12-01' }),
    ],
    clauses: [],
  } as unknown as FormModel;
  it('reads the person and date of an appointment', () => {
    expect(directorChangeOf('director_appointment', appointment)).toMatchObject({
      kind: 'appointment',
      personId: 'l',
      personName: 'Lim Wei Jie',
      date: '2026-12-01',
    });
    expect(directorChangeOf('board', appointment)).toBeNull();
  });
  it('matches the register once the person is a director, or has ceased', () => {
    const change = directorChangeOf('director_appointment', appointment)!;
    expect(registerMatches(change, [])).toBe(false);
    const row = {
      id: 'r',
      personId: 'l',
      role: 'director',
      startDate: '2026-12-01',
      endDate: null,
    };
    expect(registerMatches(change, [row])).toBe(true);
    const resignation = { ...change, kind: 'resignation' as const };
    expect(registerMatches(resignation, [row])).toBe(false);
    expect(registerMatches(resignation, [{ ...row, endDate: '2026-12-01' }])).toBe(true);
  });
});
