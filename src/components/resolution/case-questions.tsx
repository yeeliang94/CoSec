'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildForm, isResolutionDate, signersOf, type CaseInput } from '@/domain/resolution/form';
import type { AnswerValue, Answers, SignerSelection } from '@/domain/resolution/model';
import type { Draft } from './document-state';
import {
  ApiError,
  issueFields,
  plainIssue,
  type FormField,
  type FormModel,
  type Issue,
  type IssueField,
} from './api';
import type { CaseApi } from './case-workspace';
import { useCaseAutosave } from './use-case-autosave';
import { currentDate, formatDate } from '@/components/workspace';
import { Disclosure, Empty, Message, SectionHead, LoadLine } from '@/components/ui';
import { datesBeforeAppointment, shortDateLabel } from '@/domain/resolution/director-change';
import { PerRowTable, Question, SignerList } from './case-question';

type QuestionStep = 'answers' | 'signers' | 'all';

export function CaseQuestions({ api, step }: { api: CaseApi; step: QuestionStep }) {
  const load = api.model;
  if (!load.data)
    return (
      <LoadLine
        loading={load.loading}
        error={load.error}
        reload={() => void load.reload()}
        label="questions"
      />
    );
  if (!load.data.selection || !load.data.form || !load.data.formInput)
    return (
      <Empty
        action={
          <button type="button" className="link" onClick={() => api.ui.goToWording()}>
            Go to Wording
          </button>
        }
      >
        Choose a layout first
      </Empty>
    );
  return (
    // Not keyed on the selection revision: remounting would drop keyboard focus to <body>.
    // QuestionForm re-initialises its draft itself when the revision changes.
    <QuestionForm
      api={api}
      step={step}
      initialForm={load.data.form}
      formInput={load.data.formInput}
      selectionRevision={load.data.selection.revision}
    />
  );
}

/** Moves answers still holding the previous Details date to the new one. */
export function refreshCopiedDate(
  draft: Draft,
  form: FormModel,
  previous: string | null,
  next: string | null,
) {
  let prefilled = false;
  let changed = false;
  const refresh = (fields: FormField[], answers: Answers) => {
    const updated = { ...answers };
    for (const field of fields) {
      if (field.readOnly || !isResolutionDate(field)) continue;
      // An earlier copy is saved like any answer, so a saved value equal to the old date still follows.
      const saved = field.value;
      if (saved !== null && saved !== undefined && saved !== '' && saved !== previous) continue;
      const current = answers[field.id];
      if (current !== null && current !== undefined && current !== '' && current !== previous)
        continue;
      if ((current ?? null) !== (next ?? null)) changed = true;
      updated[field.id] = next;
      if (next) prefilled = true;
    }
    return updated;
  };
  return {
    draft: {
      ...draft,
      shared: refresh(form.shared, draft.shared),
      clauses: Object.fromEntries(
        form.clauses.map((clause) => [
          clause.key,
          refresh(clause.fields, draft.clauses[clause.key] ?? {}),
        ]),
      ),
    } as Draft,
    prefilled,
    changed,
  };
}

function initial(form: FormModel, signers: SignerSelection, resolutionDate: string | null) {
  let prefilled = false;
  const collect = (fields: FormField[]) =>
    Object.fromEntries(
      fields
        .filter((f) => !f.readOnly)
        .map((f) => {
          const value = f.value ?? null;
          if ((value === null || value === '') && resolutionDate && isResolutionDate(f)) {
            prefilled = true;
            return [f.id, resolutionDate];
          }
          return [f.id, value];
        }),
    ) as Answers;
  const draft: Draft = {
    shared: collect(form.shared),
    clauses: Object.fromEntries(form.clauses.map((c) => [c.key, collect(c.fields)])),
    signers: {
      directors: [...(signers.directors ?? [])],
      members: [...(signers.members ?? [])],
      certifiers: [...(signers.certifiers ?? [])],
      subject: [...(signers.subject ?? [])],
    },
  };
  return { draft, prefilled };
}

