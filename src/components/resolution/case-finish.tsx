'use client';
import { useId, useState } from 'react';
import { formatDate, formatDay, useWorkspace } from '@/components/workspace';
import {
  Disclosure,
  Drawer,
  ErrorList,
  type ErrorItem,
  Dropdown,
  Facts,
  Field,
  Hint,
  Message,
  SectionHead,
  confirmAction,
  Icon,
} from '@/components/ui';
import { canLeaveEditing } from '@/components/edit-guard';
import { plainIssue } from './api';
import { CaseDocuments } from './case-documents';
import { prepareDocument } from './case-clauses';
import type { CaseApi } from './case-workspace';
import { ActionFeedback, useAction } from './use-action';
import { formDateWarnings, shortDateLabel } from '@/domain/resolution/director-change';
import { DirectorListUpdate } from './director-list';

/** When the resolution was completed or cancelled: the last such entry in its history. */
function closedOn(api: CaseApi, action: 'complete' | 'cancel') {
  const item = api.detail.case;
  const entry = [...item.history]
    .reverse()
    .find((event) => event.action === action || event.action.endsWith('.' + action));
  return entry?.at ?? item.updatedAt;
}

/** A locked record reads as one line with a lock icon and since when. */
function LockLine({ children }: { children: React.ReactNode }) {
  return (
    <div className="msg" role="status">
      <span className="msg-fact">
        <Icon kind="lock" />
        <span>{children}</span>
      </span>
    </div>
  );
}

/**
 * What is still missing before the resolution is ready: one problem in full, more as a count
 * ("4 to fix") that opens the list, each a link to its field.
 */
function FinishProblems({ api }: { api: CaseApi }) {
  const item = api.detail.case;
  const { gaps, gapFields, goToIssue, goToField, goToAnswers } = api.ui;
  const form = api.model.data?.form ?? null;
  const early = form && item.state === 'Open' ? formDateWarnings(form) : [];
  const items: ErrorItem[] = [
    ...early.map((warning) => ({
      key: 'early:' + warning.unit + warning.fieldId,
      text: `${shortDateLabel(warning.label)} is before appointment (${formatDate(warning.appointedOn)})`,
      onSelect: () => goToField({ unit: warning.unit, id: warning.fieldId }),
    })),
    ...gaps.map((issue, index) => ({
      key: 'gap:' + index,
      text: plainIssue(issue, gapFields),
      onSelect: () => goToIssue(issue),
    })),
    // The other documents of the set: choosing one moves the case on to it.
    ...(api.model.data?.documentSet ?? [])
      .filter((doc) => !doc.current && doc.missing)
      .map((doc) => ({
        key: 'document:' + doc.assemblyId,
        text: `${doc.shortName}: ${doc.missing} ${doc.missing === 1 ? 'item' : 'items'} missing`,
        onSelect: () =>
          void api
            .track('switch', () => prepareDocument(api, doc.assemblyVersionId))
            .then((done) => {
              if (done) goToAnswers();
            }),
      })),
  ];
  if (!items.length) return null;
  if (items.length === 1)
    return (
      <div className="case-finish-lines">
        <Message
          action={
            <button type="button" className="link" onClick={items[0].onSelect}>
              Go to it
            </button>
          }
        >
          {items[0].text}
        </Message>
      </div>
    );
  return (
    <div className="case-finish-lines">
      <ErrorList items={items} blocking={false} label="Still to do" />
    </div>
  );
}

/** The last step: what is still missing, review, the Word document, the signed copy. */
export function Finish({ api }: { api: CaseApi }) {
  const item = api.detail.case;
  const completedOn = item.state === 'Complete' ? closedOn(api, 'complete') : '';
  return (
    <div className="case-finish">
      {item.state === 'Complete' || item.state === 'Cancelled' ? (
        <div className="case-finish-lines">
          {item.state === 'Complete' ? (
            <LockLine>Completed {formatDay(completedOn)}</LockLine>
          ) : (
            <LockLine>
              Cancelled {formatDay(closedOn(api, 'cancel'))}
              {item.cancellationReason ? `: ${item.cancellationReason}` : ''}
            </LockLine>
          )}
          {item.state === 'Complete' && item.kind !== 'board' ? (
            <DirectorListUpdate api={api} completedOn={completedOn} />
          ) : null}
        </div>
      ) : null}
      {api.canEdit ? <FinishProblems api={api} /> : null}
      <ReviewStatus api={api} />
      <CaseDocuments api={api} />
      {item.state === 'Open' || item.decision.status !== 'Not recorded' ? (
        <DecisionRecord api={api} />
      ) : null}
      <CancelResolution api={api} />
    </div>
  );
}

