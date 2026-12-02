'use client';
import { useId, useState } from 'react';
import type { CompanyRelationship, RelationshipRole } from '@/domain/resolution/model';
import { formatDay, useWorkspace } from '@/components/workspace';
import { Drawer, Dropdown, Facts, Field, Message, Pair, StatusLine } from '@/components/ui';
import { canLeaveEditing } from '@/components/edit-guard';
import { getJson, newRequestId, postJson } from './api';
import { useAction } from './use-action';
import { useLoad } from './use-load';
import { directorRowsInForce, registerMatches, type DirectorChange } from './director-change';
import type { CaseApi } from './case-workspace';

type RegisterView = { relationships: (CompanyRelationship & { personName: string })[] };

const ROLES: { value: RelationshipRole; label: string }[] = [
  { value: 'director', label: 'Director' },
  { value: 'secretary', label: 'Secretary' },
  { value: 'auditor', label: 'Auditor' },
  { value: 'other', label: 'Other' },
];

/**
 * After a director appointment or resignation is complete: "Director list not updated" until the
 * company's register shows the change, with a drawer that records it from the resolution's own
 * person and date (through the company's relationship records, as the People tab does).
 */
export function DirectorListUpdate({
  api,
  change,
  completedOn,
}: {
  api: CaseApi;
  change: DirectorChange;
  completedOn: string;
}) {
  const { data } = useWorkspace();
  const item = api.detail.case;
  const register = useLoad(
    () => getJson<RegisterView>(`/api/companies/${item.companyId}/relationships`),
    [item.companyId],
  );
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(0);
  if (!data || !register.data) return null;
  const rows = register.data.relationships;
  if (registerMatches(change, rows))
    return done ? <StatusLine key={done}>Director list updated</StatusLine> : null;
  const canManage = data.actor.capabilities.includes('manage_people');
  return (
    <>
      <Message
        action={
          canManage ? (
            <button type="button" className="link" onClick={() => setOpen(true)}>
              Update director list
            </button>
          ) : undefined
        }
      >
        Director list not updated
      </Message>
      {open ? (
        <UpdateDrawer
          companyId={item.companyId}
          change={change}
          rows={rows}
          source={`${item.title}, completed ${formatDay(completedOn)}`}
          onClose={() => setOpen(false)}
          onSaved={async () => {
            setOpen(false);
            await register.reload();
            setDone((n) => n + 1);
          }}
        />
      ) : null}
    </>
  );
}

function UpdateDrawer({
  companyId,
  change,
  rows,
  source,
  onClose,
  onSaved,
}: {
  companyId: string;
  change: DirectorChange;
  rows: RegisterView['relationships'];
  source: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const formId = `director-list-${useId()}`;
  const action = useAction();
  const appointment = change.kind === 'appointment';
  const initial = { personId: change.personId, role: 'director', date: change.date ?? '' };
  const [form, setForm] = useState(initial);
  // One id per attempt, so a retry after a lost reply never records the change twice.
  const [requestId] = useState(newRequestId);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  // Appointing: the people the resolution chose from. Resigning: the directors on the register.
  const people = appointment
    ? change.choices.map((p) => ({ value: p.id, label: p.name }))
    : [
        ...new Map(
          rows
            .filter((row) => row.role === 'director' && !row.endDate)
            .map((row) => [row.personId, { value: row.personId, label: row.personName }]),
        ).values(),
      ];
  if (!people.some((p) => p.value === change.personId))
    people.unshift({ value: change.personId, label: change.personName || 'Selected person' });
  const ending = directorRowsInForce(rows, form.personId, null)[0];
  return (
    <Drawer
      title="Update director list"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={async () => {
              if (await canLeaveEditing()) onClose();
            }}
          >
            Cancel
          </button>
          <button className="primary" form={formId} disabled={action.pending}>
            {action.pending ? 'Updating…' : 'Update director list'}
          </button>
        </>
      }
    >
      <form
        id={formId}
        className="form"
        data-dirty={dirty ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          if (!appointment && !ending) {
            action.setError('This person is not on the director list.');
            return;
          }
          const ok = await action.run(() =>
            appointment
              ? postJson(`/api/companies/${companyId}/relationships`, {
                  action: 'add',
                  requestId,
                  personId: form.personId,
                  role: form.role,
                  capacity: '',
                  startDate: form.date || null,
                  evidenceIds: [],
                })
              : postJson(`/api/companies/${companyId}/relationships`, {
                  action: 'end',
                  id: ending!.id,
                  expectedRevision: ending!.revision,
                  requestId,
                  endDate: form.date,
                  reason: source,
                  cessation: 'resignation',
                }),
          );
          if (ok) await onSaved();
        }}
      >
        {action.error ? <Message kind="failure">{action.error}</Message> : null}
        <Field label="Person">
          <Dropdown
            name="personId"
            required
            options={people}
            value={form.personId}
            onChange={(personId) => setForm({ ...form, personId })}
          />
        </Field>
        <Pair>
          <Field label="Role">
            <Dropdown
              name="role"
              options={appointment ? ROLES : ROLES.slice(0, 1)}
              value={form.role}
              onChange={(role) => setForm({ ...form, role })}
            />
          </Field>
          <Field label={appointment ? 'From' : 'Until'}>
            <input
              type="date"
              required={!appointment}
              value={form.date}
              onChange={(event) => setForm({ ...form, date: event.target.value })}
            />
          </Field>
        </Pair>
        <Facts columns={1} items={[{ label: 'Source', value: source, wrap: true }]} />
      </form>
    </Drawer>
  );
}
