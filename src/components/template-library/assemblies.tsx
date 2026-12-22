'use client';
import { canLeaveEditing } from '@/components/edit-guard';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type OutputType, type UsageContext } from '@/domain/resolution/model';
import {
  CutText,
  Drawer,
  Dropdown,
  Empty,
  Field,
  ListFilter,
  RowMenu,
  SectionHead,
  ErrorList,
} from '@/components/ui';
import {
  newRequestId,
  postJson,
  type AssemblyWithVersions,
  statusOf,
  USAGE_CONTEXTS,
} from '@/components/resolution/api';
import { useAction } from '@/components/resolution/use-action';
import { UsageChecks } from './clauses';
import {
  formErrorItems,
  ListFeedback,
  NoMatches,
  fieldId,
  updatedText,
  versionText,
} from './versions';
import { matchesSearch, needsFilter, validateNewLayout, type FormErrors } from './library-logic';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'Draft', label: 'Draft' },
  { value: 'In review', label: 'In review' },
  { value: 'Returned', label: 'Returned' },
  { value: 'Published', label: 'Published' },
];

export function AssemblyLibrary({
  assemblies,
  outputTypes,
  canManage,
  creating,
  onCreating,
  reload,
}: {
  assemblies: AssemblyWithVersions[];
  outputTypes: OutputType[];
  canManage: boolean;
  creating: boolean;
  onCreating: (value: boolean) => void;
  reload: () => Promise<void>;
}) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const action = useAction();
  const typeName = (id: string) => outputTypes.find((t) => t.id === id)?.name || id;
  // Search and the status filter only earn their place on a long list (DESIGN.md Grouping 4).
  const filterable = needsFilter(assemblies.length);
  const { inUse, archived } = useMemo(() => {
    const term = filterable ? query.trim().toLowerCase() : '';
    const wanted = filterable ? status : '';
    const matching = assemblies.filter(
      (a) =>
        (!wanted || statusOf(a.versions).last?.status === wanted) &&
        matchesSearch(term, a.name, a.description),
    );
    return {
      inUse: matching.filter((a) => !a.archived),
      archived: matching.filter((a) => a.archived),
    };
  }, [assemblies, query, status, filterable]);
  const filtered = Boolean(query || status);
  const clearFilters = () => {
    setQuery('');
    setStatus('');
  };
  const table = (rows: AssemblyWithVersions[], caption: string) => (
    <table className="t tl-table">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th>Layout</th>
          <th>Version</th>
          <th>Document type</th>
          <th>Updated</th>
          {canManage ? (
            <th className="ctl">
              <span className="sr-only">Actions</span>
            </th>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {rows.map((assembly) => (
          <tr key={assembly.id}>
            <td className="name">
              <Link href={'/templates/assemblies/' + assembly.id}>{assembly.name}</Link>
            </td>
            <td>
              <CutText text={versionText(assembly.versions)} />
            </td>
            <td>
              <CutText text={typeName(assembly.outputTypeId)} />
            </td>
            <td className="tl-date">{updatedText(assembly.versions)}</td>
            {canManage ? (
              <td className="ctl">
                <RowMenu
                  name={assembly.name}
                  disabled={action.pending}
                  items={[
                    {
                      label: 'Copy',
                      onSelect: async () => {
                        const copy = await action.run(
                          () =>
                            postJson<AssemblyWithVersions>('/api/resolution-assemblies', {
                              action: 'copy',
                              requestId: newRequestId(),
                              sourceId: assembly.id,
                              name: `Copy of ${assembly.name}`.slice(0, 160),
                            }),
                          `Copied ${assembly.name}`,
                        );
                        if (copy) router.push('/templates/assemblies/' + copy.id);
                      },
                    },
                    // Only a published layout can start a resolution, so only it can be the default.
                    ...(assembly.archived || !statusOf(assembly.versions).published
                      ? []
                      : USAGE_CONTEXTS.filter((c) => assembly.usageContexts.includes(c.value)).map(
                          ({ value, label }) => {
                            const now = assembly.defaultFor ?? [];
                            const isDefault = now.includes(value);
                            const kind = label.toLowerCase();
                            return {
                              label: isDefault
                                ? `Stop starting ${kind} with this`
                                : `Start ${kind} with this`,
                              onSelect: async () => {
                                const ok = await action.run(
                                  () =>
                                    postJson('/api/resolution-assemblies', {
                                      action: 'update',
                                      requestId: newRequestId(),
                                      id: assembly.id,
                                      expectedRevision: assembly.revision,
                                      defaultFor: isDefault
                                        ? now.filter((k) => k !== value)
                                        : [...now, value],
                                    }),
                                  isDefault
                                    ? `${label} no longer start with ${assembly.name}`
                                    : `${label} now start with ${assembly.name}`,
                                );
                                if (ok) await reload();
                              },
                            };
                          },
                        )),
                    {
                      label: assembly.archived ? 'Restore' : 'Archive',
                      onSelect: async () => {
                        const ok = await action.run(
                          () =>
                            postJson('/api/resolution-assemblies', {
                              action: 'update',
                              requestId: newRequestId(),
                              id: assembly.id,
                              expectedRevision: assembly.revision,
                              archived: !assembly.archived,
                            }),
                          `${assembly.name} ${assembly.archived ? 'restored' : 'archived'}`,
                        );
                        if (ok) await reload();
                      },
                    },
                  ]}
                />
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
        <CreateAssembly
          outputTypes={outputTypes.filter((t) => t.active)}
          onCancel={() => onCreating(false)}
          onCreated={(id) => router.push('/templates/assemblies/' + id)}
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
          placeholder="Search layouts"
          filter={{ label: 'Status', value: status, onChange: setStatus, options: STATUS_OPTIONS }}
        />
      ) : null}
      {inUse.length ? (
        table(inUse, 'Layouts')
      ) : filtered && !archived.length ? (
        <NoMatches onClear={clearFilters} />
      ) : !archived.length ? (
        <Empty>No layouts yet</Empty>
      ) : null}
      {archived.length ? (
        <section className="tl-putaway" aria-labelledby="layouts-archived">
          <SectionHead id="layouts-archived" title="Archived" />
          {table(archived, 'Archived layouts')}
        </section>
      ) : null}
    </div>
  );
}

const NEW_LAYOUT_FORM = 'new-layout';

function CreateAssembly({
  outputTypes,
  onCancel,
  onCreated,
}: {
  outputTypes: OutputType[];
  onCancel: () => void;
  onCreated: (id: string) => void;
}) {
  const action = useAction();
  const [requestId, setRequestId] = useState(newRequestId);
  const initialForm = {
    name: '',
    outputTypeId: outputTypes[0]?.id || '',
    description: '',
    usageContexts: ['board'] as UsageContext[],
  };
  const [form, setForm] = useState(initialForm);
  // Errors show once Create layout has been pressed, then follow each change.
  const [tried, setTried] = useState(false);
  const errors: FormErrors = tried ? validateNewLayout(form) : {};
  const id = (name: string) => fieldId(NEW_LAYOUT_FORM, name);
  const close = async () => {
    if (await canLeaveEditing()) onCancel();
  };
  return (
    <Drawer
      title="New layout"
      onClose={onCancel}
      footer={
        <>
          <button type="button" onClick={() => void close()}>
            Cancel
          </button>
          <button
            type="submit"
            className="primary"
            form={NEW_LAYOUT_FORM}
            disabled={action.pending}
          >
            {action.pending ? 'Creating…' : 'Create layout'}
          </button>
        </>
      }
    >
      <form
        id={NEW_LAYOUT_FORM}
        className="form"
        noValidate
        data-dirty={JSON.stringify(form) !== JSON.stringify(initialForm) ? 'true' : 'false'}
        onChange={() => setRequestId(newRequestId())}
        onSubmit={async (event) => {
          event.preventDefault();
          setTried(true);
          const first = Object.keys(validateNewLayout(form))[0];
          if (first) {
            document.getElementById(id(first))?.focus();
            return;
          }
          const formElement = event.currentTarget;
          const created = await action.run(
            () =>
              postJson<AssemblyWithVersions>('/api/resolution-assemblies', {
                action: 'create',
                requestId,
                name: form.name.trim(),
                outputTypeId: form.outputTypeId,
                description: form.description.trim(),
                usageContexts: form.usageContexts,
              }),
            'Layout created',
          );
          if (created) {
            formElement.setAttribute('data-dirty', 'false');
            onCreated(created.id);
          }
        }}
      >
        <ListFeedback error={action.error} status="" />
        <ErrorList items={formErrorItems(errors, NEW_LAYOUT_FORM)} open alert />
        <Field label="Name" error={errors.name}>
          <input
            id={id('name')}
            maxLength={160}
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
        </Field>
        <Field label="Document type" error={errors.outputTypeId}>
          <Dropdown
            id={id('outputTypeId')}
            name="outputTypeId"
            placeholder="Choose a document type"
            options={outputTypes.map((type) => ({ value: type.id, label: type.name }))}
            value={form.outputTypeId}
            onChange={(outputTypeId) => setForm({ ...form, outputTypeId })}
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