/** `fresh` with the unsaved answers from `draft` for the fields `fresh` still has. */
export function carryOver(fresh: Draft, draft: Draft): Draft {
  const keep = (next: Answers, old: Answers | undefined) =>
    Object.fromEntries(
      Object.entries(next).map(([id, value]) => [id, old && id in old ? old[id] : value]),
    ) as Answers;
  return {
    shared: keep(fresh.shared, draft.shared),
    clauses: Object.fromEntries(
      Object.entries(fresh.clauses).map(([key, answers]) => [
        key,
        keep(answers, draft.clauses[key]),
      ]),
    ),
    signers: draft.signers,
  };
}

function chosenPeople(form: FormModel, draft: Draft) {
  const picks = (fields: FormField[], answers: Answers | undefined) =>
    fields
      .filter((f) => f.valueType === 'recordReference' || f.valueType === 'recordList')
      .flatMap((f): unknown[] => [answers?.[f.id]].flat())
      .filter((value): value is string => typeof value === 'string' && value !== '');
  return [
    ...picks(form.shared, draft.shared),
    ...form.clauses.flatMap((clause) => picks(clause.fields, draft.clauses[clause.key])),
  ];
}
const knownPeople = ({ ctx }: CaseInput) =>
  new Set(
    [
      ...ctx.directors,
      ...ctx.members,
      ...ctx.companyPeople,
      ...ctx.proposedPeople,
      ...(ctx.secretaries ?? []),
    ].map((p) => p.id),
  );

