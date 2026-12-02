'use client';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  type CompanyRelationship,
  type Person,
  type RecordFieldDefinition,
  type ResolutionCase,
} from '@/domain/resolution/model';
import { ParticularsEdit, PersonParticulars } from '@/components/people/particulars';
import { CutLink } from '@/components/people/cut-link';
import { NewPerson } from '@/components/people/new-person';
import {
  OtherDirectorships,
  OtherDirectorshipsEdit,
} from '@/components/people/other-directorships';
import { caseStatus } from '@/domain/resolution/cases';
import { particularsAt, personEmail } from '@/domain/resolution/particulars';
import { ROLE_NAMES } from '@/domain/audit-labels';
import type { AuditEntryView } from '@/domain/resolution/records';
import { roleOf } from '@/domain/model';
import { currentDate, auditActionLabel, formatDate, useWorkspace } from '@/components/workspace';
import {
  CutText,
  Disclosure,
  Drawer,
  Dropdown,
  Empty,
  Facts,
  Field,
  Hint,
  ListFilter,
  Message,
  NoCompanyAccess,
  PageHeader,
  RecordUnavailable,
  SectionHead,
  StatusLine,
  Tabs,
  hasNoCompanyAccess,
  type Fact,
  LoadLine,
  DrawerActions,
} from '@/components/ui';
import { getJson, newRequestId, postJson } from '@/components/resolution/api';
import { useAddressParams } from '@/components/company/record-panels';
import { AddToCompany } from '@/components/company/add-to-company';
import { useLoad } from '@/components/resolution/use-load';
import { ActionFeedback, useAction } from '@/components/resolution/use-action';
import { CustomValueInput } from '@/components/resolution/custom-value';
import { canLeaveEditing } from '@/components/edit-guard';
import type { PersonKind } from '@/domain/resolution/model';

type PersonRow = Person & { relationships: CompanyRelationship[] };

export default function PeoplePage() {
  return (
    <Suspense fallback={null}>
      <PeopleDirectory />
    </Suspense>
  );
}

/** Search and the company filter appear only on lists longer than this (DESIGN.md Grouping 4). */
const FILTER_FROM = 10;

