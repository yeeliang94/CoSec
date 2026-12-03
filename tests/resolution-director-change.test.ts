import { describe, expect, it } from 'vitest';
import {
  datesBeforeAppointment,
  directorChangeOf,
  duplicateNameDetails,
  formDateWarnings,
  personDetail,
  registerMatches,
  shortDateLabel,
} from '../src/domain/resolution/director-change';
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
    // The People record's email, carried on the snapshot, when no ID or service email is recorded.
    expect(personDetail(person('a', 'Lim', { email: 'lim@x.com' }))).toBe('lim@x.com');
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
  it('uses the appointment date even when the layout puts the resolution date first', () => {
    const form = {
      ...appointment,
      shared: [
        field({ id: 'resolution_date', valueType: 'date', value: '2026-11-20' }),
        ...appointment.shared,
      ],
    };
    expect(directorChangeOf('director_appointment', form)?.date).toBe('2026-12-01');
  });
  it('ignores hidden person and date answers', () => {
    const hiddenPerson = {
      ...appointment,
      shared: appointment.shared.map((f) => (f.id === 'appointee' ? { ...f, active: false } : f)),
    };
    expect(directorChangeOf('director_appointment', hiddenPerson)).toBeNull();
    const hiddenDate = {
      ...appointment,
      shared: appointment.shared.map((f) =>
        f.id === 'appointment_date' ? { ...f, active: false } : f,
      ),
    };
    expect(directorChangeOf('director_appointment', hiddenDate)?.date).toBeNull();
  });
  it('reads a named effective date in another group without guessing from unrelated dates', () => {
    const form = {
      shared: [
        appointment.shared[0],
        field({ id: 'resolution_date', valueType: 'date', value: '2026-11-20' }),
      ],
      clauses: [{ key: 'appointment', clauseName: 'Appointment', fields: [appointment.shared[1]] }],
    };
    expect(directorChangeOf('director_appointment', form)?.date).toBe('2026-12-01');
    expect(directorChangeOf('director_appointment', { ...form, clauses: [] })?.date).toBeNull();
  });
  it('recognises custom effective-date labels and the resignation date', () => {
    const custom = {
      ...appointment,
      shared: [
        appointment.shared[0],
        field({
          id: 'custom_date',
          label: 'Appointment effective date',
          valueType: 'date',
          value: '2026-12-10',
        }),
      ],
    };
    expect(directorChangeOf('director_appointment', custom)?.date).toBe('2026-12-10');
    const resignation = {
      shared: [
        field({ ...appointment.shared[0], record: { context: 'currentDirectors' } }),
        field({ id: 'resolution_date', valueType: 'date', value: '2026-11-20' }),
        field({ id: 'resignation_date', valueType: 'date', value: '2026-12-10' }),
      ],
      clauses: [],
    };
    expect(directorChangeOf('director_resignation', resignation)?.date).toBe('2026-12-10');
  });
  it('does not count a director term that starts after the appointment date', () => {
    const change = directorChangeOf('director_appointment', appointment)!;
    const row = {
      id: 'future',
      personId: 'l',
      role: 'director',
      startDate: '2026-12-10',
      endDate: null,
    };
    expect(registerMatches(change, [row])).toBe(false);
    expect(registerMatches(change, [{ ...row, startDate: '2026-12-01' }])).toBe(true);
    expect(registerMatches(change, [{ ...row, startDate: null }])).toBe(true);
    expect(
      registerMatches(change, [{ ...row, startDate: '2026-11-01', endDate: '2026-12-01' }]),
    ).toBe(false);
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
