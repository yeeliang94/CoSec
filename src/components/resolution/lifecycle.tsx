'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { TemplateStatus } from '@/domain/resolution/model';
import { formatDate, useWorkspace } from '@/components/workspace';
import { canLeaveEditing, hasUnsavedEdits } from '@/components/edit-guard';
import { ApiError, errorText, newRequestId, postJson, type Issue } from './api';
import { Message } from '@/components/ui';

type VersionLike = {
  id: string;
  version: number;
  status: TemplateStatus;
  revision: number;
  createdBy: string;
  createdAt: string;
  submittedBy: string | null;
  submittedAt: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  returnReason: string | null;
  contentHash: string | null;
};

export function statusLabel(status: TemplateStatus) {
  return status;
}

/** Editor page header: title, save control and the next step for this version. */
export function VersionLifecycle({
  heading,
  saveControl,
  version,
  url,
  dirty,
  diff,
  onChanged,
  onNewVersion,
  onIssues,
}: {
  heading: React.ReactNode;
  saveControl: React.ReactNode;
  version: VersionLike;
  /** POST endpoint for this version. */
  url: string;
  dirty: boolean;
  /** Summary of changes against the previous published version. */
  diff: React.ReactNode;
  onChanged: () => Promise<void> | void;
  onNewVersion: (id: string) => void;
  /** Problems the server found when submitting; the page shows them in its "N to fix" list. */
  onIssues?: (issues: Issue[]) => void;
}) {
  const { data } = useWorkspace();
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [mode, setMode] = useState<'' | 'return' | 'publish'>('');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  if (!data) return null;
  const actor = data.actor;
  const caps = actor.capabilities;
  const canManage = caps.includes('manage_templates');
  const independent = actor.id !== version.createdBy && actor.id !== version.submittedBy;
  const canReview = caps.includes('review_pack') && canManage && independent;

  async function run(action: string, extra: Record<string, unknown> = {}, done = '') {
    setPending(action);
    setError('');
    setStatus('');
    try {
      const result = await postJson<{ id?: string; version?: { id: string } }>(url, {
        action,
        // A successor is created from an immutable published version, so it carries no revision.
        ...(action === 'new_version' ? {} : { expectedRevision: version.revision }),
        requestId: newRequestId(),
        ...extra,
      });
      setMode('');
      setReason('');
      setConfirmed(false);
      if (action === 'new_version') {
        const id = result.version?.id || result.id;
        if (id) onNewVersion(id);
        return;
      }
      setStatus(done);
      await onChanged();
    } catch (e) {
      const issues = e instanceof ApiError ? e.issues : [];
      if (action === 'submit' && issues.length && onIssues) {
        onIssues(issues);
        setError('');
      } else setError(errorText(e));
    } finally {
      setPending('');
    }
  }

  return (
    <div className="lifecycle">
      <header className="editor-header">
        <div>{heading}</div>
        <div className="actions editor-actions">
          {saveControl}
          {(version.status === 'Draft' || version.status === 'Returned') && canManage ? (
            <button
              type="button"
              className="primary"
              disabled={Boolean(pending) || dirty}
              title={dirty ? 'Save the draft before submitting' : undefined}
              onClick={() => void run('submit', {}, `v${version.version} submitted for review`)}
            >
              {pending === 'submit'
                ? 'Submitting…'
                : `Submit version ${version.version} for review`}
            </button>
          ) : null}
          {version.status === 'In review' && canReview && !mode ? (
            <>
              <button type="button" onClick={() => setMode('return')}>
                Return version {version.version}
              </button>
              <button type="button" className="primary" onClick={() => setMode('publish')}>
                Publish version {version.version}
              </button>
            </>
          ) : null}
          {version.status === 'In review' && !canReview ? (
            <span className="metadata">
              {independent
                ? 'Waiting for review by someone with review permission.'
                : 'Waiting for review by a different person.'}
            </span>
          ) : null}
          {(version.status === 'Published' || version.status === 'Superseded') && canManage ? (
            <button
              type="button"
              className="primary"
              disabled={Boolean(pending)}
              onClick={() => void run('new_version')}
            >
              {pending === 'new_version' ? 'Creating…' : 'Create new version'}
            </button>
          ) : null}
        </div>
      </header>
      {version.status === 'Returned' && version.returnReason ? (
        <Message>Returned: {version.returnReason}</Message>
      ) : null}
      {error ? <Message kind="failure">{error}</Message> : null}
      <p className="sr-only" role="status">
        {status}
      </p>
      {status ? <p className="success">{status}</p> : null}
      {mode === 'return' ? (
        <form
          className="confirmation form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            void run('return', { reason }, `v${version.version} returned`);
          }}
        >
          <label>
            Reason for returning version {version.version}
            <textarea value={reason} onChange={(event) => setReason(event.target.value)} required />
          </label>
          <div className="actions">
            <button className="primary" disabled={!reason.trim() || Boolean(pending)}>
              {pending === 'return' ? 'Returning…' : `Return v${version.version}`}
            </button>
            <button type="button" onClick={() => setMode('')}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}
      {mode === 'publish' ? (
        <form
          className="confirmation"
          onSubmit={(event) => {
            event.preventDefault();
            void run('publish', { confirm: true }, `v${version.version} published`);
          }}
        >
          <h3>Changes in version {version.version}</h3>
          <div className="diff-summary">{diff}</div>
          <label className="inline">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            I have reviewed these changes and the sample preview
          </label>
          <div className="actions">
            <button className="primary" disabled={!confirmed || Boolean(pending)}>
              {pending === 'publish' ? 'Publishing…' : `Publish version ${version.version}`}
            </button>
            <button type="button" onClick={() => setMode('')}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

export function VersionHistory({
  versions,
  currentId,
  hrefFor,
}: {
  versions: VersionLike[];
  currentId: string;
  hrefFor: (id: string) => string;
}) {
  const { data } = useWorkspace();
  const router = useRouter();
  const name = (id: string | null) => data?.users.find((user) => user.id === id)?.name || id || '';
  return (
    <ul className="list-plain version-list">
      {[...versions]
        .sort((a, b) => b.version - a.version)
        .map((version) => (
          <li key={version.id}>
            {version.id === currentId ? (
              <strong aria-current="true">Version {version.version}</strong>
            ) : (
              <Link
                href={hrefFor(version.id)}
                onNavigate={(event) => {
                  if (!hasUnsavedEdits()) return;
                  event.preventDefault();
                  void canLeaveEditing().then((leave) => {
                    if (leave) router.push(hrefFor(version.id));
                  });
                }}
              >
                Version {version.version}
              </Link>
            )}{' '}
            ({version.status.toLowerCase()})
            <dl className="record-meta">
              <div>
                <dt>Created by</dt>
                <dd>{name(version.createdBy)}</dd>
              </div>
              <div>
                <dt>Created</dt>
                <dd>{formatDate(version.createdAt)}</dd>
              </div>
              {version.submittedAt ? (
                <>
                  <div>
                    <dt>Submitted by</dt>
                    <dd>{name(version.submittedBy)}</dd>
                  </div>
                  <div>
                    <dt>Submitted</dt>
                    <dd>{formatDate(version.submittedAt)}</dd>
                  </div>
                </>
              ) : null}
              {version.reviewedAt ? (
                <>
                  <div>
                    <dt>Reviewed by</dt>
                    <dd>{name(version.reviewedBy)}</dd>
                  </div>
                  <div>
                    <dt>Reviewed</dt>
                    <dd>{formatDate(version.reviewedAt)}</dd>
                  </div>
                </>
              ) : null}
            </dl>
          </li>
        ))}
    </ul>
  );
}
