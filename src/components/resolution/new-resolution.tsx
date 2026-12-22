'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { CaseKind, OutputType, ResolutionCase } from '@/domain/resolution/model';
import { currentDate, useWorkspace } from '@/components/workspace';
import { canLeaveEditing } from '@/components/edit-guard';
import { inForce } from '@/domain/resolution/lifecycle';
import { startingLayout, startingType } from '@/domain/resolution/layouts';
import { Drawer, Dropdown, Field, Hint, Message, LoadLine } from '@/components/ui';
import { useLoad } from './use-load';
import { useAction } from './use-action';
import { CASE_KINDS, getJson, newRequestId, postJson, type AssemblyWithVersions } from './api';

/** One short form, then straight to writing; `companyId` preselects a company (from its page). */
export function NewResolution({
  onCancel,
  companyId: initialCompanyId = '',
}: {
  onCancel: () => void;
  companyId?: string;
}) {
  const { data } = useWorkspace();
  const router = useRouter();
  const [companyId, setCompanyId] = useState(initialCompanyId);
  const [kind, setKind] = useState<CaseKind>('board');
  const [outputTypeId, setOutputTypeId] = useState('');
  const [assemblyVersionId, setAssemblyVersionId] = useState('');
  /** Null until typed in, so the title follows the chosen layout. */
  const [typedTitle, setTitle] = useState<string | null>(null);
  const [requestId, setRequestId] = useState(newRequestId);
  const action = useAction();
  /** Set once the resolution exists; the drawer only waits for the page to open. */
  const [opening, setOpening] = useState(false);
  // Without these the resolution can still be created; the layout is then chosen under Wording.
  const choices = useLoad(
    () =>
      Promise.all([
        getJson<{ outputTypes: OutputType[] }>('/api/output-types'),
        getJson<{ assemblies: AssemblyWithVersions[] }>('/api/resolution-assemblies?view=summary'),
      ]).then(([types, assemblies]) => ({
        outputTypes: types.outputTypes.filter((t) => t.active).sort((a, b) => a.order - b.order),
        library: assemblies.assemblies,
      })),
    [],
  );
  const outputTypes = choices.data?.outputTypes ?? [];
  const library = choices.data?.library ?? [];
  const eligible = useMemo(() => {
    // Malaysia time, as the server decides which version is in force.
    const today = currentDate();
    return library
      .filter((a) => !a.archived && a.usageContexts.includes(kind))
      .flatMap((a) => {
        // The same rule the server applies: an earlier version stays offered until its successor's date.
        const version = inForce(a.versions, today);
        return version
          ? [{ name: a.name, outputTypeId: a.outputTypeId, defaultFor: a.defaultFor, version }]
          : [];
      });
  }, [library, kind]);
  const types = outputTypes.filter((t) => eligible.some((a) => a.outputTypeId === t.id));
  const chosenType = types.some((t) => t.id === outputTypeId)
    ? outputTypeId
    : startingType(
        eligible,
        types.map((t) => t.id),
        kind,
      );
  const layouts = eligible.filter((a) => a.outputTypeId === chosenType);
  const chosenLayout = layouts.some((a) => a.version.id === assemblyVersionId)
    ? assemblyVersionId
    : startingLayout(layouts, kind)?.version.id || '';
  const title =
    typedTitle ?? layouts.find((a) => a.version.id === chosenLayout)?.name.slice(0, 300) ?? '';
  if (!data) return null;
  const close = async () => {
    if (await canLeaveEditing()) onCancel();
  };
  const formId = 'new-resolution-form';
  const blocked = !companyId
    ? 'Choose a company first'
    : layouts.length && !chosenLayout
      ? 'Choose a layout first'
      : !title.trim()
        ? 'Enter a title first'
        : '';
  return (
    <Drawer
      title="New resolution"
      onClose={onCancel}
      footer={
        <>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <Hint text={blocked} disabled={!blocked}>
            <button
              className="primary"
              form={formId}
              disabled={action.pending || opening || Boolean(blocked)}
            >
              {action.pending || opening ? 'Creating…' : 'Create and start writing'}
            </button>
          </Hint>
        </>
      }
    >
      <form
        id={formId}
        className="form"
        data-dirty={companyId !== initialCompanyId || typedTitle ? 'true' : 'false'}
        onChange={() => setRequestId(newRequestId())}
        onSubmit={async (event) => {
          event.preventDefault();
          const formElement = event.currentTarget;
          // Creating and choosing the layout are one step: the button stays off until both finish
          // and the page moves on, so a second click cannot create a second resolution.
          const created = await action.run(async () => {
            const made = await postJson<ResolutionCase>('/api/resolution-cases', {
              requestId,
              companyId,
              kind,
              title: title.trim(),
              instructionDate: null,
              resolutionDate: null,
              effectiveDate: null,
            });
            setOpening(true);
            formElement.setAttribute('data-dirty', 'false');
            // An empty first selection starts from the layout's starter wording (server rule).
            // If this fails the resolution still exists and opens at Wording to choose again.
            if (chosenType && chosenLayout)
              await postJson(`/api/resolution-cases/${made.id}/clauses`, {
                action: 'set_selection',
                expectedRevision: made.revision,
                requestId: newRequestId(),
                outputTypeId: chosenType,
                assemblyVersionId: chosenLayout,
                clauses: [],
              }).catch(() => {});
            return made;
          });
          if (created) router.push('/resolutions/' + created.id);
        }}
      >
        <LoadLine
          loading={choices.loading && !choices.data}
          error={choices.error}
          reload={() => void choices.reload()}
          label="document types and layouts"
        />
        {action.error ? <Message kind="failure">{action.error}</Message> : null}
        <Field label="Company">
          <Dropdown
            name="companyId"
            required
            placeholder="Choose a company"
            value={companyId}
            options={[...data.companies]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((company) => ({ value: company.id, label: company.name }))}
            onChange={setCompanyId}
          />
        </Field>
        <Field label="Kind">
          <Dropdown
            name="kind"
            value={kind}
            options={CASE_KINDS}
            onChange={(value) => setKind(value as CaseKind)}
          />
        </Field>
        <Field label="Document type">
          <Dropdown
            name="outputTypeId"
            value={chosenType}
            disabled={!types.length}
            placeholder="No document type for this kind"
            options={types.map((type) => ({ value: type.id, label: type.name }))}
            onChange={setOutputTypeId}
          />
        </Field>
        <Field label="Layout">
          <Dropdown
            name="assemblyVersionId"
            value={chosenLayout}
            disabled={!layouts.length}
            placeholder={layouts.length ? 'Choose a layout' : 'No layout for this kind'}
            options={layouts.map((layout) => ({
              value: layout.version.id,
              label: `${layout.name}, version ${layout.version.version}`,
            }))}
            onChange={setAssemblyVersionId}
          />
        </Field>
        <Field label="Title">
          <input
            required
            maxLength={300}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>
      </form>
    </Drawer>
  );
}
