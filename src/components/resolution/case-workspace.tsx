'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ResolutionCase } from '@/domain/resolution/model';
import { caseStatus, isEditable } from '@/domain/resolution/cases';
import { canLeaveEditing, hasEditsToSave } from '@/components/edit-guard';
import {
  formatDate,
  formatDay,
  formatDatesIn,
  useDocumentTitle,
  useWorkspace,
} from '@/components/workspace';
import { historyText } from '@/domain/resolution/history';
import {
  BackLink,
  CutText,
  Dropdown,
  Empty,
  Facts,
  Field,
  Message,
  Pair,
  RowMenu,
  StepList,
  LoadLine,
  RecordUnavailable,
} from '@/components/ui';
import {
  ApiError,
  CASE_DETAILS_PATHS,
  errorText,
  isPassing,
  isSignerIssue,
  getJson,
  kindLabel,
  postJson,
  type CaseDetail,
  type ClausesResponse,
  type Issue,
  type IssueField,
} from './api';
import { useLoad } from './use-load';
import { CaseClauses } from './case-clauses';
import { CaseQuestions } from './case-questions';
import { CasePreview } from './case-preview';
import { CompleteResolution, Finish, Paused, YourReview } from './case-finish';
import { Drawer } from './drawer';
import {
  flushForms,
  useCaseAutosave,
  type FormFlush,
  type UnsavedState,
} from './use-case-autosave';
import type { DateWarning } from '@/domain/resolution/director-change';
import { createDraftStore, type DraftStore } from './document-state';
import { createSender, retryDelay } from './sender';

/** What links the working pane and the preview pane. */
export type CaseUi = {
  activeFieldIds: string[];
  setActiveFieldIds: (ids: string[]) => void;
  highlightClause: string | null;
  setHighlightClause: (key: string | null) => void;
  candidateVersionId: string | null;
  setCandidateVersionId: (id: string | null) => void;
  gaps: Issue[];
  gapFields: IssueField[];
  /** Dates on screen that are earlier than the chosen person's appointment. */
  early: DateWarning[];
  setGaps: (gaps: Issue[], fields: IssueField[], early: DateWarning[]) => void;
  goToField: (field: { unit?: string; id: string }) => void;
  goToSigners: () => void;
  goToWording: () => void;
  goToAnswers: () => void;
  goToIssue: (issue: Issue) => void;
  nextGap: () => void;
};

export type CaseApi = {
  detail: CaseDetail;
  act: (action: string, payload?: Record<string, unknown>) => Promise<ResolutionCase>;
  /** Changes the wording or the answers; the saved case comes back in the reply. */
  saveClauses: (change: Record<string, unknown>) => Promise<ResolutionCase>;
  /** Waits for earlier saves, then loads the latest case, questions and records. */
  reload: () => Promise<void>;
  /** The wording, questions and records, loaded once for every step and the preview. */
  model: {
    data: ClausesResponse | null;
    loading: boolean;
    error: string;
    reload: () => Promise<void>;
  };
  /** The answers as they stand on screen, saved or not. */
  draft: DraftStore;
  /** Saves what is still waiting to be saved; throws when that cannot be done. */
  flush: () => Promise<void>;
  registerFlush: (form: string, flush: FormFlush | null) => void;
  canEdit: boolean;
  /** Saves run one at a time, so each sends the revision the previous one produced. */
  enqueue: <T>(fn: () => Promise<T>) => Promise<T>;
  revision: () => number;
  selectionRevision: () => number;
  /** Reports an automatic save in the header; true when it succeeded. */
  track: (form: string, fn: () => Promise<unknown>) => Promise<boolean>;
  /** Tells the header whether a form has changes that are not saved yet, and why if they cannot be. */
  reportUnsaved: (form: string, state: UnsavedState) => void;
  /** Goes up after Reload latest and each automatic retry, so forms still holding changes save them again. */
  retry: number;
  ui: CaseUi;
};