function ReviewStatus({ api }: { api: CaseApi }) {
  const { data } = useWorkspace();
  const item = api.detail.case;
  const send = useAction();
  const action = useAction();
  const [reviewerId, setReviewerId] = useState('');
  if (!data) return null;
  const review = item.review;
  const name = (id: string) => data.users.find((u) => u.id === id)?.name || id;
  const canTakeBack = data.actor.id === review?.sentBy || data.actor.id === review?.reviewerId;
  if (review?.status === 'Approved' && item.state !== 'Cancelled')
    return (
      <section className="sec" aria-labelledby="case-review">
        <SectionHead
          id="case-review"
          title="Review"
          action={
            item.state === 'Open' && canTakeBack ? (
              <button
                type="button"
                className="link"
                disabled={action.pending}
                onClick={() => void action.run(() => api.act('reopen'), 'Reopened for changes')}
              >
                Reopen for changes
              </button>
            ) : undefined
          }
        />
        <ActionFeedback
          error={action.error}
          status={action.status}
          conflict={action.conflict}
          onReload={() => void api.reload()}
        />
        <Facts
          columns={2}
          items={[
            { label: 'Reviewer', value: name(review.reviewerId) },
            { label: 'Approved', value: formatDate(review.decidedAt ?? review.sentAt) },
            ...(review.comment ? [{ label: 'Comment', value: review.comment, wrap: true }] : []),
          ]}
        />
      </section>
    );
  if (!api.canEdit) return null;
  const reviewers = data.users.filter(
    (user) => user.id !== data.actor.id && user.companyIds.includes(item.companyId),
  );
  const why = !item.selection
    ? 'Choose the wording first'
    : !reviewerId
      ? 'Choose a reviewer first'
      : '';
  return (
    <section className="sec" aria-labelledby="case-review">
      <SectionHead id="case-review" title="Review" />
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault();
          if (why) return;
          void send.run(() => api.act('send_for_review', { reviewerId }), 'Sent for review');
        }}
      >
        <ActionFeedback
          error={send.error}
          status={send.status}
          conflict={send.conflict}
          onReload={() => void api.reload()}
        />
        <Field label="Reviewer">
          <Dropdown
            name="reviewerId"
            required
            placeholder="Choose a colleague"
            options={reviewers.map((user) => ({ value: user.id, label: user.name }))}
            value={reviewerId}
            onChange={setReviewerId}
          />
        </Field>
        <div className="btnrow">
          <Hint text={why} disabled={!why}>
            <button className="primary" disabled={send.pending || Boolean(why)}>
              {send.pending ? 'Sending…' : 'Send for review'}
            </button>
          </Hint>
        </div>
      </form>
    </section>
  );
}

function CancelResolution({ api }: { api: CaseApi }) {
  const closing = useAction();
  const formId = `cancel-case-${useId()}`;
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  if (!api.canEdit) return null;
  return (
    <>
      <div>
        <button type="button" className="link cancel-link" onClick={() => setCancelling(true)}>
          Cancel this resolution
        </button>
      </div>
      {cancelling ? (
        <Drawer
          title="Cancel this resolution"
          onClose={() => setCancelling(false)}
          footer={
            <>
              <button
                type="button"
                onClick={async () => {
                  if (await canLeaveEditing()) setCancelling(false);
                }}
              >
                Keep it
              </button>
              <Hint text="Enter a reason first" disabled={Boolean(reason.trim())}>
                <button
                  className="primary"
                  form={formId}
                  disabled={closing.pending || !reason.trim()}
                >
                  {closing.pending ? 'Cancelling…' : 'Cancel resolution'}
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
              const done = await closing.run(
                () => api.act('cancel', { reason }),
                'Resolution cancelled',
              );
              if (done) setCancelling(false);
            }}
          >
            <ActionFeedback
              error={closing.error}
              status=""
              conflict={closing.conflict}
              onReload={() => void api.reload()}
            />
            <Field label="Reason for cancelling">
              <textarea
                required
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
          </form>
        </Drawer>
      ) : null}
    </>
  );
}

