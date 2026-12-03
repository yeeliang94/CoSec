'use client';
import { canLeaveEditing } from '@/components/edit-guard';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CLAUSE_CATEGORIES,
  type ClauseCategory,
  type UsageContext,
} from '@/domain/resolution/model';
import {
  CutText,
  Drawer,
  Dropdown,
  Empty,
  Field,
  ListFilter,
  RowMenu,
  ShowMore,
  useShowMore,
  SectionHead,
  type RowMenuItem,
  ErrorList,
} from '@/components/ui';
import {
  newRequestId,
  postJson,
  USAGE_CONTEXTS,
  type ClauseWithVersions,
  statusOf,
} from '@/components/resolution/api';
import { useAction } from '@/components/resolution/use-action';
import {
  formErrorItems,
  ListFeedback,
  NoMatches,
  fieldId,
  updatedText,
  versionText,
} from './versions';
import { matchesSearch, needsFilter, validateNewWording, type FormErrors } from './library-logic';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'Draft', label: 'Draft' },
  { value: 'In review', label: 'In review' },
  { value: 'Returned', label: 'Returned' },
  { value: 'Published', label: 'Published' },
];

const byCategory = (rows: ClauseWithVersions[]) =>
  CLAUSE_CATEGORIES.flatMap((name) =>
    rows
      .filter((c) => c.category === name)
      .sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name)),
  );