function PeopleDirectory() {
  const { data } = useWorkspace();
  const router = useRouter();
  // Read reactively so same-route `?person=` links (relationship rows) select the person.
  const params = useSearchParams();
  const personParam = params.get('person');
  const kind: PersonKind = params.get('kind') === 'organisation' ? 'organisation' : 'individual';
  // The search and the company filter live in the address, so a reload keeps them.
  const [query, setQuery] = useState(() => params.get('q') ?? '');
  const [search, setSearch] = useState(() => (params.get('q') ?? '').trim());
  const [companyId, setCompanyId] = useState(() => params.get('company') ?? '');
  const [creating, setCreating] = useState(false);
  const [unavailable, setUnavailable] = useState('');
  useAddressParams({ q: search, company: companyId });
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);
  const people = useLoad(() => {
    const params = new URLSearchParams();
    if (search) params.set('q', search);
    if (companyId) params.set('companyId', companyId);
    params.set('kind', kind);
    // Tagged with the tab it was loaded for, so a previous tab's rows are never mistaken for this one's.
    return getJson<{ people: PersonRow[] }>('/api/people?' + params).then((value) => ({
      ...value,
      kind,
      filtered: Boolean(search || companyId),
    }));
  }, [search, companyId, kind]);
  // Rows loaded for the other tab are not shown while this tab's list loads.
  const rows = people.data?.kind === kind ? people.data.people : undefined;
  // The list is long enough to need search once any unfiltered load of this tab is.
  const [longList, setLongList] = useState<Record<PersonKind, boolean>>({
    individual: false,
    organisation: false,
  });
  useEffect(() => {
    if (people.data && !people.data.filtered && people.data.people.length > FILTER_FROM)
      setLongList((value) => ({ ...value, [people.data!.kind]: true }));
  }, [people.data]);
  // Loaded once for the page; each person's resolutions are filtered from it.
  const cases = useLoad(() => getJson<{ cases: ResolutionCase[] }>('/api/resolution-cases'), []);
  // The chosen person, or the first in the list. A filter that hides the chosen person moves
  // the choice to the first person it shows, so the panel never shows someone not listed.
  const filtered = Boolean(people.data?.filtered);
  const inList = (id: string | null) => Boolean(id && rows?.some((person) => person.id === id));
  const selected =
    personParam && (inList(personParam) || !rows || !filtered)
      ? personParam
      : (rows?.[0]?.id ?? '');
  const selectedRow = useRef<HTMLButtonElement>(null);
  const listed = inList(selected);
  useEffect(() => {
    if (!personParam || !rows || !filtered || inList(personParam)) return;
    const next = new URL(window.location.href);
    if (rows[0]) next.searchParams.set('person', rows[0].id);
    else next.searchParams.delete('person');
    window.history.replaceState(null, '', next);
  });
  useEffect(() => {
    // A link from a company record can select someone far down the list.
    selectedRow.current?.scrollIntoView({ block: 'nearest' });
  }, [selected, listed]);
  if (!data) return null;
  // A person the address names who is missing or not shared: the one unavailable page.
  if (personParam && unavailable === personParam)
    return <RecordUnavailable kind="person" listHref="/people" listLabel="People" />;
  const canManage = data.actor.capabilities.includes('manage_people');
  const organisations = kind === 'organisation';
  const filtering = Boolean(search || query || companyId);
  const details = listDetails(
    rows ?? [],
    currentDate(),
    (id) => data.companies.find((c) => c.id === id)?.name ?? '',
  );
  const choose = async (id: string) => {
    if (id === selected || !(await canLeaveEditing())) return;
    router.push(address(kind, id), { scroll: false });
  };
  const chooseKind = async (next: PersonKind) => {
    if (next === kind || !(await canLeaveEditing())) return;
    router.push(address(next), { scroll: false });
  };
  // The list's address: the tab, the chosen person and the filters that are on.
  const address = (nextKind: PersonKind, id?: string) => {
    const next = new URLSearchParams({ kind: nextKind });
    if (id) next.set('person', id);
    if (search) next.set('q', search);
    if (companyId) next.set('company', companyId);
    return '/people?' + next;
  };
  const clearFilters = () => {
    setQuery('');
    setSearch('');
    setCompanyId('');
  };
  const newLabel = organisations ? 'New organisation' : 'New person';
  const create = canManage ? (
    <button type="button" className="link" onClick={() => setCreating(true)}>
      {newLabel}
    </button>
  ) : null;
  // A reader with no companies sees only people they created themselves; when there are none,
  // say why the list is empty instead of suggesting the workspace has no people (finding 8).
  const noAccess = hasNoCompanyAccess(data.actor) && rows?.length === 0 && !filtering;
  return (
    <div className="people">
      <PageHeader title="People" actions={create} />
      {creating ? (
        <NewPerson
          kind={kind}
          onClose={() => setCreating(false)}
          onCreated={async (person) => {
            setCreating(false);
            // The new person is shown and chosen, even when the filters would hide them.
            clearFilters();
            await people.reload();
            router.push(`/people?kind=${kind}&person=` + encodeURIComponent(person.id), {
              scroll: false,
            });
          }}
        />
      ) : null}
      <div className="people-split">
        <section className="people-list" aria-label="People list">
          <Tabs
            tabs={[
              { id: 'individual' as const, label: 'Individuals' },
              { id: 'organisation' as const, label: 'Organisations' },
            ]}
            selected={kind}
            onChange={(next) => void chooseKind(next)}
            ariaLabel="People"
            idPrefix="people-kind"
            controls="people-kind-panel"
          />
          <div className="people-list-body" id="people-kind-panel" role="tabpanel">
            {longList[kind] || filtering ? (
              <ListFilter
                search={query}
                onSearch={setQuery}
                placeholder={organisations ? 'Search organisations' : 'Search people'}
                filter={{
                  label: 'Company',
                  value: companyId,
                  onChange: async (next) => {
                    if (await canLeaveEditing()) setCompanyId(next);
                  },
                  options: [
                    { value: '', label: 'All companies' },
                    ...data.companies.map((c) => ({ value: c.id, label: c.name })),
                  ],
                }}
              />
            ) : null}
            <LoadLine
              loading={people.loading && !people.data}
              error={people.error}
              reload={() => void people.reload()}
              label={organisations ? 'organisations' : 'people'}
            />
            {rows ? (
              rows.length ? (
                <ul className="people-rows">
                  {rows.map((person) => (
                    <li key={person.id}>
                      <button
                        type="button"
                        className="people-row"
                        ref={person.id === selected ? selectedRow : undefined}
                        aria-current={person.id === selected ? 'true' : undefined}
                        onClick={() => void choose(person.id)}
                      >
                        <span className="cut">{person.fullName}</span>
                        {details.get(person.id) ? (
                          <span className="people-row-detail">{details.get(person.id)}</span>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : filtering ? (
                <Empty
                  action={
                    <button type="button" className="link" onClick={clearFilters}>
                      {query && companyId
                        ? 'Clear search and filter'
                        : query
                          ? 'Clear search'
                          : 'Clear filter'}
                    </button>
                  }
                >
                  {organisations ? 'No matching organisations' : 'No matching people'}
                </Empty>
              ) : noAccess ? (
                <NoCompanyAccess admin={roleOf(data.actor.capabilities) === 'admin'} />
              ) : (
                <Empty action={create}>{organisations ? 'No organisations' : 'No people'}</Empty>
              )
            ) : null}
          </div>
        </section>
        <section className="people-detail" aria-label={organisations ? 'Organisation' : 'Person'}>
          {selected && rows?.length ? (
            <PersonDetail
              key={selected}
              id={selected}
              resolutions={cases.data?.cases.filter((item) => item.personId === selected)}
              onChanged={() => void people.reload()}
              onUnavailable={() => setUnavailable(selected)}
            />
          ) : null}
        </section>
      </div>
    </div>
  );
}

type Panel = 'edit' | 'custom' | 'link' | 'particulars' | 'directorships';

function PersonDetail({
  id,
  resolutions,
  onChanged,
  onUnavailable,
}: {
  id: string;
  /** Resolutions whose subject is this person; absent until they load. */
  resolutions?: ResolutionCase[];
  onChanged: () => void;
  /** The person is missing or not shared with the reader. */
  onUnavailable: () => void;
}) {
  const { data } = useWorkspace();
  const load = useLoad(
    () =>
      getJson<{ person: Person; relationships: CompanyRelationship[]; audit: AuditEntryView[] }>(
        '/api/people/' + id,
      ),
    [id],
  );
  const definitions = useLoad(
    () => getJson<{ definitions: RecordFieldDefinition[] }>('/api/record-fields?scope=person'),
    [],
  );
  const [panel, setPanel] = useState<Panel | null>(null);
  const gone = load.unavailable;
  useEffect(() => {
    if (gone) onUnavailable();
  }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps
  const [result, setResult] = useState<{ key: number; text: string } | null>(null);
  const open = (next: Panel) => {
    setResult(null);
    setPanel(next);
  };
  // The drawer closes on success, so the result is announced here on the page.
  const saved = (message: string) => async () => {
    await load.reload();
    onChanged();
    setResult({ key: Date.now(), text: message });
  };
  const person = load.data?.person;
  const canManage = Boolean(data?.actor.capabilities.includes('manage_people'));
  const activeDefinitions = (definitions.data?.definitions ?? []).filter((d) => !d.archived);
  const customValues = Object.entries(person?.customValues ?? {});
  const relationships = load.data?.relationships ?? [];
  const today = currentDate();
  const current = relationships.filter((r) => !r.endDate || r.endDate > today);
  const former = relationships.filter((r) => r.endDate && r.endDate <= today);
  // Particulars show the email once it is a particular; an older record shows it here instead.
  const email =
    person && !particularsAt(person, today).serviceEmail ? personEmail(person, today) : '';
  const facts: Fact[] = [
    ...(email && email !== '—' ? [{ label: 'Email', value: email }] : []),
    ...(person?.notes ? [{ label: 'Notes', value: person.notes, wrap: true }] : []),
  ];
  return (
    <>
      <LoadLine
        loading={load.loading && !load.data}
        error={load.error}
        reload={() => void load.reload()}
        label={person?.kind === 'organisation' ? 'organisation' : 'person'}
      />
      {person && data ? (
        <div className="person">
          <div className="sechead person-head">
            <h2>{person.fullName}</h2>
            {canManage ? (
              <div className="person-actions">
                <button type="button" className="link" onClick={() => open('edit')}>
                  Edit
                </button>
                <button type="button" className="link" onClick={() => open('link')}>
                  Add to a company
                </button>
              </div>
            ) : null}
          </div>
          {result ? (
            <StatusLine key={result.key} onExpire={() => setResult(null)}>
              {result.text}
            </StatusLine>
          ) : null}
          {person.migrationNote ? (
            <Message>
              Imported details need review <Hint text={person.migrationNote} />
            </Message>
          ) : null}
          {facts.length ? <Facts items={facts} columns={2} /> : null}
          <PersonParticulars
            person={person}
            relationships={relationships}
            canManage={canManage}
            canViewIdentity={data.actor.capabilities.includes('view_identity')}
            onEdit={() => open('particulars')}
          />
          <section className="sec">
            <SectionHead title="Companies" />
            {current.length ? (
              <CompanyLinks rows={current} dateLabel="From" caption="Companies now" />
            ) : (
              <p className="muted">Not linked to a company</p>
            )}
          </section>
          {former.length ? (
            <section className="sec">
              <SectionHead title="Former companies" />
              <CompanyLinks rows={former} dateLabel="Until" caption="Former companies" />
            </section>
          ) : null}
          {person.kind === 'organisation' ? null : (
            <OtherDirectorships
              person={person}
              canManage={canManage}
              onEdit={() => open('directorships')}
            />
          )}
          {resolutions ? (
            <section className="sec">
              <SectionHead title="Resolutions" />
              {resolutions.length ? (
                <table className="t">
                  <caption className="sr-only">Resolutions about this person</caption>
                  <thead>
                    <tr>
                      <th scope="col">Resolution</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resolutions.map((item) => (
                      <tr key={item.id}>
                        <td className="name">
                          <CutLink href={'/resolutions/' + item.id} text={item.title} />
                        </td>
                        <td>
                          <CutText
                            text={caseStatus(
                              item,
                              (userId) => data.users.find((u) => u.id === userId)?.name || userId,
                            )}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="muted">No resolutions</p>
              )}
            </section>
          ) : null}
          {person.nameHistory.length ? (
            <section className="sec">
              <SectionHead title="Name history" />
              <table className="t">
                <caption className="sr-only">Earlier names</caption>
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Until</th>
                    <th scope="col">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {person.nameHistory.map((entry, i) => (
                    <tr key={i}>
                      <td>
                        <CutText text={entry.name} />
                      </td>
                      <td className="tabular">{formatDate(entry.until)}</td>
                      <td>
                        <CutText text={entry.reason} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}
          {customValues.length || (canManage && activeDefinitions.length) ? (
            <section className="sec">
              <SectionHead
                title="Custom values"
                action={
                  canManage && activeDefinitions.length ? (
                    <button type="button" className="link" onClick={() => open('custom')}>
                      Set a custom value
                    </button>
                  ) : null
                }
              />
              {customValues.length ? (
                <Facts
                  columns={2}
                  items={customValues.map(([key, values]) => {
                    const current = values.at(-1);
                    return {
                      label: definitions.data?.definitions.find((d) => d.id === key)?.label || key,
                      value: (
                        <Hint text={`From ${formatDate(current?.effectiveDate)}`} focusable block>
                          <span className="cut">{String(current?.value ?? '')}</span>
                        </Hint>
                      ),
                    };
                  })}
                />
              ) : (
                <p className="muted">No custom values</p>
              )}
            </section>
          ) : null}
          <section className="sec">
            <Disclosure summary="Record history">
              <Facts
                columns={2}
                items={[
                  { label: 'Created', value: formatDate(person.createdAt) },
                  { label: 'Revision', value: String(person.revision) },
                ]}
              />
              {load.data!.audit.length ? (
                <table className="t person-history">
                  <caption className="sr-only">Changes to this record</caption>
                  <thead>
                    <tr>
                      <th scope="col">Change</th>
                      <th scope="col">By</th>
                      <th scope="col">Date and time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {load.data!.audit.map((entry) => (
                      <tr key={entry.id}>
                        <td>
                          <CutText text={auditActionLabel(entry.action)} />
                        </td>
                        <td>
                          <CutText text={entry.actorName} />
                        </td>
                        <td className="tabular">{formatDate(entry.at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
            </Disclosure>
          </section>
          {panel === 'edit' ? (
            <PersonEdit
              person={person}
              onSaved={saved('Details corrected')}
              onClose={() => setPanel(null)}
            />
          ) : null}
          {panel === 'custom' ? (
            <PersonCustomValue
              person={person}
              definitions={activeDefinitions}
              onSaved={saved('Value recorded')}
              onClose={() => setPanel(null)}
            />
          ) : null}
          {panel === 'particulars' ? (
            <ParticularsEdit
              person={person}
              roles={relationships.map((r) => r.role)}
              canViewIdentity={data.actor.capabilities.includes('view_identity')}
              onSaved={saved('Particulars recorded')}
              onClose={() => setPanel(null)}
            />
          ) : null}
          {panel === 'directorships' ? (
            <OtherDirectorshipsEdit
              person={person}
              onSaved={saved('Other directorships saved')}
              onClose={() => setPanel(null)}
            />
          ) : null}
          {panel === 'link' ? (
            <AddToCompany
              personId={person.id}
              onAdded={saved('Added to the company')}
              onClose={() => setPanel(null)}
            />
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** Cancel, then the primary: the fixed action bar of every drawer on this page. */
function PersonEdit({
  person,
  onSaved,
  onClose,
}: {
  person: Person;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const edit = useAction();
  const [form, setForm] = useState({
    fullName: person.fullName,
    notes: person.notes,
    reason: '',
  });
  const changed = form.fullName !== person.fullName || form.notes !== person.notes;
  return (
    <Drawer
      title="Correct details"
      onClose={onClose}
      footer={
        <DrawerActions
          form="person-edit"
          label="Save correction"
          pending={edit.pending}
          onClose={onClose}
        />
      }
    >
      <form
        id="person-edit"
        className="form"
        data-dirty={changed || form.reason ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          if (!changed) {
            edit.setError('Change the name or notes before saving.');
            return;
          }
          const ok = await edit.run(() =>
            postJson('/api/people', {
              action: 'update',
              id: person.id,
              expectedRevision: person.revision,
              requestId: newRequestId(),
              fullName: form.fullName.trim(),
              // Email is a dated particular now, edited with the other particulars.
              notes: form.notes,
              reason: form.reason.trim(),
            }),
          );
          if (ok) {
            await onSaved();
            onClose();
          }
        }}
      >
        <ActionFeedback error={edit.error} status="" conflict={edit.conflict} />
        <Field label={person.kind === 'organisation' ? 'Name' : 'Full name'}>
          <input
            required
            value={form.fullName}
            onChange={(event) => setForm({ ...form, fullName: event.target.value })}
          />
        </Field>
        <Field label="Notes">
          <textarea
            value={form.notes}
            onChange={(event) => setForm({ ...form, notes: event.target.value })}
          />
        </Field>
        <Field label="Reason for the correction">
          <input
            required
            value={form.reason}
            onChange={(event) => setForm({ ...form, reason: event.target.value })}
          />
        </Field>
      </form>
    </Drawer>
  );
}

function PersonCustomValue({
  person,
  definitions,
  onSaved,
  onClose,
}: {
  person: Person;
  definitions: RecordFieldDefinition[];
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const custom = useAction();
  const [initialDate] = useState(currentDate);
  const [value, setValue] = useState({
    definitionId: '',
    value: '',
    effectiveDate: initialDate,
    reason: '',
  });
  const definition = definitions.find((d) => d.id === value.definitionId);
  const dirty = Boolean(
    value.definitionId || value.value || value.reason || value.effectiveDate !== initialDate,
  );
  return (
    <Drawer
      title="Set a custom value"
      onClose={onClose}
      footer={
        <DrawerActions
          form="person-custom"
          label="Record value"
          pending={custom.pending}
          onClose={onClose}
        />
      }
    >
      <form
        id="person-custom"
        className="form"
        data-dirty={dirty ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          const ok = await custom.run(() =>
            postJson('/api/people', {
              action: 'set_custom',
              id: person.id,
              expectedRevision: person.revision,
              requestId: newRequestId(),
              definitionId: value.definitionId,
              value: definition?.valueType === 'boolean' ? value.value === 'true' : value.value,
              effectiveDate: value.effectiveDate,
              reason: value.reason.trim(),
            }),
          );
          if (ok) {
            await onSaved();
            onClose();
          }
        }}
      >
        <ActionFeedback error={custom.error} status="" conflict={custom.conflict} />
        <Field label="Field">
          <Dropdown
            name="definitionId"
            required
            placeholder="Choose a field"
            value={value.definitionId}
            onChange={(next) => setValue({ ...value, definitionId: next, value: '' })}
            options={definitions.map((d) => ({ value: d.id, label: d.label }))}
          />
        </Field>
        <CustomValueInput
          definition={definition}
          value={value.value}
          onChange={(v) => setValue({ ...value, value: v })}
        />
        <Field label="Applies from">
          <input
            type="date"
            required
            value={value.effectiveDate}
            onChange={(event) => setValue({ ...value, effectiveDate: event.target.value })}
          />
        </Field>
        <Field label="Reason">
          <input
            required
            value={value.reason}
            onChange={(event) => setValue({ ...value, reason: event.target.value })}
          />
        </Field>
      </form>
    </Drawer>
  );
}

/**
 * The muted detail beside a name in the list: "Needs review" for an imported record that needs
 * checking, and for two people with the same name, what tells them apart (the ID number's last
 * four digits, or their first company).
 */
function listDetails(rows: PersonRow[], today: string, companyName: (id: string) => string) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const name = row.fullName.trim().toLowerCase();
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const details = new Map<string, string>();
  for (const row of rows) {
    if (row.migrationNote) {
      details.set(row.id, 'Needs review');
      continue;
    }
    if ((counts.get(row.fullName.trim().toLowerCase()) ?? 0) < 2) continue;
    const digits = (particularsAt(row, today).identityNumber ?? '').replace(/\D/g, '');
    const company = row.relationships[0] ? companyName(row.relationships[0].companyId) : '';
    if (digits.length >= 4) details.set(row.id, `ID ending ${digits.slice(-4)}`);
    else if (company) details.set(row.id, company);
    else if (row.email) details.set(row.id, row.email);
  }
  return details;
}

/**
 * A person's companies on the page's column grid (Company half the width, Role and the date a
 * quarter each). Where a link came from (the officer record or the share register) is a hint on
 * the role, not a column of its own.
 */
function CompanyLinks({
  rows,
  dateLabel,
  caption,
}: {
  rows: CompanyRelationship[];
  dateLabel: 'From' | 'Until';
  caption: string;
}) {
  const { data } = useWorkspace();
  return (
    <table className="t">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Company</th>
          <th scope="col">Role</th>
          <th scope="col">{dateLabel}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const company = data?.companies.find((c) => c.id === r.companyId)?.name || 'Company';
          const role = (ROLE_NAMES[r.role] ?? r.role) + (r.capacity ? `, ${r.capacity}` : '');
          const source = r.projectedFrom
            ? 'shareEntryIds' in r.projectedFrom
              ? 'From the share register'
              : 'From the officer record'
            : '';
          const date = dateLabel === 'From' ? r.startDate : r.endDate;
          return (
            <tr key={r.id}>
              <td className="name">
                <CutLink href={'/companies/' + r.companyId} text={company} />
              </td>
              <td>
                {source ? (
                  <Hint text={source} focusable block>
                    <span className="cut">{role}</span>
                  </Hint>
                ) : (
                  <CutText text={role} />
                )}
              </td>
              <td className="tabular">{date ? formatDate(date) : ''}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