/** The reviewer's own decision; the preview beside it is what they are checking. */
export function YourReview({ api }: { api: CaseApi }) {
  const { data } = useWorkspace();
  const item = api.detail.case;
  const action = useAction();
  const [comment, setComment] = useState('');
  if (!data || !item.review) return null;
  const sender = data.users.find((u) => u.id === item.review?.sentBy)?.name || item.review.sentBy;
  return (
    <section className="sec your-review" aria-labelledby="your-review">
      <SectionHead id="your-review" title="Your review" />
      <Facts
        columns={2}
        items={[
          { label: 'Sent by', value: sender },
          { label: 'Sent', value: formatDate(item.review.sentAt) },
        ]}
      />
      <form className="form" onSubmit={(event) => event.preventDefault()}>
        <ActionFeedback
          error={action.error}
          status={action.status}
          conflict={action.conflict}
          onReload={() => void api.reload()}
        />
        <Field label="Comment">
          <textarea value={comment} onChange={(event) => setComment(event.target.value)} />
        </Field>
        <div className="btnrow">
          <button
            type="button"
            className="primary"
            disabled={action.pending}
            onClick={() =>
              void action.run(
                () => api.act('review', { decision: 'Approved', comment }),
                'Approved',
              )
            }
          >
            Approve
          </button>
          <Hint text="Add a comment first" disabled={Boolean(comment.trim())}>
            <button
              type="button"
              disabled={action.pending || !comment.trim()}
              onClick={() =>
                void action.run(
                  () => api.act('review', { decision: 'Returned', comment }),
                  'Sent back for changes',
                )
              }
            >
              Send back for changes
            </button>
          </Hint>
        </div>
      </form>
    </section>
  );
}

/** With someone else for review: editing waits, and the preview stays readable. */
export function Paused({ api }: { api: CaseApi }) {
  const { data } = useWorkspace();
  const review = api.detail.case.review;
  const action = useAction();
  if (!data || !review) return null;
  const reviewer = data.users.find((u) => u.id === review.reviewerId)?.name || review.reviewerId;
  return (
    <section className="sec case-paused" aria-label="Review">
      <div className="msg" role="status">
        <span className="msg-fact">
          <Icon kind="lock" />
          <span>
            With {reviewer} for review since {formatDay(review.sentAt)}
          </span>
        </span>
        {data.actor.id === review.sentBy ? (
          <span className="msg-action">
            <button
              type="button"
              className="link"
              disabled={action.pending}
              onClick={() => void action.run(() => api.act('reopen'), 'Taken back')}
            >
              Take back to edit
            </button>
          </span>
        ) : null}
      </div>
      <ActionFeedback
        error={action.error}
        status={action.status}
        conflict={action.conflict}
        onReload={() => void api.reload()}
      />
    </section>
  );
}

export function CompleteResolution({ api }: { api: CaseApi }) {
  const { data } = useWorkspace();
  const [pending, setPending] = useState(false);
  const item = api.detail.case;
  if (
    item.state !== 'Open' ||
    item.review?.status === 'With reviewer' ||
    !data?.actor.capabilities.some((cap) => cap === 'prepare_job' || cap === 'generate_documents')
  )
    return null;
  // Once approved, completing is the one main action left; before that, sending for review is.
  const approved = item.review?.status === 'Approved';
  // Missing answers would leave gaps in the signed document, so completing waits for them.
  const missing = api.canEdit ? api.ui.gaps.length : 0;
  const why = missing ? `Fix the ${missing} item${missing === 1 ? '' : 's'} first` : '';
  return (
    <Hint
      text={why}
      disabled={!why}
      onActivate={missing ? () => api.ui.goToIssue(api.ui.gaps[0]) : undefined}
    >
      <button
        type="button"
        className={approved ? 'primary' : undefined}
        disabled={pending || Boolean(why)}
        onClick={async () => {
          // Completion is final: a completed resolution can no longer be edited or reopened.
          const ready = api.detail.generations.some((g) => g.status === 'Ready');
          const confirmed = await confirmAction({
            message: ready
              ? 'Complete this resolution?'
              : 'Complete this resolution without a Word document?',
            confirmLabel: 'Complete and lock',
            cancelLabel: 'Cancel',
          });
          if (!confirmed) return;
          setPending(true);
          // A refusal shows at the top of the panel, like any other save that failed.
          await api.track('complete', () => api.act('complete'));
          setPending(false);
        }}
      >
        {pending ? 'Completing…' : 'Mark complete'}
      </button>
    </Hint>
  );
}

