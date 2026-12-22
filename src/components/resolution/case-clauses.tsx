'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CLAUSE_CATEGORIES, type ClauseEntry, type OutputType } from '@/domain/resolution/model';
import {
  CutText,
  Disclosure,
  Dropdown,
  Empty,
  Field,
  ListFilter,
  Message,
  SectionHead,
  LoadLine,
  Hint,
  Icon,
} from '@/components/ui';
import { startingLayout, startingType } from '@/domain/resolution/layouts';
import {
  newestPerClause,
  plainIssue,
  type AvailableClause,
  type ClausesResponse,
  type DocumentSetItem,
} from './api';
import type { CaseApi } from './case-workspace';
import { ActionFeedback, useAction } from './use-action';

type Entry = { key?: string; clauseId: string; clauseVersionId: string };

export function CaseClauses({ api }: { api: CaseApi }) {
  const load = api.model;
  if (!load.data)
    return (
      <LoadLine
        loading={load.loading}
        error={load.error}
        reload={() => void load.reload()}
        label="wording"
      />
    );
  return (
    // Not keyed on the selection revision: remounting after each move/add/remove would drop
    // keyboard focus to <body> and lose the live-region announcement.
    <ClauseSelection
      api={api}
      model={load.data}
      outputTypes={[...load.data.outputTypes].sort((a, b) => a.order - b.order)}
    />
  );
}