/** The header's save status: a refused or held-back save, a save pending, or when the server last took one. */
export function saveStatusText({
  canEdit,
  failed,
  saving,
  savedAt,
}: {
  canEdit: boolean;
  failed: boolean;
  saving: boolean;
  savedAt: string;
}) {
  if (!canEdit) return '';
  if (failed) return 'Not saved';
  if (saving) return 'Saving…';
  return 'Saved ' + formatDate(savedAt);
}

/** "Draft" and "Saved 2 Dec 2026, 10:09" read as one line: "Draft, saved 2 Dec 2026, 10:09". */
export function headerStateText(status: string, saveText: string) {
  if (!saveText || !status) return status || saveText;
  return `${status}, ${saveText.charAt(0).toLowerCase()}${saveText.slice(1)}`;
}

const STEPS = [
  ['details', 'Details'],
  ['wording', 'Wording'],
  ['answers', 'Answers'],
  ['signers', 'Signers'],
  ['finish', 'Finish'],
] as const;
type Step = (typeof STEPS)[number][0];
/** Links to the old tabs and page sections land on the matching step. */
const OLD_LINKS: Record<string, Step> = {
  overview: 'details',
  prepare: 'answers',
  steps: 'details',
  clauses: 'wording',
  questions: 'answers',
  preview: 'answers',
  documents: 'finish',
};

const isStep = (value: string | null): value is Step => STEPS.some(([key]) => key === value);