const OUTCOMES = ['Not recorded', 'Passed', 'Not passed'] as const;

function DecisionRecord({ api }: { api: CaseApi }) {
  const { data } = useWorkspace();
  const item = api.detail.case;
  const decision = useAction();
  const [record, setRecord] = useState({
    status: item.decision.status,
    date: item.decision.date || '',
    note: item.decision.note,
    evidenceIds: item.decision.evidenceIds,
  });
  if (!data) return null;
  // A signed copy is a file someone uploaded: never another resolution's generated Word file.
  const evidence = data.documents.filter(
    (d) =>
      d.companyId === item.companyId &&
      (!d.generationId || item.decision.evidenceIds.includes(d.id)),
  );
  const docName = (id: string) => data.documents.find((d) => d.id === id)?.title || 'Document';
  const userName = (id: string | null) => (id && data.users.find((u) => u.id === id)?.name) || '';
  const decisionDirty =
    record.status !== item.decision.status ||
    record.date !== (item.decision.date || '') ||
    record.note !== item.decision.note ||
    record.evidenceIds.join() !== item.decision.evidenceIds.join();
  const canRecord = item.state === 'Open' && api.canEdit;
  if (!canRecord)
    return (
      <section className="sec" aria-labelledby="case-decision">
        <SectionHead id="case-decision" title="Signed copy and outcome" />
        <Facts
          columns={2}
          items={[
            { label: 'Signed copy', value: item.decision.evidenceIds.map(docName).join(', ') },
            { label: 'Outcome', value: item.decision.status },
            { label: 'Decision date', value: formatDay(item.decision.date) },
            { label: 'Recorded by', value: userName(item.decision.actorId) },
            ...(item.decision.note
              ? [{ label: 'Note', value: item.decision.note, wrap: true }]
              : []),
          ]}
        />
      </section>
    );
  return (
    <section className="sec" aria-label="Signed copy and outcome">
      <Disclosure summary="Signed copy and outcome" open={decisionDirty || undefined}>
        <form
          className="form"
          data-dirty={decisionDirty ? 'true' : 'false'}
          inert={decision.pending}
          onSubmit={(event) => {
            event.preventDefault();
            void decision.run(
              () =>
                api.act('record_decision', {
                  status: record.status,
                  date: record.date || null,
                  note: record.note,
                  evidenceIds: record.evidenceIds,
                }),
              'Outcome saved',
            );
          }}
        >
          <ActionFeedback
            error={decision.error}
            status={decision.status}
            conflict={decision.conflict}
            onReload={() => void api.reload()}
          />
          <Field label="Outcome">
            <Dropdown
              options={OUTCOMES.map((value) => ({ value, label: value }))}
              value={record.status}
              onChange={(status) =>
                setRecord({ ...record, status: status as typeof record.status })
              }
            />
          </Field>
          <Field label="Decision date">
            <input
              type="date"
              value={record.date}
              onChange={(event) => setRecord({ ...record, date: event.target.value })}
            />
          </Field>
          <Field label="Note">
            <textarea
              value={record.note}
              maxLength={4000}
              onChange={(event) => setRecord({ ...record, note: event.target.value })}
            />
          </Field>
          {evidence.length ? (
            <fieldset className="choices">
              <legend>Signed copy</legend>
              {evidence.map((doc) => (
                <label className="check" key={doc.id}>
                  <input
                    type="checkbox"
                    checked={record.evidenceIds.includes(doc.id)}
                    onChange={(event) =>
                      setRecord({
                        ...record,
                        evidenceIds: event.target.checked
                          ? [...record.evidenceIds, doc.id]
                          : record.evidenceIds.filter((value) => value !== doc.id),
                      })
                    }
                  />
                  <span className="cut">{doc.title}</span>
                </label>
              ))}
            </fieldset>
          ) : null}
          <div className="btnrow">
            <Hint text="Change something first" disabled={decisionDirty}>
              <button disabled={decision.pending || !decisionDirty}>
                {decision.pending ? 'Saving…' : 'Save outcome'}
              </button>
            </Hint>
          </div>
        </form>
      </Disclosure>
    </section>
  );
}
