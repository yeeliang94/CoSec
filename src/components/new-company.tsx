'use client';
import { canLeaveEditing } from '@/components/edit-guard';
import { useEffect, useRef, useState } from 'react';
import { Drawer, Dropdown, Field, Message, Pair } from '@/components/ui';
import { GuidedForm } from './guided-form';
import type { Person, RelationshipRole } from '@/domain/resolution/model';
import { INDUSTRIES, MONTHS } from '@/domain/company';
import { getJson } from '@/components/resolution/api';
import { useLoad } from '@/components/resolution/use-load';
import { request } from './workspace';
import { emptyPick, PersonField, resolvePick, type PersonPick } from './person-field';

type Row = { key: string; pick: PersonPick; role: RelationshipRole; startDate: string };
const ROLES: { value: RelationshipRole; label: string }[] = [
  { value: 'director', label: 'Director' },
  { value: 'member', label: 'Member (shareholder)' },
  { value: 'secretary', label: 'Secretary' },
  { value: 'manager', label: 'Manager' },
  { value: 'auditor', label: 'Auditor' },
  { value: 'other', label: 'Other' },
];
const newRow = (role: RelationshipRole = 'director'): Row => ({
  key: crypto.randomUUID(),
  pick: emptyPick(),
  role,
  startDate: '',
});

/** Opening company record with its people, saved together. */
export function NewCompany({
  onSaved,
  onClose,
}: {
  /** Called with the new company's id once it is created. */
  onSaved: (id: string) => Promise<void>;
  onClose: () => void;
}) {
  const existing = useLoad(() => getJson<{ people: Person[] }>('/api/people'), []);
  const [rows, setRows] = useState<Row[]>([newRow()]);
  const [month, setMonth] = useState('12');
  const [day, setDay] = useState('31');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const legalName = useRef<HTMLInputElement>(null);
  // The drawer's action bar, where the form puts Cancel, Back and its primary.
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  // The drawer opens on its first business field, not on Close. This runs after the drawer's own
  // effect has opened the dialog (a parent's effects run after its children's).
  useEffect(() => {
    legalName.current?.focus();
  }, []);
  const days = new Date(2024, Number(month), 0).getDate();
  // A day past the month's end (31 after choosing February) falls back to the month's last day.
  const dayValue = String(Math.min(Number(day), days)).padStart(2, '0');
  const update = (key: string, patch: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  return (
    <Drawer
      title="New company"
      onClose={onClose}
      footer={<div className="guided-foot" ref={setFooter} />}
    >
      <GuidedForm
        footer={footer}
        submitLabel="Create company"
        pending={pending}
        secondaryAction={
          <button
            type="button"
            onClick={async () => {
              if (await canLeaveEditing()) onClose();
            }}
          >
            Cancel
          </button>
        }
        onChange={(event) => {
          event.currentTarget.dataset.dirty = 'true';
        }}
        onSubmit={async (event) => {
          event.preventDefault();
          setError('');
          setPending(true);
          const form = event.currentTarget;
          const values = Object.fromEntries(new FormData(form)) as Record<string, string>;
          try {
            if (rows.some((row) => row.pick.name.trim()) && !existing.data)
              throw new Error('Wait for the people list to load, then try again.');
            const created = await request<{ id: string }>('/api/companies', {
              name: values.name,
              registrationNumber: values.registrationNumber,
              incorporationDate: values.incorporationDate,
              financialYearEnd: `${values.yearEndMonth}-${values.yearEndDay}`,
              address: values.address,
              industry: values.industry,
              activity: values.activity,
              people: rows
                .filter((row) => row.pick.name.trim())
                .map((row) => ({
                  ...resolvePick(existing.data?.people ?? [], row.pick),
                  role: row.role,
                  startDate: row.startDate || values.incorporationDate,
                })),
              requestId: crypto.randomUUID(),
            });
            form.dataset.dirty = 'false';
            await onSaved(created.id);
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Company could not be created');
          } finally {
            setPending(false);
          }
        }}
        steps={[
          {
            title: 'Company details',
            content: (
              <>
                <Field label="Legal name">
                  <input ref={legalName} name="name" required />
                </Field>
                <Field label="Registration number">
                  <input name="registrationNumber" required />
                </Field>
                <Field label="Incorporation date">
                  <input name="incorporationDate" type="date" required />
                </Field>
                <Pair>
                  <Field label="Year end day">
                    <Dropdown
                      name="yearEndDay"
                      value={dayValue}
                      onChange={setDay}
                      required
                      options={Array.from({ length: days }, (_, i) => ({
                        value: String(i + 1).padStart(2, '0'),
                        label: String(i + 1),
                      }))}
                    />
                  </Field>
                  <Field label="Year end month">
                    <Dropdown
                      name="yearEndMonth"
                      value={month}
                      onChange={setMonth}
                      required
                      options={MONTHS.map((name, i) => ({
                        value: String(i + 1).padStart(2, '0'),
                        label: name,
                      }))}
                    />
                  </Field>
                </Pair>
                <Field label="Registered address">
                  <textarea name="address" required />
                </Field>
              </>
            ),
          },
          {
            title: 'Business details',
            content: (
              <>
                <Field label="Industry">
                  <Dropdown
                    name="industry"
                    required
                    placeholder="Choose an industry"
                    options={INDUSTRIES.map(([code, label]) => ({ value: code, label }))}
                  />
                </Field>
                <Field label="Business activity (optional)">
                  <input name="activity" placeholder="e.g. Software consultancy" />
                </Field>
              </>
            ),
          },
          {
            title: 'People',
            content: (
              <div className="opening-people form-group">
                {existing.error ? <p role="alert">{existing.error}</p> : null}
                {rows.map((row) => (
                  <div className="opening-person" key={row.key}>
                    <PersonField
                      people={existing.data?.people ?? []}
                      pick={row.pick}
                      onChange={(pick) => update(row.key, { pick })}
                      listId={`existing-people-${row.key}`}
                    />
                    <Pair>
                      <Field label="Role">
                        <Dropdown
                          value={row.role}
                          onChange={(role) => update(row.key, { role: role as RelationshipRole })}
                          options={ROLES}
                        />
                      </Field>
                      <Field label="From">
                        <input
                          type="date"
                          value={row.startDate}
                          data-review-empty="Incorporation date"
                          title="Leave blank to use the incorporation date"
                          onChange={(event) => update(row.key, { startDate: event.target.value })}
                        />
                      </Field>
                    </Pair>
                    <button
                      type="button"
                      className="link"
                      aria-label={`Remove ${row.pick.name || 'this person'}`}
                      onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <button type="button" onClick={() => setRows((current) => [...current, newRow()])}>
                  Add person
                </button>
              </div>
            ),
          },
        ]}
      >
        {error ? <Message kind="failure">{error}</Message> : null}
      </GuidedForm>
    </Drawer>
  );
}