function ClauseSelection({
  api,
  model,
  outputTypes,
}: {
  api: CaseApi;
  model: ClausesResponse;
  outputTypes: OutputType[];
}) {
  const item = api.detail.case;
  // The saved case moves on with each change; the lists beside it follow a moment later.
  const selection = item.selection;
  const action = useAction();
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const closePicker = () => {
    setAdding(false);
    setSearch('');
    api.ui.setCandidateVersionId(null);
  };
  const firstType = () =>
    startingType(
      model.available.assemblies,
      outputTypes.map((t) => t.id),
      item.kind,
    ) ||
    outputTypes[0]?.id ||
    '';
  const [outputTypeId, setOutputTypeId] = useState(() => selection?.outputTypeId || firstType());
  const firstAssembly = (typeId: string) =>
    startingLayout(
      model.available.assemblies.filter((a) => a.outputTypeId === typeId),
      item.kind,
    )?.assemblyVersionId || '';
  const [assemblyVersionId, setAssemblyVersionId] = useState(
    selection?.assemblyVersionId || firstAssembly(outputTypeId),
  );
  // Re-initialise the type and assembly pickers when the saved selection changes.
  const revision = selection?.revision ?? 0;
  const [seenRevision, setSeenRevision] = useState(revision);
  if (seenRevision !== revision) {
    setSeenRevision(revision);
    const typeId = selection?.outputTypeId || firstType();
    setOutputTypeId(typeId);
    setAssemblyVersionId(selection?.assemblyVersionId || firstAssembly(typeId));
  }
  const [announce, setAnnounce] = useState('');
  const dragFrom = useRef<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  /** Control to refocus once the saved selection re-renders (rows are keyed by clause key). */
  const focusAfter = useRef<{ key?: string; control: 'up' | 'down' | 'heading' } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const editable = api.canEdit;
  const busy = action.pending;

  useEffect(() => {
    const target = focusAfter.current;
    const root = listRef.current;
    if (!target || !root) return;
    focusAfter.current = null;
    const heading = root.querySelector<HTMLElement>('#selected-clauses');
    if (target.control === 'heading' || !target.key) return heading?.focus();
    const row = [...root.querySelectorAll<HTMLElement>('[data-clause-key]')].find(
      (el) => el.dataset.clauseKey === target.key,
    );
    const button = (control: string) =>
      row?.querySelector<HTMLButtonElement>(`button[data-control="${control}"]:not(:disabled)`);
    (button(target.control) ?? button(target.control === 'up' ? 'down' : 'up') ?? heading)?.focus();
  }, [revision]);

  // Clause edits always apply to the saved output type and assembly; only "Apply" sends the
  // locally edited values.
  const savedTypeId = selection?.outputTypeId || outputTypeId;
  const assemblies = model.available.assemblies.filter((a) => a.outputTypeId === outputTypeId);
  const library = newestPerClause(model.available.clauses).filter(
    (c) => !savedTypeId || c.outputTypeIds.includes(savedTypeId),
  );
  const entries = selection?.clauses ?? [];
  const info = (entry: ClauseEntry) => {
    const exact = model.available.clauses.find((c) => c.clauseVersionId === entry.clauseVersionId);
    const any = model.available.clauses.find((c) => c.clauseId === entry.clauseId);
    const newer = model.available.newerVersions.find((n) => n.key === entry.key);
    return {
      name:
        model.form?.clauses.find((c) => c.key === entry.key)?.clauseName ||
        exact?.name ||
        any?.name ||
        'Wording',
      category: exact?.category || any?.category || '',
      version: exact?.version || newer?.pinnedVersion || 0,
    };
  };

  async function save(clauses: Entry[], message: string, applyEdited = false) {
    const useEdited = applyEdited || !selection;
    const result = await action.run(
      () =>
        api.saveClauses({
          action: 'set_selection',
          outputTypeId: useEdited ? outputTypeId : selection.outputTypeId,
          assemblyVersionId: useEdited ? assemblyVersionId : selection.assemblyVersionId,
          clauses: clauses.map((entry) => ({
            ...(entry.key ? { key: entry.key } : {}),
            clauseId: entry.clauseId,
            clauseVersionId: entry.clauseVersionId,
          })),
        }),
      message,
    );
    if (result) setAnnounce(message);
    return result;
  }

  async function move(index: number, to: number, control?: 'up' | 'down') {
    if (busy || to < 0 || to >= entries.length || to === index) return;
    const next = [...entries];
    const [entry] = next.splice(index, 1);
    next.splice(to, 0, entry);
    if (control) focusAfter.current = { key: entry.key, control };
    if (!(await save(next, `Moved ${info(entry).name} to position ${to + 1}`)))
      focusAfter.current = null;
  }

  function add(clause: AvailableClause) {
    if (busy) return;
    void save(
      [...entries, { clauseId: clause.clauseId, clauseVersionId: clause.clauseVersionId }],
      `Added ${clause.name}`,
    );
  }

  async function remove(entry: ClauseEntry) {
    if (busy) return;
    const rest = entries.filter((e) => e.key !== entry.key);
    const name = info(entry).name;
    // The removed row's controls disappear; move focus to the list heading.
    focusAfter.current = { control: 'heading' };
    if (!(await save(rest, `Removed ${name}`))) focusAfter.current = null;
  }

  const grouped = useMemo(() => {
    const term = search.trim().toLowerCase();
    const matches = library.filter(
      (c) => !term || `${c.name} ${c.description} ${c.category}`.toLowerCase().includes(term),
    );
    return CLAUSE_CATEGORIES.map((category) => ({
      category,
      clauses: matches
        .filter((c) => c.category === category)
        .sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name)),
    })).filter((group) => group.clauses.length);
  }, [library, search]);

  const chosenAssembly = assemblies.find((a) => a.assemblyVersionId === assemblyVersionId);
  const typeChanged =
    selection &&
    (outputTypeId !== selection.outputTypeId || assemblyVersionId !== selection.assemblyVersionId);

  const layoutChoice = (
    <div className="form layout-selection">
      <Field label="Document type">
        <Dropdown
          value={outputTypeId}
          disabled={!editable || action.pending}
          placeholder="Choose a document type"
          options={outputTypes.map((type) => ({ value: type.id, label: type.name }))}
          onChange={(value) => {
            setOutputTypeId(value);
            setAssemblyVersionId(firstAssembly(value));
          }}
        />
      </Field>
      <Field label="Layout">
        <Dropdown
          value={assemblyVersionId}
          disabled={!editable || action.pending}
          placeholder={assemblies.length ? 'Choose a layout' : 'No layout for this document type'}
          options={assemblies.map((a) => ({
            value: a.assemblyVersionId,
            label: `${a.name}, version ${a.version}`,
          }))}
          onChange={setAssemblyVersionId}
        />
      </Field>
      {typeChanged || (editable && !selection) ? (
        <div className="btnrow">
          {editable && (!selection || typeChanged) ? (
            <button
              type="button"
              disabled={!outputTypeId || !assemblyVersionId || action.pending}
              onClick={() => {
                // The button goes away once applied; continue at the paragraph list.
                focusAfter.current = { control: 'heading' };
                const saved = selection
                  ? save(
                      entries,
                      'Document type and layout changed. Each item now uses its matching wording.',
                      true,
                    )
                  : // An empty first selection starts from the assembly's starter clauses (server rule).
                    save([], `Started from ${chosenAssembly?.name || 'the layout'}`);
                void saved.then((ok) => {
                  if (!ok) focusAfter.current = null;
                });
              }}
            >
              {selection ? 'Apply document type and layout' : 'Use this layout'}
            </button>
          ) : null}
          {typeChanged ? (
            <button
              type="button"
              onClick={() => {
                setOutputTypeId(selection!.outputTypeId);
                setAssemblyVersionId(selection!.assemblyVersionId);
              }}
            >
              Keep current
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  return (
    <section aria-label="Wording">
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
      <ActionFeedback
        error={action.error}
        status=""
        conflict={action.conflict}
        onReload={() => void api.reload()}
      />
      {model.documentSet && model.documentSet.length > 1 ? (
        <DocumentSet api={api} items={model.documentSet} editable={editable} />
      ) : null}
      {model.form?.conflicts.length ? (
        <div className="case-finish-lines">
          {model.form.conflicts.map((issue, i) => (
            <Message kind="blocker" key={i} role="alert">
              {plainIssue(issue)}
            </Message>
          ))}
        </div>
      ) : null}
      {adding ? (
        <div className="clause-library-panel">
          <SectionHead
            title="Add wording"
            action={
              <button type="button" className="link" onClick={closePicker}>
                Done
              </button>
            }
          />
          {library.length > 10 ? (
            <ListFilter search={search} onSearch={setSearch} placeholder="Search wording" />
          ) : null}
          {grouped.length ? (
            <ul className="library-list">
              {grouped.flatMap((group) =>
                group.clauses.map((c) => {
                  const added = entries.some((e) => e.clauseId === c.clauseId);
                  const tryOut = () => {
                    if (!added) api.ui.setCandidateVersionId(c.clauseVersionId);
                  };
                  const stopTrying = () => api.ui.setCandidateVersionId(null);
                  return (
                    <li
                      key={c.clauseId}
                      onMouseEnter={tryOut}
                      onMouseLeave={stopTrying}
                      onFocus={tryOut}
                      onBlur={stopTrying}
                    >
                      <span className="clause-name" title={c.description || c.name}>
                        {c.name}
                      </span>
                      <span className="muted">{group.category}</span>
                      {/* aria-disabled keeps focus on the button once it reads "Added". */}
                      <button
                        type="button"
                        aria-disabled={added || entries.length >= 40 || busy || undefined}
                        aria-label={added ? `${c.name} added` : `Add ${c.name}`}
                        onClick={() => {
                          if (!added && entries.length < 40) {
                            stopTrying();
                            add(c);
                          }
                        }}
                      >
                        {added ? 'Added' : 'Add'}
                      </button>
                    </li>
                  );
                }),
              )}
            </ul>
          ) : (
            <Empty>
              {library.length ? 'No matching wording' : 'No wording for this document type yet'}
            </Empty>
          )}
        </div>
      ) : (
        <>
          {!selection ? null : (
            // Not inert while pending: that would blur the pressed control. Handlers ignore input
            // while a save is in flight instead.
            <div className="clause-picker" ref={listRef} aria-busy={busy}>
              <div className="clause-selected">
                <h3 id="selected-clauses" className="sr-only" tabIndex={-1}>
                  Wording in this resolution
                </h3>
                {typeChanged ? <Message>New document type and layout not applied</Message> : null}
                {entries.length ? (
                  <ol className="selected-clause-list" aria-labelledby="selected-clauses">
                    {entries.map((entry, index) => {
                      const meta = info(entry);
                      const newer = model.available.newerVersions.find((n) => n.key === entry.key);
                      return (
                        <li
                          key={entry.key}
                          data-clause-key={entry.key}
                          draggable={editable && !busy}
                          className={dragOver === index ? 'drag-over' : undefined}
                          onMouseEnter={() => api.ui.setHighlightClause(entry.key)}
                          onMouseLeave={() => api.ui.setHighlightClause(null)}
                          onDragStart={(event) => {
                            dragFrom.current = index;
                            event.dataTransfer.effectAllowed = 'move';
                            event.dataTransfer.setData('text/plain', String(index));
                          }}
                          onDragOver={(event) => {
                            if (dragFrom.current === null) return;
                            event.preventDefault();
                            setDragOver(index);
                          }}
                          onDragLeave={() => setDragOver(null)}
                          onDragEnd={() => {
                            dragFrom.current = null;
                            setDragOver(null);
                          }}
                          onDrop={(event) => {
                            event.preventDefault();
                            const from = dragFrom.current;
                            dragFrom.current = null;
                            setDragOver(null);
                            if (from !== null) void move(from, index);
                          }}
                        >
                          <div className="selected-clause-row">
                            <span className="clause-index" aria-hidden="true">
                              {index + 1}
                            </span>
                            <div className="clause-meta">
                              <span className="clause-name" title={meta.name}>
                                {meta.name}
                              </span>
                              {meta.version ? (
                                <span className="muted">Version {meta.version}</span>
                              ) : null}
                              {newer && editable ? (
                                <div className="newer-version">
                                  {newer.hasWording ? null : (
                                    <span className="muted">
                                      Version {newer.newerVersion} has no wording for this type
                                    </span>
                                  )}
                                  {newer.hasWording ? (
                                    <button
                                      type="button"
                                      className="link"
                                      onClick={async () => {
                                        const message = `${meta.name} now uses v${newer.newerVersion}`;
                                        const ok = await action.run(
                                          () =>
                                            api.saveClauses({
                                              action: 'accept_version',
                                              key: entry.key,
                                              clauseVersionId: newer.newerVersionId,
                                            }),
                                          message,
                                        );
                                        if (ok) setAnnounce(message);
                                      }}
                                    >
                                      Use version {newer.newerVersion}
                                    </button>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                            {editable ? (
                              <div className="reorder-controls">
                                <Hint text={index === 0 ? 'Already first' : 'Move up'}>
                                  <button
                                    type="button"
                                    className="quiet icon compact"
                                    aria-label={`Move ${meta.name} up`}
                                    data-control="up"
                                    disabled={index === 0}
                                    aria-disabled={busy || undefined}
                                    onClick={() => void move(index, index - 1, 'up')}
                                  >
                                    <Icon kind="arrow-up" />
                                  </button>
                                </Hint>
                                <Hint
                                  text={index === entries.length - 1 ? 'Already last' : 'Move down'}
                                >
                                  <button
                                    type="button"
                                    className="quiet icon compact"
                                    aria-label={`Move ${meta.name} down`}
                                    data-control="down"
                                    disabled={index === entries.length - 1}
                                    aria-disabled={busy || undefined}
                                    onClick={() => void move(index, index + 1, 'down')}
                                  >
                                    <Icon kind="arrow-down" />
                                  </button>
                                </Hint>
                                <Hint text="Remove">
                                  <button
                                    type="button"
                                    className="quiet icon compact"
                                    aria-label={`Remove ${meta.name}`}
                                    aria-disabled={busy || undefined}
                                    onClick={() => void remove(entry)}
                                  >
                                    <Icon kind="close" />
                                  </button>
                                </Hint>
                              </div>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <Empty>No wording yet</Empty>
                )}
              </div>
              {editable ? (
                <div className="case-add-wording">
                  <button type="button" className="link" onClick={() => setAdding(true)}>
                    Add wording
                  </button>
                </div>
              ) : null}
            </div>
          )}
          {selection ? (
            <Disclosure
              className="case-layout-choice"
              summary="Document type and layout"
              open={typeChanged || undefined}
            >
              {layoutChoice}
            </Disclosure>
          ) : (
            layoutChoice
          )}
        </>
      )}
    </section>
  );
}

/** Moves the case on to another document of its set, with the answers so far saved first. */
export async function prepareDocument(api: CaseApi, assemblyVersionId: string) {
  await api.flush();
  return api.saveClauses({ action: 'switch_document', assemblyVersionId });
}

const SET_STATUS: Record<string, string> = {
  Ready: 'Made',
  Pending: 'Being made',
  Failed: 'Failed',
};

/**
 * The documents a director-change case prepares. The case holds one document's wording at a
 * time; shared answers and signers carry over, and each document generates its own Word file.
 */
function DocumentSet({
  api,
  items,
  editable,
}: {
  api: CaseApi;
  items: DocumentSetItem[];
  editable: boolean;
}) {
  const action = useAction();
  return (
    <section className="document-set" aria-labelledby="document-set-heading">
      <SectionHead id="document-set-heading" title="Documents for this case" />
      <ActionFeedback
        error={action.error}
        status={action.status}
        conflict={action.conflict}
        onReload={() => void api.reload()}
      />
      <div>
        <table className="t document-set-table">
          <caption className="sr-only">Documents for this case</caption>
          <thead>
            <tr>
              <th>Document</th>
              <th>Status</th>
              <th className="col-action">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((doc) => (
              <tr key={doc.assemblyVersionId} aria-current={doc.current || undefined}>
                <td>
                  {doc.shortName === doc.name ? (
                    <CutText text={doc.name} />
                  ) : (
                    <Hint text={doc.name} block>
                      <span className="cut">{doc.shortName}</span>
                    </Hint>
                  )}
                </td>
                <td>
                  {doc.current
                    ? 'Preparing now'
                    : doc.latest
                      ? (SET_STATUS[doc.latest.status] ?? doc.latest.status)
                      : doc.missing
                        ? 'Needs answers'
                        : 'Ready to generate'}
                </td>
                <td className="ctl">
                  {editable && !doc.current ? (
                    <button
                      type="button"
                      className="compact"
                      disabled={action.pending}
                      onClick={async () => {
                        await action.run(
                          () => prepareDocument(api, doc.assemblyVersionId),
                          `Now preparing ${doc.shortName}`,
                        );
                      }}
                    >
                      Prepare
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
