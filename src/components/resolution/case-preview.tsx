'use client';
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { CANDIDATE_KEY, type ResolvedDocument } from '@/domain/resolution/model';
import { Empty, Message, Icon, LoadLine } from '@/components/ui';
import { postJson } from './api';
import type { CaseApi } from './case-workspace';
import { DocumentPreview } from './document-preview';
import { documentState } from './document-state';

/** The always-visible document: follows every keystroke and links values to their questions. */
export function CasePreview({ api }: { api: CaseApi }) {
  const item = api.detail.case;
  const ui = api.ui;
  const hasSelection = Boolean(item.selection);
  const [shaded, setShaded] = useState(true);
  const [actualSize, setActualSize] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);
  const load = api.model;
  const saved = load.data?.formInput ?? null;
  const draft = useDeferredValue(
    useSyncExternalStore(api.draft.subscribe, api.draft.get, () => null),
  );
  const state = useMemo(() => (saved ? documentState(saved, draft) : null), [saved, draft]);

  const { setGaps } = ui;
  useEffect(() => {
    setGaps(state?.gaps ?? [], state?.fields ?? [], state?.early ?? []);
  }, [state, setGaps]);

  // Wording being tried out shows in the page; the saved document returns as soon as it stops.
  // A trial is tied to the saved revision it was built from, so a later save never shows stale answers.
  const [trial, setTrial] = useState<{
    id: string;
    revision: number;
    resolved: ResolvedDocument | null;
  } | null>(null);
  const revision = item.revision;
  const candidate = ui.candidateVersionId;
  useEffect(() => {
    if (!candidate || !hasSelection) return;
    let active = true;
    const timer = window.setTimeout(() => {
      postJson<{ resolved: ResolvedDocument | null }>(`/api/resolution-cases/${item.id}/preview`, {
        candidateVersionId: candidate,
      })
        .then((value) => {
          if (active) setTrial({ id: candidate, revision, resolved: value.resolved });
        })
        .catch(() => {});
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [candidate, hasSelection, item.id, revision]);
  const trying = Boolean(candidate && trial?.id === candidate && trial.revision === revision);
  const shown = trying ? trial?.resolved : state?.resolved;

  // Keep what is being answered or tried in view without moving the panel otherwise.
  const activeKey = ui.activeFieldIds.join(' ');
  useEffect(() => {
    const page = pageRef.current;
    if (!page) return;
    const target = trying
      ? page.querySelector('.doc-candidate')
      : activeKey
        ? page.querySelector(`.doc-field.active`)
        : null;
    target?.scrollIntoView({ block: 'nearest' });
  }, [activeKey, trying, shown]);

  const links = useMemo(
    () => ({
      activeFieldIds: ui.activeFieldIds,
      highlightClause: ui.highlightClause,
      candidateKey: CANDIDATE_KEY,
      onField: api.canEdit ? ui.goToField : undefined,
      onSignatures: api.canEdit ? ui.goToSigners : undefined,
    }),
    [ui.activeFieldIds, ui.highlightClause, ui.goToField, ui.goToSigners, api.canEdit],
  );

  const count = state?.gaps.length ?? 0;
  const allAnswers = state?.gaps.every((issue) => issue.fieldId);
  const noun = allAnswers ? 'answer' : 'item';
  return (
    <section className="case-preview-pane" aria-label="Live preview">
      <div className="case-preview-bar">
        <h2>Preview</h2>
        {api.canEdit && count ? (
          <span className="case-preview-gaps">
            <Icon kind="warning" />
            {count} {noun}
            {count === 1 ? '' : 's'} missing
            <button type="button" className="link" onClick={ui.nextGap}>
              Go to next
            </button>
          </span>
        ) : null}
        <span className="case-preview-tools">
          {state ? (
            <>
              <button type="button" className="link" onClick={() => setShaded(!shaded)}>
                {shaded ? 'Hide field shading' : 'Show field shading'}
              </button>
              <button type="button" className="link" onClick={() => setActualSize(!actualSize)}>
                {actualSize ? 'Fit to panel' : 'Actual size'}
              </button>
            </>
          ) : null}
        </span>
      </div>
      <div
        ref={pageRef}
        className={`case-preview-page${shaded ? ' shaded' : ''}${actualSize ? ' actual-size' : ''}`}
      >
        {!hasSelection ? (
          <Empty>Choose a layout to see the document</Empty>
        ) : state ? (
          <DocumentPreview document={shown ?? null} links={links} plain />
        ) : (
          <LoadLine
            loading={load.loading}
            error={load.error}
            reload={() => void load.reload()}
            label="preview"
          />
        )}
        {state && load.error ? <Message kind="failure">{load.error}</Message> : null}
      </div>
    </section>
  );
}
