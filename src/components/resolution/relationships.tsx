'use client';
import { canLeaveEditing } from '@/components/edit-guard';
import { useRef, useState } from 'react';
import Link from 'next/link';
import type {
  CompanyRelationship,
  Person,
  PersonSnapshot,
  RelationshipRole,
} from '@/domain/resolution/model';
import { currentDate, formatDate, useWorkspace } from '@/components/workspace';
import {
  CutText,
  Disclosure,
  Dropdown,
  Empty,
  Field,
  Message,
  Pair,
  RowMenu,
} from '@/components/ui';
import { getJson, newRequestId, postJson } from './api';
import { LoadState, useLoad } from './use-load';
import { ActionFeedback, useAction } from './use-action';
import { Drawer } from './drawer';
import { emptyPick, PersonField, resolvePick } from '@/components/person-field';

type RelationshipView = CompanyRelationship & { personName: string };
const ROLE_NAMES: Record<RelationshipRole, string> = {
  director: 'Director',
  member: 'Member (shareholder)',
  secretary: 'Secretary',
  manager: 'Manager',
  auditor: 'Auditor',
  other: 'Other',
};
export const roleName = (role: RelationshipRole) => ROLE_NAMES[role] || role;

type Cessation = 'resignation' | 'removal' | 'other_cessation';
const CESSATIONS: [Cessation, string][] = [
  ['resignation', 'Resigned'],
  ['removal', 'Removed'],
  ['other_cessation', 'Other (for example death or disqualification)'],
];

const END_FORM = 'end-relationship';
const ADD_FORM = 'add-relationship';
const ADD_ROLES: RelationshipRole[] = ['director', 'member', 'secretary', 'auditor', 'other'];

export const ROLE_ORDER: RelationshipRole[] = [
  'director',
  'secretary',
  'member',
  'manager',
  'auditor',
  'other',
];

/** Everyone linked to a company as at a date, with add and end actions. */
export function CompanyRelationships({
  companyId,
  asAt,
  onAsAtChange,
}: {
  companyId: string;
  /** Held by the record page, so the chosen date survives moving between tabs. */
  asAt: string;
  onAsAtChange: (asAt: string) => void;
}) {
  const { data } = useWorkspace();
  const load = useLoad(
    () =>
      getJson<{ relationships: RelationshipView[]; directorsAsAt: PersonSnapshot[] }>(
        `/api/companies/${companyId}/relationships?asAt=${asAt}`,
      ),
    [companyId, asAt],
  );
  const changed = async () => {
    await load.reload();
  };
  const canManage = Boolean(data?.actor.capabilities.includes('manage_people'));
  const active = (r: RelationshipView) =>
    (!r.startDate || r.startDate <= asAt) && (!r.endDate || r.endDate > asAt);
  const sorted = [...(load.data?.relationships ?? [])].sort(
    (a, b) =>
      ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) ||
      a.personName.localeCompare(b.personName),
  );
  const ended = sorted.filter((r) => !active(r));
  // Capacity is rarely set: the column appears only when a row has one.
  const showCapacity = sorted.some((r) => r.capacity);
  const [adding, setAdding] = useState(false);
  const isToday = asAt === currentDate();
  const canAdd = canManage && isToday;
  return (
    <section className="relationships" aria-label="People">
      <div className="rel-head">
        <Field label="Record as at" className="rel-date">
          <input
            type="date"
            value={asAt}
            onChange={(event) => event.target.value && onAsAtChange(event.target.value)}
          />
        </Field>
        {canAdd ? (
          <button type="button" className="link" onClick={() => setAdding(true)}>
            Add person
          </button>
        ) : null}
      </div>
      {!isToday ? (
        <Message
          action={
            <button type="button" className="link" onClick={() => onAsAtChange(currentDate())}>
              Back to today
            </button>
          }
        >
          Historical view, read only
        </Message>
      ) : null}
      <LoadState
        loading={load.loading && !load.data}
        error={load.error}
        reload={() => void load.reload()}
        label="people"
      />
      {load.data ? (
        <>
          <RelationshipTable
            key={asAt}
            rows={sorted.filter(active)}
            companyId={companyId}
            canManage={canManage && isToday}
            showCapacity={showCapacity}
            onChanged={changed}
          />
          {ended.length ? (
            <Disclosure summary="Former and future">
              <RelationshipTable
                rows={ended}
                companyId={companyId}
                canManage={false}
                showCapacity={showCapacity}
                onChanged={changed}
              />
            </Disclosure>
          ) : null}
          {adding ? (
            <AddRelationship
              companyId={companyId}
              onAdded={changed}
              onClose={() => setAdding(false)}
            />
          ) : null}
        </>
      ) : null}
    </section>
  );
}