function QuestionForm({
  api,
  step,
  initialForm,
  formInput,
  selectionRevision,
}: {
  api: CaseApi;
  step: QuestionStep;
  initialForm: FormModel;
  formInput: CaseInput;
  selectionRevision: number;
}) {
  const item = api.detail.case;
  // A read-only case keeps its stored answers; only an editable one copies the date from step 1.
  const copiedDate = api.canEdit ? item.resolutionDate : null;
  const start = () => initial(initialForm, item.signers, copiedDate);
  const [draft, setDraft] = useState<Draft>(() => start().draft);
  // The preview follows the answers on screen, not the saved ones.
  const store = api.draft;
  useEffect(() => store.set(draft), [store, draft]);
  useEffect(() => () => store.set(null), [store]);
  const [dirty, setDirty] = useState(false);
  const [copied, setCopied] = useState(() => start().prefilled);
  // A date copied on opening goes out with the next save; it never starts one on its own,
  // so opening a resolution writes nothing and nobody has edited anything to lose by leaving.
  // A copy caused by a Details edit is different: it is unsaved work and saves like an answer.
  const [saveIssues, setSaveIssues] = useState<Issue[]>([]);
  // Counts edits so a save only clears `dirty` when nothing changed while it was in flight.
  const edits = useRef(0);
  const markDirty = () => {
    edits.current += 1;
    setDirty(true);
    setSaveIssues([]);
  };
  // Rebuild the questions while retaining unsaved answers to fields that are still asked.
  const [seenRevision, setSeenRevision] = useState(selectionRevision);
  if (seenRevision !== selectionRevision) {
    setSeenRevision(selectionRevision);
    const next = start();
    setDraft(dirty ? carryOver(next.draft, draft) : next.draft);
    setCopied(next.prefilled);
    setSaveIssues([]);
  }
  // Step 1's date changed: untouched copies follow it, and answers someone typed stay.
  const [seenDate, setSeenDate] = useState(copiedDate);
  if (seenDate !== copiedDate) {
    setSeenDate(copiedDate);
    const next = refreshCopiedDate(draft, initialForm, seenDate, copiedDate);
    if (next.changed) {
      setDraft(next.draft);
      markDirty();
    }
  }
  const formRef = useRef<HTMLFormElement>(null);
  const editable = api.canEdit;
  const setAnswer = (unit: string, fieldId: string, value: AnswerValue | Answers) => {
    markDirty();
    setDraft((current) =>
      unit === '@shared'
        ? { ...current, shared: { ...current.shared, [fieldId]: value as AnswerValue } }
        : {
            ...current,
            clauses: {
              ...current.clauses,
              [unit]: { ...current.clauses[unit], [fieldId]: value as AnswerValue },
            },
          },
    );
  };
  const form = useMemo(
    () => buildForm({ ...formInput, answers: draft, signers: draft.signers }),
    [formInput, draft],
  );
  const allFields = issueFields(form);
  // Automatic saves only show what the server refused; missing answers are listed in the preview.
  const issuesFor = (field: FormField, unit: string) =>
    saveIssues.filter(
      (issue) =>
        issue.fieldId === field.id &&
        (!issue.unit || issue.unit === unit || (unit === '@shared' && issue.unit === 'case')),
    );

  async function save() {
    setSaveIssues([]);
    const started = edits.current;
    await api
      .saveClauses({
        action: 'save_answers',
        selectionRevision,
        shared: draft.shared,
        clauses: draft.clauses,
        signers: draft.signers,
      })
      .catch((e: unknown) => {
        if (e instanceof ApiError) setSaveIssues(e.issues);
        throw e;
      });
    if (edits.current === started) {
      setDirty(false);
      setCopied(false);
    }
    // Someone added while answering is not in the loaded lists yet.
    if (chosenPeople(form, draft).some((personId) => !knownPeople(formInput).has(personId)))
      await api.model.reload();
  }
  useCaseAutosave({
    api,
    form: 'answers',
    // New wording brings new questions; answers wait until those are on screen.
    pending: dirty && selectionRevision === (item.selection?.revision ?? 0),
    // A date copied from Details shows as answered, so it is saved before anything relies on it.
    onFlush: copied,
    deps: [draft],
    save,
  });

  const held = (fields: FormField[]) => fields.filter((f) => f.active !== false);
  const fromRecord = (field: FormField, fields: FormField[]) =>
    Boolean(field.readOnly) &&
    !field.repeatScope &&
    !fields.some((other) => other.repeatScope === field.id);
  // Values worked out from another answer show in the document, not as a second question.
  const fromAnswer = (field: FormField) =>
    field.source?.kind === 'binding' && field.source.path.startsWith('selection.');
  const recordFields = [
    ...held(form.shared)
      .filter((f) => fromRecord(f, form.shared) && !fromAnswer(f))
      .map((field) => ({ field, unit: '@shared' })),
    ...form.clauses.flatMap((clause) =>
      held(clause.fields)
        .filter((f) => fromRecord(f, clause.fields) && !fromAnswer(f))
        .map((field) => ({ field, unit: clause.key })),
    ),
  ];
  const sharedAsked = form.shared.filter((f) => !fromRecord(f, form.shared));
  const clausesAsked = form.clauses
    .map((clause, index) => ({
      clause,
      index,
      fields: clause.fields.filter((f) => !fromRecord(f, clause.fields)),
    }))
    .filter(({ fields }) => held(fields).length);
  const nothingAsked = !held(sharedAsked).length && !clausesAsked.length;
  const missingRecordValue = recordFields.some(
    ({ field }) => field.value === null || field.value === undefined || field.value === '',
  );

  return (
    <form
      ref={formRef}
      className="question-form"
      noValidate
      data-dirty={dirty ? 'true' : 'false'}
      data-autosaved
      aria-label="Answers"
      onSubmit={(event) => event.preventDefault()}
      onFocusCapture={(event) => {
        const ids = (event.target as HTMLElement)
          .closest<HTMLElement>('[data-field-ids]')
          ?.dataset.fieldIds?.split(' ');
        if (ids)
          api.ui.setActiveFieldIds([
            ...ids,
            ...allFields
              .filter((f) => ids.includes(f.source?.path?.split('.')[1] ?? ''))
              .map((f) => f.id),
          ]);
      }}
      onBlurCapture={(event) => {
        if (!formRef.current?.contains(event.relatedTarget as Node | null))
          api.ui.setActiveFieldIds([]);
      }}
    >
      <fieldset className="plain-fieldset" disabled={!editable}>
        <div hidden={step === 'signers'}>
          {nothingAsked ? <Empty>Nothing to answer</Empty> : null}
          {held(sharedAsked).length ? (
            <section
              className="question-section"
              data-unit="@shared"
              aria-labelledby="shared-questions"
            >
              <SectionHead id="shared-questions" title="For the whole resolution" />
              <FieldGroup
                unit="@shared"
                fields={sharedAsked}
                values={draft.shared}
                onChange={setAnswer}
                issuesFor={(field) => issuesFor(field, '@shared')}
                fieldsForIssues={allFields}
              />
            </section>
          ) : null}
          {clausesAsked.map(({ clause, fields }) => (
            <section
              className="question-section"
              key={clause.key}
              data-unit={clause.key}
              aria-labelledby={`clause-${clause.key}`}
            >
              <SectionHead id={`clause-${clause.key}`} title={clause.clauseName} />
              <FieldGroup
                unit={clause.key}
                fields={fields}
                values={draft.clauses[clause.key] || {}}
                onChange={setAnswer}
                issuesFor={(field) => issuesFor(field, clause.key)}
                fieldsForIssues={allFields}
              />
            </section>
          ))}
          {recordFields.length ? (
            <Disclosure
              className="from-record"
              summary="From the company record"
              open={missingRecordValue || undefined}
            >
              <div className="question-grid">
                {recordFields.map(({ field, unit }) => (
                  <div
                    key={unit + field.id}
                    className="question"
                    data-unit={unit}
                    data-field-ids={field.id}
                  >
                    <Question
                      field={field}
                      value={field.value as AnswerValue}
                      onChange={() => {}}
                      issues={[]}
                    />
                  </div>
                ))}
              </div>
            </Disclosure>
          ) : null}
        </div>
        {form.signers.length ? (
          <section
            className="question-section"
            hidden={step === 'answers'}
            data-signers
            aria-label="Signers"
          >
            {step === 'all' ? <SectionHead title="Signers" /> : null}
            {form.signers.map((role) => (
              <SignerList
                key={role.role}
                role={role.role}
                label={role.label}
                pool={role.pool}
                value={signersOf(draft.signers, role.role)}
                companyId={item.companyId}
                asAt={item.resolutionDate ?? currentDate()}
                onChange={(ids) => {
                  markDirty();
                  setDraft((current) => ({
                    ...current,
                    signers: { ...current.signers, [role.role]: ids },
                  }));
                }}
              />
            ))}
          </section>
        ) : step === 'signers' ? (
          <Empty>No signers in this layout</Empty>
        ) : null}
      </fieldset>
    </form>
  );
}