export function CaseWorkspace({ id }: { id: string }) {
  const { data } = useWorkspace();
  const router = useRouter();
  const [requested, setRequested] = useState<Step | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [activeFieldIds, setActiveFieldIds] = useState<string[]>([]);
  const [highlightClause, setHighlightClause] = useState<string | null>(null);
  const [candidateVersionId, setCandidateVersionId] = useState<string | null>(null);
  const [gapState, setGapState] = useState<{
    gaps: Issue[];
    fields: IssueField[];
    early: DateWarning[];
  }>({
    early: [],
    gaps: [],
    fields: [],
  });
  const [saving, setSaving] = useState(0);
  // Per form, so one form saving never hides another form's refused save.
  const [saveErrors, setSaveErrors] = useState<
    Record<string, { message: string; conflict: boolean; passing: boolean }>
  >({});
  const [unsavedForms, setUnsavedForms] = useState<Record<string, UnsavedState>>({});
  const [retry, setRetry] = useState(0);
  const [jump, setJump] = useState<{
    fieldId: string;
    unit?: string;
    itemId?: string;
    signers?: boolean;
  } | null>(null);
  const load = useLoad(() => getJson<CaseDetail>('/api/resolution-cases/' + id), [id]);
  // The browser tab names the resolution being worked on.
  useDocumentTitle(load.data?.case.title);
  // Everything the questions are built from. Saving an answer changes none of it, so typing
  // needs no reload; choosing wording, a date or a review does.
  const current = load.data?.case;
  const modelKey = current
    ? JSON.stringify([
        current.selection?.revision ?? 0,
        current.selection?.assemblyVersionId,
        current.title,
        current.instructionDate,
        current.resolutionDate,
        current.effectiveDate,
        current.personId,
        current.state,
        current.review,
        load.data?.generations.map((g) => [g.id, g.status]),
      ])
    : '';
  const model = useLoad<ClausesResponse | null>(
    async () => (modelKey ? getJson<ClausesResponse>(`/api/resolution-cases/${id}/clauses`) : null),
    [id, modelKey],
  );
  const reloadModel = model.reload;
  useEffect(() => {
    // The company or a person may have been completed in another tab meanwhile.
    let hiddenAt = 0;
    const seen = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 5000) void reloadModel();
    };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [reloadModel]);
  // The other documents of a set share these answers, so what they still need is counted afresh
  // when Finish opens.
  const setSize = model.data?.documentSet?.length ?? 0;
  useEffect(() => {
    if (requested === 'finish' && setSize > 1) void reloadModel();
  }, [requested, setSize, reloadModel]);
  const [draftStore] = useState(createDraftStore);
  const flushers = useRef(new Map<string, FormFlush>());
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const latestRevision = useRef(0);
  const latestSelectionRevision = useRef(0);
  const gapIndex = useRef(-1);
  const gapRef = useRef(gapState);
  gapRef.current = gapState;

  useEffect(() => {
    // The open step lives in the address (?step=finish) so reloads and shared links return to it.
    const read = () => {
      const params = new URLSearchParams(window.location.search);
      const param = params.get('step');
      const old = params.get('section') || window.location.hash.slice(1);
      if (isStep(param)) setRequested(param);
      else if (old === 'history') setHistoryOpen(true);
      else if (OLD_LINKS[old]) setRequested(OLD_LINKS[old]);
    };
    read();
    window.addEventListener('hashchange', read);
    window.addEventListener('popstate', read);
    return () => {
      window.removeEventListener('hashchange', read);
      window.removeEventListener('popstate', read);
    };
  }, []);

  const choose = useCallback((key: Step) => {
    setRequested(key);
    const params = new URLSearchParams(window.location.search);
    params.delete('section');
    params.set('step', key);
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + '?' + params.toString(),
    );
  }, []);

  // Runs after the target step is showing, so the field can take focus.
  useEffect(() => {
    if (!jump) return;
    const root = document.querySelector('.question-form');
    const selector = (value: string) => `[data-field-ids~="${CSS.escape(value)}"]`;
    const target = jump.signers
      ? root?.querySelector<HTMLElement>('[data-signers]')
      : ((jump.unit
          ? root?.querySelector<HTMLElement>(
              `[data-unit="${CSS.escape(jump.unit)}"] ${selector(jump.fieldId)}`,
            )
          : null) ?? root?.querySelector<HTMLElement>(selector(jump.fieldId)));
    if (!target) return;
    // A per-person gap opens that person's cell, not the first one in the table.
    const cell = jump.itemId
      ? target.querySelector<HTMLElement>(
          `[data-item-id="${CSS.escape(jump.itemId)}"] [data-field-id="${CSS.escape(jump.fieldId)}"]`,
        )
      : null;
    const focus = cell ?? target;
    focus.closest('details')?.setAttribute('open', '');
    focus.scrollIntoView({ block: 'center' });
    focus.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
  }, [jump]);

  const goToField = useCallback(
    (field: { unit?: string; id: string; itemId?: string }) => {
      const known = gapRef.current.fields.find(
        (f) =>
          f.id === field.id &&
          (!field.unit || f.unit === field.unit || (field.unit === '@shared' && f.unit === 'case')),
      );
      const path = known?.source?.path ?? '';
      if (CASE_DETAILS_PATHS.includes(path)) {
        choose('details');
        return;
      }
      // A value worked out from another answer is changed at that answer.
      const id = path.startsWith('selection.') ? path.split('.')[1] : field.id;
      choose('answers');
      setActiveFieldIds([id, field.id]);
      setJump({ fieldId: id, unit: field.unit, itemId: field.itemId });
    },
    [choose],
  );
  const goToSigners = useCallback(() => {
    choose('signers');
    setJump({ fieldId: '', signers: true });
  }, [choose]);
  const goToIssue = useCallback(
    (issue: Issue) => {
      const label = /field "([^"]+)"/.exec(issue.location || '')?.[1];
      const fieldId =
        issue.fieldId ?? gapRef.current.fields.find((f) => f.label === label)?.id ?? null;
      if (fieldId)
        goToField({
          id: fieldId,
          unit: issue.unit === 'case' ? '@shared' : issue.unit,
          itemId: issue.itemId,
        });
      else if (isSignerIssue(issue)) goToSigners();
      else choose('finish');
    },
    [choose, goToField, goToSigners],
  );
  const nextGap = useCallback(() => {
    const { gaps } = gapRef.current;
    if (!gaps.length) return;
    gapIndex.current = (gapIndex.current + 1) % gaps.length;
    goToIssue(gaps[gapIndex.current]);
  }, [goToIssue]);
  // Reported on every keystroke, so only a real difference re-renders the page.
  const setGaps = useCallback((gaps: Issue[], fields: IssueField[], early: DateWarning[]) => {
    const next = { gaps, fields, early };
    setGapState((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
  }, []);

  const enqueue = useCallback(<T,>(fn: () => Promise<T>) => {
    const run = queue.current.then(fn, fn);
    queue.current = run.catch(() => {});
    return run;
  }, []);
  const setLoaded = load.setData;
  const send = useMemo(
    () =>
      createSender<ResolutionCase>(postJson, (next) => {
        latestRevision.current = Math.max(latestRevision.current, next.revision);
        latestSelectionRevision.current = Math.max(
          latestSelectionRevision.current,
          next.selection?.revision ?? 0,
        );
        setLoaded((now) => (now ? { ...now, case: next } : now));
      }),
    [setLoaded],
  );
  const refresh = useCallback(async () => {
    const fresh = await getJson<CaseDetail>('/api/resolution-cases/' + id);
    latestRevision.current = fresh.case.revision;
    latestSelectionRevision.current = fresh.case.selection?.revision ?? 0;
    load.setData(fresh);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const reportUnsaved = useCallback((form: string, state: UnsavedState) => {
    setUnsavedForms((current) => {
      const previous = current[form] ?? { state: 'clean' };
      if (
        previous.state === state.state &&
        (state.state !== 'blocked' ||
          previous.state !== 'blocked' ||
          previous.reason === state.reason)
      )
        return current;
      if (state.state === 'clean') {
        const { [form]: _cleared, ...rest } = current;
        return rest;
      }
      return { ...current, [form]: state };
    });
  }, []);
  const registerFlush = useCallback((form: string, flush: FormFlush | null) => {
    if (flush) flushers.current.set(form, flush);
    else flushers.current.delete(form);
  }, []);
  const flush = useCallback(() => flushForms(() => flushers.current.values()), []);
  const track = useCallback(async (form: string, fn: () => Promise<unknown>) => {
    setSaving((n) => n + 1);
    try {
      await fn();
      setSaveErrors(({ [form]: _cleared, ...rest }) => rest);
      return true;
    } catch (e) {
      setSaveErrors((current) => ({
        ...current,
        [form]: {
          message: errorText(e),
          conflict: e instanceof ApiError && e.status === 409,
          passing: isPassing(e),
        },
      }));
      return false;
    } finally {
      setSaving((n) => n - 1);
    }
  }, []);

  // A save that never reached the server goes out again by itself, sooner once back online.
  const waiting = Object.keys(saveErrors).some(
    (form) => saveErrors[form].passing && unsavedForms[form],
  );
  const attempts = useRef(0);
  const retryNow = useCallback(() => setRetry((n) => n + 1), []);
  useEffect(() => {
    if (!waiting) {
      attempts.current = 0;
      return;
    }
    const timer = window.setTimeout(retryNow, retryDelay(attempts.current++));
    window.addEventListener('online', retryNow);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', retryNow);
    };
  }, [waiting, saveErrors, retryNow]);

  if (!data) return null;
  if (!load.data && load.unavailable)
    return <RecordUnavailable kind="resolution" listHref="/resolutions" listLabel="Resolutions" />;
  if (!load.data)
    return (
      <div className="case-loading">
        <BackLink href="/resolutions">Resolutions</BackLink>
        <LoadLine
          loading={load.loading}
          error={load.error}
          reload={() => void load.reload()}
          label="resolution"
        />
      </div>
    );
  const detail = load.data;
  const item = detail.case;
  latestRevision.current = Math.max(latestRevision.current, item.revision);
  latestSelectionRevision.current = Math.max(
    latestSelectionRevision.current,
    item.selection?.revision ?? 0,
  );
  const company = data.companies.find((c) => c.id === item.companyId);
  const caps = data.actor.capabilities;
  const canEdit =
    isEditable(item) && (caps.includes('generate_documents') || caps.includes('prepare_job'));
  const userName = (userId: string) => data.users.find((u) => u.id === userId)?.name || userId;
  const review = item.review;
  const me = data.actor.id;
  const closed = item.state !== 'Open';
  const withReviewer = !closed && review?.status === 'With reviewer';
  const myReview = withReviewer && review?.reviewerId === me;
  const approved = !closed && review?.status === 'Approved';
  const showSteps = !closed && !withReviewer && !approved;
  const step: Step = requested ?? (item.selection ? 'answers' : 'wording');
  const api: CaseApi = {
    detail,
    canEdit,
    reload: async () => {
      await Promise.all([enqueue(refresh), model.reload()]);
    },
    model,
    draft: draftStore,
    flush,
    registerFlush,
    enqueue,
    track,
    reportUnsaved,
    retry,
    revision: () => latestRevision.current,
    selectionRevision: () => latestSelectionRevision.current,
    act: async (action, payload = {}) => {
      if (action === 'send_for_review' || action === 'complete') {
        await flush();
        if (hasEditsToSave())
          throw new Error('Save your changes before sending for review or marking complete.');
      }
      return enqueue(() =>
        send('/api/resolution-cases/' + id, { action, ...payload }, () => ({
          expectedRevision: latestRevision.current,
        })),
      );
    },
    saveClauses: (change) =>
      enqueue(() =>
        send(`/api/resolution-cases/${id}/clauses`, change, () => ({
          expectedRevision: latestRevision.current,
        })),
      ),
    ui: {
      activeFieldIds,
      setActiveFieldIds,
      highlightClause,
      setHighlightClause,
      candidateVersionId,
      setCandidateVersionId,
      gaps: gapState.gaps,
      gapFields: gapState.fields,
      early: gapState.early,
      setGaps,
      goToField,
      goToSigners,
      goToWording: () => choose('wording'),
      goToAnswers: () => choose('answers'),
      goToIssue,
      nextGap,
    },
  };
  const stepIndex = STEPS.findIndex(([key]) => key === step);
  const entersInDetails = (issue: Issue) =>
    CASE_DETAILS_PATHS.includes(
      gapState.fields.find((f) => f.id === issue.fieldId)?.source?.path ?? '',
    );
  const detailsGap = gapState.gaps.some(entersInDetails);
  const signersGap = gapState.gaps.some(isSignerIssue);
  const answersGap = gapState.gaps.some((i) => !isSignerIssue(i) && !entersInDetails(i));
  const warned = (key: Step) =>
    canEdit &&
    ((key === 'details' && detailsGap) ||
      (key === 'wording' && !item.selection) ||
      (key === 'answers' && answersGap) ||
      (key === 'signers' && signersGap));
  const errors = Object.values(saveErrors);
  const forms = Object.values(unsavedForms);
  const saveText = saveStatusText({
    canEdit,
    failed: errors.length > 0 || forms.some((f) => f.state === 'blocked'),
    saving: saving > 0 || forms.length > 0,
    savedAt: item.updatedAt,
  });
  // A closed resolution and one with someone else for review say their state in the lock line at
  // the top of the panel, so the header does not say it again.
  const lockLine = closed || (withReviewer && !myReview);
  const stateText = lockLine
    ? ''
    : myReview
      ? 'Waiting for your review'
      : caseStatus(item, userName);
  const steps = STEPS.map(([key, label]) => ({
    id: key,
    label,
    missing: warned(key),
    missingText: key === 'wording' ? 'Choose the wording' : 'Something is missing here',
  }));
  return (
    <div className="case-frame">
      <header className="case-header pagehead">
        <BackLink href="/resolutions">Resolutions</BackLink>
        <div className="pagehead-row">
          <h1>{item.title}</h1>
          <div className="pagehead-actions">
            <span className="muted case-state" role="status" aria-live="polite">
              {headerStateText(stateText, saveText)}
            </span>
            <RowMenu
              name="this resolution"
              items={[
                { label: 'History', onSelect: () => setHistoryOpen(true) },
                {
                  label: 'Resolution settings',
                  // A direct push skips the link guard, so ask before unsaved entries are dropped.
                  onSelect: async () => {
                    if (await canLeaveEditing())
                      router.push('/companies/' + item.companyId + '?tab=settings');
                  },
                },
              ]}
            />
          </div>
        </div>
        <p className="regno">
          <Link href={'/companies/' + item.companyId}>{company?.name || 'Company'}</Link>
          {company?.registrationNumber ? ` (${company.registrationNumber})` : ''}
        </p>
      </header>
      {showSteps ? (
        <div className="case-steps">
          <StepList
            across
            ariaLabel="Steps"
            steps={steps}
            current={step}
            onSelect={(key) => choose(key as Step)}
          />
        </div>
      ) : null}
      <div className="case-panes">
        <section className="case-pane" aria-label="Prepare">
          <div className="case-pane-body">
            {errors.map((error, index) => (
              <Message
                kind="failure"
                key={index}
                action={
                  error.conflict ? (
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        setSaveErrors({});
                        void api.reload().then(() => setRetry((n) => n + 1));
                      }}
                    >
                      Reload latest
                    </button>
                  ) : error.passing ? (
                    <button type="button" className="link" onClick={retryNow}>
                      Try again
                    </button>
                  ) : undefined
                }
              >
                {error.conflict ? 'Someone else changed this resolution' : error.message}
              </Message>
            ))}
            {!closed && review?.status === 'Returned' ? (
              <Message role="status">
                Returned by {userName(review.reviewerId)}
                {review.comment ? `: ${review.comment}` : ''}
              </Message>
            ) : null}
            {showSteps ? (
              <>
                <div hidden={step !== 'details'}>
                  <Details api={api} />
                </div>
                <div hidden={step !== 'wording'}>
                  <CaseClauses api={api} />
                </div>
                <div hidden={step !== 'answers' && step !== 'signers'}>
                  <CaseQuestions api={api} step={step === 'signers' ? 'signers' : 'answers'} />
                </div>
                <div hidden={step !== 'finish'}>
                  <Finish api={api} />
                </div>
              </>
            ) : myReview ? (
              <>
                <YourReview api={api} />
                <h2 className="case-answers-heading">Answers</h2>
                <CaseQuestions api={api} step="all" />
              </>
            ) : withReviewer ? (
              <Paused api={api} />
            ) : (
              <Finish api={api} />
            )}
          </div>
          {showSteps ? (
            <div className="case-pane-bar">
              {stepIndex > 0 ? (
                <button type="button" onClick={() => choose(STEPS[stepIndex - 1][0])}>
                  Back
                </button>
              ) : null}
              {step === 'finish' ? (
                <CompleteResolution api={api} />
              ) : (
                <button
                  type="button"
                  className="primary"
                  onClick={() => choose(STEPS[stepIndex + 1][0])}
                >
                  Continue to {STEPS[stepIndex + 1][1]}
                </button>
              )}
            </div>
          ) : approved ? (
            <div className="case-pane-bar end">
              <CompleteResolution api={api} />
            </div>
          ) : null}
        </section>
        <CasePreview api={api} />
      </div>
      {historyOpen ? (
        <Drawer title="History" onClose={() => setHistoryOpen(false)}>
          {item.history.length ? (
            <table className="t case-history">
              <thead>
                <tr>
                  <th>Change</th>
                  <th>By</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {[...item.history].reverse().map((event) => (
                  <tr key={event.id}>
                    <td>
                      <CutText text={historyText(event.action, event.detail, formatDatesIn)} />
                    </td>
                    <td>
                      <CutText text={userName(event.actorId)} />
                    </td>
                    <td>{formatDay(event.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty>No history</Empty>
          )}
        </Drawer>
      ) : null}
    </div>
  );
}

function Details({ api }: { api: CaseApi }) {
  const { data } = useWorkspace();
  const item = api.detail.case;
  const saved = {
    title: item.title,
    ownerId: item.ownerId,
    instructionDate: item.instructionDate || '',
    resolutionDate: item.resolutionDate || '',
    effectiveDate: item.effectiveDate || '',
  };
  type Field = keyof typeof saved;
  const [form, setForm] = useState(saved);
  // Fields the user has typed in keep what was typed. When the case changes elsewhere (another
  // tab, or a save's own reply), only untouched fields follow the latest values, so a letter
  // deleted while a save was in flight never comes back. A touched field is released once the
  // server holds what was typed.
  const touched = useRef(new Set<Field>());
  const edit = (key: Field, value: string) => {
    touched.current.add(key);
    setForm((current) => ({ ...current, [key]: value }));
  };
  const [base, setBase] = useState(saved);
  const savedKey = JSON.stringify(saved);
  if (savedKey !== JSON.stringify(base)) {
    setBase(saved);
    setForm((current) => {
      const next = { ...current };
      for (const key of Object.keys(saved) as Field[]) {
        if (touched.current.has(key) && current[key] === saved[key]) touched.current.delete(key);
        if (!touched.current.has(key)) next[key] = saved[key];
      }
      return next;
    });
  }
  const dirty =
    form.title.trim() !== item.title ||
    form.ownerId !== item.ownerId ||
    form.instructionDate !== (item.instructionDate || '') ||
    form.resolutionDate !== (item.resolutionDate || '') ||
    form.effectiveDate !== (item.effectiveDate || '');
  const titleMissing = !form.title.trim();
  useCaseAutosave({
    api,
    form: 'details',
    pending: dirty,
    blocked: titleMissing ? 'Enter a title in Details first.' : '',
    deps: [form],
    save: () =>
      api.act('update_details', {
        title: form.title.trim(),
        ownerId: form.ownerId,
        instructionDate: form.instructionDate || null,
        resolutionDate: form.resolutionDate || null,
        effectiveDate: form.effectiveDate || null,
      }),
  });
  if (!data) return null;
  const owners = data.users.filter(
    (user) => user.companyIds.includes(item.companyId) || user.id === form.ownerId,
  );
  return (
    <section aria-label="Details" className="case-details">
      <form
        className="form"
        data-dirty={dirty ? 'true' : 'false'}
        data-autosaved
        onSubmit={(event) => event.preventDefault()}
      >
        <fieldset className="plain-fieldset form" disabled={!api.canEdit}>
          <Field label="Title" error={titleMissing ? 'Enter a title' : undefined}>
            <input
              required
              maxLength={300}
              value={form.title}
              onChange={(event) => edit('title', event.target.value)}
            />
          </Field>
          <Field label="Owner">
            <Dropdown
              value={form.ownerId}
              disabled={!api.canEdit}
              options={owners.map((user) => ({ value: user.id, label: user.name }))}
              onChange={(value) => edit('ownerId', value)}
            />
          </Field>
          <Pair>
            <Field label="Resolution date">
              <input
                type="date"
                value={form.resolutionDate}
                onChange={(event) => edit('resolutionDate', event.target.value)}
              />
            </Field>
            <Field label="Effective date">
              <input
                type="date"
                value={form.effectiveDate}
                onChange={(event) => edit('effectiveDate', event.target.value)}
              />
            </Field>
          </Pair>
          <Field label="Instruction date">
            <input
              type="date"
              value={form.instructionDate}
              onChange={(event) => edit('instructionDate', event.target.value)}
            />
          </Field>
        </fieldset>
      </form>
      <Facts columns={2} items={[{ label: 'Kind', value: kindLabel(item.kind) }]} />
    </section>
  );
}