export function ClauseLibrary({
  clauses,
  canManage,
  creating,
  onCreating,
  reload,
}: {
  clauses: ClauseWithVersions[];
  canManage: boolean;
  creating: boolean;
  onCreating: (value: boolean) => void;
  reload: () => Promise<void>;
}) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const action = useAction();
  // Search and the status filter only earn their place on a long list (DESIGN.md Grouping 4).
  const filterable = needsFilter(clauses.length);
  const { inUse, putAway } = useMemo(() => {
    const term = filterable ? query.trim().toLowerCase() : '';
    const wanted = filterable ? status : '';
    const matching = clauses.filter(
      (c) =>
        (!wanted || statusOf(c.versions).last?.status === wanted) &&
        matchesSearch(term, c.name, c.description, c.category, c.governingAct),
    );
    return {
      inUse: byCategory(matching.filter((c) => !c.hidden && !c.archived)),
      putAway: byCategory(matching.filter((c) => c.hidden || c.archived)),
    };
  }, [clauses, query, status, filterable]);
  const update = (clause: ClauseWithVersions, patch: Record<string, unknown>, message: string) =>
    action
      .run(
        () =>
          postJson('/api/clause-templates', {
            action: 'update',
            requestId: newRequestId(),
            id: clause.id,
            expectedRevision: clause.revision,
            ...patch,
          }),
        message,
      )
      .then(async (ok) => {
        if (ok) await reload();
      });
  // A long list shows 50 rows, then a count and "Show 50 more" (DESIGN.md "Rows of records").
  const shown = useShowMore(inUse);
  const filtered = Boolean(query || status);
  const clearFilters = () => {
    setQuery('');
    setStatus('');
  };
  const menu = (clause: ClauseWithVersions): RowMenuItem[] => [
    {
      label: 'Copy',
      onSelect: async () => {
        const copy = await action.run(
          () =>
            postJson<ClauseWithVersions>('/api/clause-templates', {
              action: 'copy',
              requestId: newRequestId(),
              sourceId: clause.id,
              name: `Copy of ${clause.name}`.slice(0, 160),
            }),
          `Copied ${clause.name}`,
        );
        if (copy) router.push('/templates/clauses/' + copy.id);
      },
    },
    ...(!clause.archived
      ? [
          {
            label: clause.hidden ? 'Show in new resolutions' : 'Hide from new resolutions',
            onSelect: () =>
              void update(
                clause,
                { hidden: !clause.hidden },
                `${clause.name} ${clause.hidden ? 'shown in' : 'hidden from'} new resolutions`,
              ),
          },
        ]
      : []),
    clause.archived
      ? {
          label: 'Restore',
          onSelect: () => void update(clause, { archived: false }, `${clause.name} restored`),
        }
      : {
          label: 'Archive',
          confirm: { label: `Archive ${clause.name}`, cancelLabel: 'Keep' },
          onSelect: () =>
            void update(
              clause,
              { archived: true, reason: 'Archived from standard wording' },
              `${clause.name} archived`,
            ),
        },
  ];
  const table = (rows: ClauseWithVersions[], caption: string, putAwayRows: boolean) => (
    <table className="t tl-table">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th>Wording</th>
          <th>Version</th>
          <th>{putAwayRows ? 'Availability' : 'Category'}</th>
          <th>Updated</th>
          {canManage ? (
            <th className="ctl">
              <span className="sr-only">Actions</span>
            </th>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {rows.map((clause) => (
          <tr key={clause.id}>
            <td className="name">
              <Link href={'/templates/clauses/' + clause.id}>{clause.name}</Link>
            </td>
            <td>
              <CutText text={versionText(clause.versions)} />
            </td>
            <td>
              <CutText
                text={
                  putAwayRows
                    ? clause.archived
                      ? 'Archived'
                      : 'Hidden from new resolutions'
                    : clause.category
                }
              />
            </td>
            <td className="tl-date">{updatedText(clause.versions)}</td>
            {canManage ? (
              <td className="ctl">
                <RowMenu name={clause.name} disabled={action.pending} items={menu(clause)} />
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <div className="tl">
      {creating ? (
        <CreateClause
          onCancel={() => onCreating(false)}
          onCreated={(id) => router.push('/templates/clauses/' + id)}
        />
      ) : null}
      <ListFeedback
        error={action.error}
        status={action.status}
        conflict={action.conflict}
        onReload={() => void reload()}
      />
      {filterable ? (
        <ListFilter
          search={query}
          onSearch={setQuery}
          placeholder="Search wording"
          filter={{
            label: 'Status',
            value: status,
            onChange: setStatus,
            options: STATUS_OPTIONS,
          }}
        />
      ) : null}
      {inUse.length ? (
        <>
          {table(shown.visible, 'Standard wording', false)}
          <ShowMore shown={shown.shown} total={shown.total} noun="wording" onMore={shown.more} />
        </>
      ) : filtered && !putAway.length ? (
        <NoMatches onClear={clearFilters} />
      ) : !putAway.length ? (
        <Empty>No wording yet</Empty>
      ) : null}
      {putAway.length ? (
        <section className="tl-putaway" aria-labelledby="wording-put-away">
          <SectionHead id="wording-put-away" title="Hidden and archived" />
          {table(putAway, 'Hidden and archived wording', true)}
        </section>
      ) : null}
    </div>
  );
}

/** "Used for": the resolutions this wording or layout is offered in, as rows of tick boxes. */
export function UsageChecks({
  value,
  onChange,
  error,
  firstId,
  disabled,
}: {
  value: UsageContext[];
  onChange: (value: UsageContext[]) => void;
  error?: string;
  /** The first tick box's id, so an error in the list at the top can move focus to it. */
  firstId?: string;
  disabled?: boolean;
}) {
  const errorId = firstId ? `${firstId}-error` : undefined;
  return (
    <fieldset
      className="choices"
      disabled={disabled}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
    >
      <legend>Used for</legend>
      {USAGE_CONTEXTS.map((context, index) => (
        <label className="check" key={context.value}>
          <input
            type="checkbox"
            id={index === 0 ? firstId : undefined}
            checked={value.includes(context.value)}
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? [...value, context.value]
                  : value.filter((v) => v !== context.value),
              )
            }
          />
          {context.label}
        </label>
      ))}
      {error ? (
        <p className="err-text" id={errorId}>
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

const NEW_WORDING_FORM = 'new-wording';

function CreateClause({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (id: string) => void;
}) {
  const action = useAction();
  const [requestId, setRequestId] = useState(newRequestId);
  const initialForm = {
    name: '',
    category: 'Director' as ClauseCategory,
    governingAct: 'Companies Act 2016',
    displayOrder: '100',
    description: '',
    usageContexts: ['board'] as UsageContext[],
  };
  const [form, setForm] = useState(initialForm);
  // Errors show once Create wording has been pressed, then follow each change.
  const [tried, setTried] = useState(false);
  const errors: FormErrors = tried ? validateNewWording(form) : {};
  const id = (name: string) => fieldId(NEW_WORDING_FORM, name);
  const close = async () => {
    if (await canLeaveEditing()) onCancel();
  };
  return (
    <Drawer
      title="New wording"
      onClose={onCancel}
      footer={
        <>
          <button type="button" onClick={() => void close()}>
            Cancel
          </button>
          <button
            type="submit"
            className="primary"
            form={NEW_WORDING_FORM}
            disabled={action.pending}
          >
            {action.pending ? 'Creating…' : 'Create wording'}
          </button>
        </>
      }
    >
      <form
        id={NEW_WORDING_FORM}
        className="form"
        noValidate
        data-dirty={JSON.stringify(form) !== JSON.stringify(initialForm) ? 'true' : 'false'}
        onChange={() => setRequestId(newRequestId())}
        onSubmit={async (event) => {
          event.preventDefault();
          setTried(true);
          const problems = validateNewWording(form);
          const first = Object.keys(problems)[0];
          if (first) {
            document.getElementById(id(first))?.focus();
            return;
          }
          const formElement = event.currentTarget;
          const created = await action.run(
            () =>
              postJson<ClauseWithVersions>('/api/clause-templates', {
                action: 'create',
                requestId,
                name: form.name.trim(),
                category: form.category,
                governingAct: form.governingAct.trim(),
                displayOrder: Number(form.displayOrder) || 0,
                description: form.description.trim(),
                usageContexts: form.usageContexts,
              }),
            'Wording created',
          );
          if (created) {
            formElement.setAttribute('data-dirty', 'false');
            onCreated(created.id);
          }
        }}
      >
        <ListFeedback error={action.error} status="" />
        <ErrorList items={formErrorItems(errors, NEW_WORDING_FORM)} open alert />
        <Field label="Name" error={errors.name}>
          <input
            id={id('name')}
            maxLength={160}
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
        </Field>
        <Field label="Category">
          <Dropdown
            id={id('category')}
            name="category"
            options={CLAUSE_CATEGORIES.map((name) => ({ value: name, label: name }))}
            value={form.category}
            onChange={(category) => setForm({ ...form, category: category as ClauseCategory })}
          />
        </Field>
        <Field label="Governing Act">
          <input
            value={form.governingAct}
            maxLength={160}
            onChange={(event) => setForm({ ...form, governingAct: event.target.value })}
          />
        </Field>
        <Field label="Display order" error={errors.displayOrder}>
          <input
            id={id('displayOrder')}
            type="number"
            min={0}
            value={form.displayOrder}
            onChange={(event) => setForm({ ...form, displayOrder: event.target.value })}
          />
        </Field>
        <UsageChecks
          value={form.usageContexts}
          onChange={(usageContexts) => setForm({ ...form, usageContexts })}
          error={errors.usageContexts}
          firstId={id('usageContexts')}
        />
        <Field label="Description">
          <textarea
            maxLength={1000}
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
          />
        </Field>
      </form>
    </Drawer>
  );
}