/** Under its own field the label is already visible: "Choose a person". */
function besideField(text: string, label: string) {
  const rest = text.startsWith(label + ': ') ? text.slice(label.length + 2) : text;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

function FieldGroup({
  unit,
  fields,
  values,
  onChange,
  issuesFor,
  fieldsForIssues,
}: {
  unit: string;
  fields: FormField[];
  values: Answers;
  onChange: (unit: string, fieldId: string, value: AnswerValue | Answers) => void;
  issuesFor: (field: FormField) => Issue[];
  fieldsForIssues: IssueField[];
}) {
  const visible = fields.filter((f) => f.active !== false);
  const perRow = visible.filter((f) => f.repeatScope);
  // A date before the chosen director's appointment saves, but says so at the top of its group.
  const early = datesBeforeAppointment(fields, (field) =>
    field.readOnly ? field.value : values[field.id],
  );
  return (
    <div className="question-grid">
      {early.map((warning) => (
        <Message key={warning.fieldId}>
          {shortDateLabel(warning.label)} is before appointment ({formatDate(warning.appointedOn)})
        </Message>
      ))}
      {visible
        .filter((f) => !f.repeatScope)
        .map((field) => {
          const rows = perRow.filter((f) => f.repeatScope === field.id);
          return (
            <div
              key={field.id}
              className="question"
              data-field-ids={[field.id, ...rows.map((r) => r.id)].join(' ')}
            >
              <Question
                field={field}
                value={
                  field.readOnly ? (field.value as AnswerValue) : (values[field.id] as AnswerValue)
                }
                onChange={(value) => onChange(unit, field.id, value)}
                issues={issuesFor(field).map((issue) => ({
                  ...issue,
                  message: besideField(plainIssue(issue, fieldsForIssues), field.label),
                }))}
              />
              {rows.length ? (
                <PerRowTable
                  list={field}
                  selected={
                    (Array.isArray(values[field.id])
                      ? (values[field.id] as string[])
                      : Array.isArray(field.value)
                        ? (field.value as string[])
                        : []) as string[]
                  }
                  fields={rows}
                  values={values}
                  onChange={(fieldId, value) => onChange(unit, fieldId, value)}
                />
              ) : null}
            </div>
          );
        })}
      {perRow
        .filter((f) => !visible.some((v) => v.id === f.repeatScope))
        .map((field) => (
          <p key={field.id} className="muted">
            {field.label}: choose the people first
          </p>
        ))}
    </div>
  );
}
