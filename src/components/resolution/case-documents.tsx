'use client';
import { useEffect, useId, useRef, useState } from 'react';
import {
  SIGNER_ROLE_LABELS,
  type DocumentGeneration,
  type GenerationRecord,
} from '@/domain/resolution/model';
import { formatDate, formatDay, useWorkspace } from '@/components/workspace';
import {
  Disclosure,
  Drawer,
  Dropdown,
  Empty,
  Facts,
  Field,
  Hint,
  Message,
  RowMenu,
  SectionHead,
  type Fact,
} from '@/components/ui';
import { documentTitle } from '@/domain/resolution/history';
import {
  getJson,
  LONG_TIMEOUT,
  newRequestId,
  postJson,
  type ClausesResponse,
  type SetResult,
} from './api';
import type { CaseApi } from './case-workspace';
import { ActionFeedback, useAction } from './use-action';

export function CaseDocuments({ api }: { api: CaseApi }) {
  const { data } = useWorkspace();
  const { case: item, generations, records } = api.detail;
  const generate = useAction();
  const [familyId, setFamilyId] = useState('');
  // In a document set, generating the document being prepared again adds a version to its own
  // file rather than starting another one.
  const currentAssemblyVersion = item.selection?.assemblyVersionId ?? '';
  useEffect(() => {
    if (item.kind === 'board') return;
    const match = [...generations]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .find(
        (g) =>
          g.assemblyVersionId === currentAssemblyVersion &&
          item.families.some((f) => f.id === g.familyId),
      );
    setFamilyId(match?.familyId ?? '');
    requestId.current = '';
  }, [currentAssemblyVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  // One request id per intended generation, so a network retry is idempotent. It is bound to the
  // payload's case and selection revisions and dropped once the server has answered.
  const requestId = useRef('');
  const requestFor = useRef('');
  const [polling, setPolling] = useState(false);
  const pending = generations.some((g) => g.status === 'Pending');

  useEffect(() => {
    if (!pending) return;
    setPolling(true);
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      void api.reload();
      if (tries > 20) {
        window.clearInterval(timer);
        setPolling(false);
      }
    }, 2000);
    return () => {
      window.clearInterval(timer);
      setPolling(false);
    };
  }, [pending]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return null;
  const caps = data.actor.capabilities;
  const canGenerate = item.state === 'Open' && caps.includes('generate_documents');
  const families = new Map<string, DocumentGeneration[]>();
  for (const generation of [...generations].sort((a, b) => a.createdAt.localeCompare(b.createdAt)))
    families.set(generation.familyId, [...(families.get(generation.familyId) ?? []), generation]);
  const set = api.model.data?.documentSet ?? [];
  const wholeSet = set.length > 1;
  // In a set the document's own name tells them apart; the resolution's title is the page heading.
  const familyTitle = (id: string) => {
    const family = item.families.find((f) => f.id === id);
    return (
      set.find((doc) => doc.assemblyId === family?.assemblyId)?.shortName ??
      documentTitle(family?.title || 'Resolution document')
    );
  };

  /** Saves what is on screen, then asks for the document or the set from exactly that. */
  async function request<T>(options: Record<string, unknown>) {
    const result = await generate.run(async () => {
      await api.flush();
      return api.enqueue(() => {
        const target = `${api.revision()}:${api.selectionRevision()}:${JSON.stringify(options)}`;
        if (!requestId.current || requestFor.current !== target) {
          requestId.current = newRequestId();
          requestFor.current = target;
        }
        return postJson<T>(
          '/api/document-generations',
          {
            requestId: requestId.current,
            caseId: item.id,
            expectedCaseRevision: api.revision(),
            selectionRevision: api.selectionRevision(),
            ...options,
          },
          LONG_TIMEOUT,
        );
      });
    });
    // Keep the id only when the outcome is unknown, where the request may have landed. A coded
    // rejection is final.
    if (!['NETWORK', 'SERVER', 'ERROR'].includes(generate.lastCode.current)) requestId.current = '';
    return result;
  }
  const runSet = async () => {
    const result = await request<{ documents: SetResult[] }>({ set: true });
    if (!result) return;
    const summary = setSummary(result.documents);
    generate.setStatus(summary.done);
    if (summary.failed) generate.setError(summary.failed);
    await api.reload();
  };
  const run = async () => {
    const created = await request<DocumentGeneration>(familyId ? { familyId } : {});
    if (created) {
      generate.setStatus(created.status === 'Ready' ? 'Word document ready' : '');
      if (created.status === 'Failed') generate.setError(created.failure || 'Generation failed.');
      await api.reload();
    }
  };
  const gaps = api.ui.gaps;
  // A set goes ahead with the documents that are ready; one document needs every answer.
  const missing = !api.canEdit
    ? 0
    : wholeSet
      ? set.every((doc) => (doc.current ? gaps.length : doc.missing))
        ? gaps.length
        : 0
      : gaps.length;
  const why = !item.selection
    ? 'Choose the wording first'
    : pending
      ? 'Wait for the document being made'
      : missing
        ? `Fix the ${missing === 1 ? 'item' : `${missing} items`} first`
        : '';
  const generateLabel = generate.pending
    ? 'Generating…'
    : wholeSet
      ? 'Generate all documents'
      : families.size
        ? 'Generate new version'
        : 'Generate Word document';

  return (
    <section className="sec" aria-labelledby="case-documents">
      <SectionHead
        id="case-documents"
        title={wholeSet ? 'Word documents' : 'Word document'}
        action={
          canGenerate ? (
            <Hint
              text={why}
              disabled={!why}
              onActivate={missing ? () => api.ui.goToIssue(gaps[0]) : undefined}
            >
              <button
                type="button"
                className="link"
                disabled={generate.pending || Boolean(why)}
                onClick={() => void (wholeSet ? runSet() : run())}
              >
                {generateLabel}
              </button>
            </Hint>
          ) : undefined
        }
      />
      <ActionFeedback
        error={generate.error}
        status={generate.status}
        conflict={generate.conflict}
        onReload={() => void api.reload()}
      />
      {polling ? (
        <p className="muted" role="status">
          Making the Word {wholeSet ? 'documents' : 'document'}…
        </p>
      ) : null}
      {canGenerate && families.size && !wholeSet ? (
        <div className="form">
          <Field label="Generate as">
            <Dropdown
              value={familyId}
              onChange={(value) => {
                setFamilyId(value);
                requestId.current = '';
              }}
              options={[
                { value: '', label: 'A new document' },
                ...[...families.keys()].map((id) => ({
                  value: id,
                  label: `New version of ${familyTitle(id)}`,
                })),
              ]}
            />
          </Field>
        </div>
      ) : null}
      {families.size ? (
        [...families.entries()].map(([id, list]) => (
          <Family
            key={id}
            title={families.size > 1 || wholeSet ? familyTitle(id) : ''}
            list={list}
            records={records}
            api={api}
          />
        ))
      ) : (
        <Empty>No Word document yet</Empty>
      )}
    </section>
  );
}

/** "2 Word documents ready" for the status line, and what went wrong, by document. */
export function setSummary(documents: SetResult[]) {
  const made = documents.filter((d) => d.status === 'Ready').length;
  const failed = documents.filter((d) => d.status === 'Failed');
  return {
    done: made
      ? `${made} Word ${made === 1 ? 'document' : 'documents'} ready`
      : documents.some((d) => d.status === 'Up to date')
        ? 'Word documents are up to date'
        : '',
    failed: failed.map((d) => `${d.name}: ${d.failure ?? 'could not be made'}`).join('; '),
  };
}

/** One document's versions: a table, then the latest version's details. */
function Family({
  title,
  list,
  records,
  api,
}: {
  title: string;
  list: DocumentGeneration[];
  records: GenerationRecord[];
  api: CaseApi;
}) {
  const { data } = useWorkspace();
  const [open, setOpen] = useState<{ id: string; mode: 'review' | 'execution' } | null>(null);
  if (!data) return null;
  const name = (id: string) => data.users.find((u) => u.id === id)?.name || id;
  const caps = data.actor.capabilities;
  const newestFirst = [...list].reverse();
  const numberOf = (generation: DocumentGeneration) => list.indexOf(generation) + 1;
  const opened = open ? list.find((g) => g.id === open.id) : undefined;
  const latest = newestFirst[0];
  return (
    <div className="case-family" aria-label={title || undefined}>
      {title ? <h3 className="case-family-title">{title}</h3> : null}
      <table className="t version-table">
        <thead>
          <tr>
            <th>Version</th>
            <th>Made</th>
            <th>Review</th>
            <th>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {newestFirst.map((generation) => {
            const number = numberOf(generation);
            const own = records.filter((r) => r.generationId === generation.id);
            const lastReview = own.filter((r) => r.kind === 'review').at(-1);
            const ready = generation.status === 'Ready';
            const canReview =
              ready && caps.includes('review_pack') && data.actor.id !== generation.createdBy;
            // Matches the server: any of these may record a signed copy.
            const canRecord =
              ready &&
              caps.some((cap) =>
                ['generate_documents', 'prepare_job', 'review_pack'].includes(cap),
              );
            const items = [
              ...(canReview
                ? [
                    {
                      label: `Review version ${number}`,
                      onSelect: () => setOpen({ id: generation.id, mode: 'review' }),
                    },
                  ]
                : []),
              ...(canRecord
                ? [
                    {
                      label: 'Record signed copy',
                      onSelect: () => setOpen({ id: generation.id, mode: 'execution' }),
                    },
                  ]
                : []),
            ];
            return (
              <tr key={generation.id}>
                <td>
                  {ready ? (
                    <Hint text="Download the Word file">
                      <a
                        className="version-download"
                        href={`/api/document-generations/${generation.id}/download`}
                        download
                      >
                        Version {number}
                      </a>
                    </Hint>
                  ) : (
                    `Version ${number}`
                  )}
                </td>
                <td>{formatDay(generation.createdAt)}</td>
                <td className={generation.status === 'Failed' ? 'danger' : undefined}>
                  {generation.status === 'Failed'
                    ? 'Failed'
                    : generation.status === 'Pending'
                      ? 'Being made'
                      : lastReview?.kind === 'review'
                        ? `${lastReview.decision === 'Approved' ? 'Approved' : 'Returned'} by ${name(lastReview.actorId)}`
                        : 'Not reviewed'}
                </td>
                <td className="ctl">
                  {items.length ? <RowMenu name={`version ${number}`} items={items} /> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {latest.failure ? <Message kind="failure">{latest.failure}</Message> : null}
      <VersionDetails
        generation={latest}
        number={numberOf(latest)}
        records={records.filter((r) => r.generationId === latest.id)}
        clauses={api.model.data}
      />
      {opened && open?.mode === 'review' ? (
        <ReviewVersion
          generation={opened}
          number={numberOf(opened)}
          onClose={() => setOpen(null)}
          onChanged={api.reload}
        />
      ) : null}
      {opened && open?.mode === 'execution' ? (
        <RecordSignedCopy
          generation={opened}
          number={numberOf(opened)}
          companyId={api.detail.case.companyId}
          onClose={() => setOpen(null)}
          onChanged={api.reload}
        />
      ) : null}
    </div>
  );
}

/** Version facts in words; the identifiers behind them sit under Technical details. */
function VersionDetails({
  generation,
  number,
  records,
  clauses,
}: {
  generation: DocumentGeneration;
  number: number;
  records: GenerationRecord[];
  clauses: ClausesResponse | null;
}) {
  const { data } = useWorkspace();
  const [detail, setDetail] = useState<DocumentGeneration | null>(null);
  if (!data) return null;
  const name = (id: string) => data.users.find((u) => u.id === id)?.name || id;
  const people = [
    ...(generation.snapshot?.directors ?? []),
    ...(generation.snapshot?.members ?? []),
    ...(generation.snapshot?.companyPeople ?? []),
    ...(generation.snapshot?.proposedPeople ?? []),
  ];
  const personName = (id: string) => people.find((p) => p.id === id)?.name || 'Signer';
  const wording = generation.clauseVersionIds.map((versionId, index) => {
    const known = clauses?.available.clauses.find((c) => c.clauseVersionId === versionId);
    if (known) return `${known.name}, version ${known.version}`;
    const key = generation.clauses?.[index]?.key;
    return clauses?.form?.clauses.find((c) => c.key === key)?.clauseName || 'Wording';
  });
  const layout = clauses?.available.assemblies.find(
    (a) => a.assemblyVersionId === generation.assemblyVersionId,
  );
  const outputType = clauses?.outputTypes.find((t) => t.id === generation.outputTypeId);
  const signers = (generation.executionRequirements ?? []).map((r) => personName(r.personId));
  const facts: Fact[] = [
    { label: 'Wording', value: wording.join('; ') || 'None', wrap: true },
    {
      label: 'Layout',
      value: layout ? `${layout.name}, version ${layout.version}` : outputType?.name || '',
      wrap: true,
    },
  ];
  const more: Fact[] = [
    { label: 'Answers as at', value: formatDate(generation.createdAt) },
    { label: 'Made by', value: name(generation.createdBy) },
    { label: 'Records as at', value: formatDay(generation.snapshot?.asAt) },
    ...(signers.length ? [{ label: 'Signers', value: joinNames(signers) }] : []),
  ];
  const history: (Fact | null)[] = records.map((record) =>
    record.kind === 'review'
      ? {
          label: record.decision === 'Approved' ? 'Approved' : 'Returned',
          value: `${name(record.actorId)}, ${formatDay(record.at)}${record.reason ? `: ${record.reason}` : ''}`,
        }
      : record.kind === 'execution'
        ? {
            label: 'Signed',
            value: `${personName(record.signerPersonId)} (${record.signerRole ? SIGNER_ROLE_LABELS[record.signerRole] : record.capacity}), ${formatDay(record.signedDate)}`,
          }
        : null,
  );
  const technical: Fact[] = [
    { label: 'Fingerprint', value: generation.sha256 ? generation.sha256.slice(0, 12) : '' },
    { label: 'Selection', value: `Revision ${generation.selectionRevision}` },
    { label: 'Document type', value: outputType?.name || 'Document' },
    { label: 'Layout version', value: generation.assemblyVersionId },
    ...generation.clauseVersionIds.map((id, index) => ({
      label: `Wording version ${index + 1}`,
      value: id,
    })),
  ];
  // One column, so no second column line runs beside the version table's own (Grouping 6).
  return (
    <Disclosure
      summary={`Version ${number} details`}
      onToggle={(isOpen) => {
        if (isOpen && !detail)
          void getJson<DocumentGeneration | { generation: DocumentGeneration }>(
            `/api/document-generations/${generation.id}`,
          )
            .then((value) =>
              setDetail('generation' in value ? value.generation : (value as DocumentGeneration)),
            )
            .catch(() => undefined);
      }}
    >
      <div className="version-details">
        {detail?.resolved?.containsSamples ? (
          <Message kind="blocker">Contains labelled sample values</Message>
        ) : null}
        <Facts columns={1} items={facts} />
        <Facts columns={1} items={more} />
        {history.some(Boolean) ? (
          <Facts columns={1} items={history.filter((f): f is Fact => f !== null)} />
        ) : null}
        <Disclosure summary="Technical details">
          <Facts columns={1} items={technical} />
        </Disclosure>
      </div>
    </Disclosure>
  );
}

const joinNames = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

function ReviewVersion({
  generation,
  number,
  onClose,
  onChanged,
}: {
  generation: DocumentGeneration;
  number: number;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const action = useAction();
  const formId = `review-version-${useId()}`;
  const [decision, setDecision] = useState<'Approved' | 'Returned'>('Approved');
  const [reason, setReason] = useState('');
  const blocked = decision === 'Returned' && !reason.trim();
  return (
    <Drawer
      title={`Review version ${number}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <Hint text="Enter a reason first" disabled={!blocked}>
            <button className="primary" form={formId} disabled={action.pending || blocked}>
              {decision === 'Approved' ? `Approve version ${number}` : `Return version ${number}`}
            </button>
          </Hint>
        </>
      }
    >
      <form
        id={formId}
        className="form"
        data-dirty={reason ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          const ok = await action.run(() =>
            postJson(`/api/document-generations/${generation.id}`, {
              requestId: newRequestId(),
              action: 'review',
              decision,
              reason: reason.trim(),
            }),
          );
          if (ok) {
            onClose();
            await onChanged();
          }
        }}
      >
        <ActionFeedback error={action.error} status="" />
        <fieldset className="choices">
          <legend>Decision</legend>
          <label className="check">
            <input
              type="radio"
              name={'decision-' + generation.id}
              checked={decision === 'Approved'}
              onChange={() => setDecision('Approved')}
            />
            <span>Approve</span>
          </label>
          <label className="check">
            <input
              type="radio"
              name={'decision-' + generation.id}
              checked={decision === 'Returned'}
              onChange={() => setDecision('Returned')}
            />
            <span>Return for changes</span>
          </label>
        </fieldset>
        <Field label={decision === 'Returned' ? 'Reason' : 'Note'}>
          <textarea
            value={reason}
            required={decision === 'Returned'}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
      </form>
    </Drawer>
  );
}

function RecordSignedCopy({
  generation,
  number,
  companyId,
  onClose,
  onChanged,
}: {
  generation: DocumentGeneration;
  number: number;
  companyId: string;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const { data } = useWorkspace();
  const action = useAction();
  const formId = `signed-copy-${useId()}`;
  const [signer, setSigner] = useState('');
  const [capacity, setCapacity] = useState('');
  const [signedDate, setSignedDate] = useState('');
  const [evidenceId, setEvidenceId] = useState('');
  if (!data) return null;
  const people = [
    ...(generation.snapshot?.directors ?? []),
    ...(generation.snapshot?.members ?? []),
    ...(generation.snapshot?.companyPeople ?? []),
  ];
  const personName = (id: string) => people.find((p) => p.id === id)?.name || 'Signer';
  const requirements = generation.executionRequirements ?? [];
  const selectedSigner = requirements.find((r) => `${r.role}:${r.personId}` === signer);
  // A signed copy is an uploaded file of this company: never a generated Word file (the server
  // refuses this version's own draft, and other resolutions' drafts are not its signed copy).
  const evidence = data.documents
    .filter((d) => d.companyId === companyId && !d.generationId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const dirty = Boolean(signer || capacity || signedDate || evidenceId);
  return (
    <Drawer
      title={`Record signed copy of version ${number}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" form={formId} disabled={action.pending}>
            Record signed copy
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
          const ok = await action.run(() =>
            postJson(`/api/document-generations/${generation.id}`, {
              requestId: newRequestId(),
              action: 'record_execution',
              signerPersonId: selectedSigner?.personId,
              signerRole: selectedSigner?.role,
              capacity: capacity.trim(),
              signedDate,
              evidenceId,
            }),
          );
          if (ok) {
            onClose();
            await onChanged();
          }
        }}
      >
        <ActionFeedback error={action.error} status="" />
        <Field label="Signer">
          <Dropdown
            name="signer"
            required
            placeholder="Choose a signer"
            value={signer}
            options={requirements.map(({ personId, role }) => ({
              value: `${role}:${personId}`,
              label: `${personName(personId)}, ${SIGNER_ROLE_LABELS[role]}`,
            }))}
            onChange={(value) => {
              setSigner(value);
              const selected = requirements.find((r) => `${r.role}:${r.personId}` === value);
              setCapacity(selected ? SIGNER_ROLE_LABELS[selected.role] : '');
            }}
          />
        </Field>
        <Field label="Capacity">
          <input required value={capacity} onChange={(event) => setCapacity(event.target.value)} />
        </Field>
        <Field label="Signed on">
          <input
            type="date"
            required
            value={signedDate}
            onChange={(event) => setSignedDate(event.target.value)}
          />
        </Field>
        <Field label="Signed copy">
          <Dropdown
            name="evidenceId"
            required
            placeholder={evidence.length ? 'Choose a document' : 'Upload the signed copy first'}
            value={evidenceId}
            options={evidence.map((doc) => ({ value: doc.id, label: doc.title }))}
            onChange={setEvidenceId}
          />
        </Field>
      </form>
    </Drawer>
  );
}