function RelationshipTable({
  rows,
  companyId,
  canManage,
  showCapacity,
  onChanged,
}: {
  rows: RelationshipView[];
  companyId: string;
  canManage: boolean;
  showCapacity: boolean;
  onChanged: () => Promise<void>;
}) {
  const [ending, setEnding] = useState<{ id: string; initialEndDate: string } | null>(null);
  const endingRow = rows.find((row) => row.id === ending?.id);
  const [endDate, setEndDate] = useState(currentDate());
  const [reason, setReason] = useState('');
  const [cessation, setCessation] = useState<Cessation | ''>('');
  const action = useAction();
  if (!rows.length) return <Empty>No people on this date</Empty>;
  return (
    <>
      <ActionFeedback
        error={action.error}
        status={action.status}
        conflict={action.conflict}
        onReload={() => void onChanged()}
      />
      <table className="t relationship-table">
        <caption className="sr-only">Relationships</caption>
        <thead>
          <tr>
            <th>Person</th>
            <th>Role</th>
            {showCapacity ? <th>Capacity</th> : null}
            <th>From</th>
            <th>Until</th>
            {canManage ? (
              <th className="ctl rel-ctl">
                <span className="sr-only">Actions</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>
                <Link href={`/people?person=${row.personId}`}>
                  <CutText text={row.personName} />
                </Link>
              </td>
              <td>{roleName(row.role)}</td>
              {showCapacity ? (
                <td>
                  <CutText text={row.capacity} />
                </td>
              ) : null}
              <td>{row.startDate ? formatDate(row.startDate) : ''}</td>
              <td>{row.endDate ? formatDate(row.endDate) : ''}</td>
              {canManage ? (
                <td className="ctl">
                  {!row.endDate ? (
                    <RowMenu
                      name={`${row.personName} as ${roleName(row.role).toLowerCase()}`}
                      items={[
                        {
                          label: 'End relationship',
                          onSelect: () => {
                            const today = currentDate();
                            setEnding({ id: row.id, initialEndDate: today });
                            setEndDate(today);
                            setReason('');
                            setCessation('');
                          },
                        },
                      ]}
                    />
                  ) : null}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
      {ending && endingRow ? (
        <Drawer
          title={`End ${endingRow.personName} as ${roleName(endingRow.role).toLowerCase()}`}
          onClose={() => setEnding(null)}
          footer={
            <>
              <button
                type="button"
                onClick={async () => {
                  if (await canLeaveEditing()) setEnding(null);
                }}
              >
                Cancel
              </button>
              <button className="primary" form={END_FORM} disabled={action.pending}>
                End relationship
              </button>
            </>
          }
        >
          <form
            id={END_FORM}
            className="form"
            data-dirty={reason || cessation || endDate !== ending.initialEndDate ? 'true' : 'false'}
            onSubmit={async (event) => {
              event.preventDefault();
              const ok = await action.run(
                () =>
                  postJson(`/api/companies/${companyId}/relationships`, {
                    action: 'end',
                    id: endingRow.id,
                    expectedRevision: endingRow.revision,
                    requestId: newRequestId(),
                    endDate,
                    reason: reason.trim(),
                    ...(endingRow.role === 'director' ? { cessation } : {}),
                  }),
                `Ended ${endingRow.personName}'s relationship`,
              );
              if (ok) {
                setEnding(null);
                await onChanged();
              }
            }}
          >
            <Field label="End date">
              <input
                type="date"
                required
                value={endDate}
                onChange={(event) => setEndDate(event.target.value)}
              />
            </Field>
            {endingRow.role === 'director' ? (
              <Field label="How the appointment ended">
                <Dropdown
                  name="cessation"
                  required
                  placeholder="Choose…"
                  value={cessation}
                  onChange={(value) => setCessation(value as Cessation)}
                  options={CESSATIONS.map(([value, label]) => ({ value, label }))}
                />
              </Field>
            ) : null}
            <Field label="Reason">
              <input required value={reason} onChange={(event) => setReason(event.target.value)} />
            </Field>
            <ActionFeedback
              error={action.error}
              status={action.status}
              conflict={action.conflict}
              onReload={() => void onChanged()}
            />
          </form>
        </Drawer>
      ) : null}
    </>
  );
}

function AddRelationship({
  companyId,
  onAdded,
  onClose,
}: {
  companyId: string;
  onAdded: () => Promise<void>;
  onClose: () => void;
}) {
  const { data } = useWorkspace();
  const people = useLoad(() => getJson<{ people: Person[] }>('/api/people'), []);
  const creationRequest = useRef<{ name: string; requestId: string } | null>(null);
  const action = useAction();
  const [form, setForm] = useState({
    person: emptyPick(),
    role: 'director' as RelationshipRole,
    capacity: '',
    startDate: '',
    evidenceIds: [] as string[],
  });
  const evidence = data?.documents.filter((d) => d.companyId === companyId) ?? [];
  const dirty = Boolean(
    form.person.name ||
    form.person.choice ||
    form.role !== 'director' ||
    form.capacity ||
    form.startDate ||
    form.evidenceIds.length,
  );
  return (
    <Drawer
      title="Add a person"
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
          <button className="primary" form={ADD_FORM} disabled={action.pending}>
            Add person
          </button>
        </>
      }
    >
      <form
        id={ADD_FORM}
        className="form"
        inert={action.pending}
        aria-busy={action.pending}
        data-dirty={dirty ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          const ok = await action.run(async () => {
            const pick = resolvePick(people.data?.people ?? [], form.person);
            let personId: string;
            if ('personId' in pick) personId = pick.personId;
            else {
              // A retry after a failed link must reuse the person this attempt already created.
              if (creationRequest.current?.name !== pick.fullName)
                creationRequest.current = { name: pick.fullName, requestId: newRequestId() };
              const person = await postJson<Person>('/api/people', {
                action: 'create',
                requestId: creationRequest.current.requestId,
                fullName: pick.fullName,
              });
              personId = person.id;
              people.setData((current) => ({
                people: [...(current?.people ?? []).filter((p) => p.id !== person.id), person],
              }));
              setForm((current) => ({
                ...current,
                person: { name: person.fullName, choice: person.id },
              }));
              creationRequest.current = null;
            }
            return postJson(`/api/companies/${companyId}/relationships`, {
              action: 'add',
              requestId: newRequestId(),
              personId,
              role: form.role,
              capacity: form.capacity.trim(),
              startDate: form.startDate || null,
              evidenceIds: form.evidenceIds,
            });
          }, 'Person added');
          if (ok) {
            setForm({
              person: emptyPick(),
              role: 'director',
              capacity: '',
              startDate: '',
              evidenceIds: [],
            });
            await onAdded();
            onClose();
          }
        }}
      >
        <PersonField
          required
          people={people.data?.people ?? []}
          pick={form.person}
          onChange={(person) => setForm({ ...form, person })}
          listId={`people-${companyId}`}
        />
        <Field label="Role">
          <Dropdown
            value={form.role}
            onChange={(role) => setForm({ ...form, role: role as RelationshipRole })}
            options={ADD_ROLES.map((role) => ({ value: role, label: roleName(role) }))}
          />
        </Field>
        <Pair>
          <Field label="Capacity">
            <input
              maxLength={200}
              value={form.capacity}
              onChange={(event) => setForm({ ...form, capacity: event.target.value })}
            />
          </Field>
          <Field label="Start date">
            <input
              type="date"
              value={form.startDate}
              onChange={(event) => setForm({ ...form, startDate: event.target.value })}
            />
          </Field>
        </Pair>
        {evidence.length ? (
          <fieldset className="choices">
            <legend>Evidence</legend>
            {evidence.map((doc) => (
              <label className="check" key={doc.id}>
                <input
                  type="checkbox"
                  checked={form.evidenceIds.includes(doc.id)}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      evidenceIds: event.target.checked
                        ? [...form.evidenceIds, doc.id]
                        : form.evidenceIds.filter((id) => id !== doc.id),
                    })
                  }
                />
                <span>{doc.title}</span>
              </label>
            ))}
          </fieldset>
        ) : null}
        <ActionFeedback error={action.error || people.error} status={action.status} />
      </form>
    </Drawer>
  );
}
