import { useEffect, useRef } from 'react';
import type { CaseApi } from './case-workspace';

export const AUTOSAVE_DELAY = 800;

/** What the header shows for a form: nothing pending, a save coming, or a change that cannot be saved yet. */
export type UnsavedState =
  { state: 'clean' } | { state: 'pending' } | { state: 'blocked'; reason: string };

/**
 * Saves a case form shortly after typing stops. The timer restarts on every change in `deps`
 * and after Reload latest (`api.retry`). The save runs through `api.track`, so the header shows
 * "Saving…" and a refused save; a refused save waits for the next edit, while one that never
 * reached the server is retried by the page. An action that needs everything saved first, such as
 * generating, calls `api.flush()`; `onFlush` also saves values that never start a save themselves.
 * `blocked` names why a change cannot be saved yet (for example a blank title): the header then
 * shows "Not saved" and Finish refuses with that reason instead of waiting for a save that never comes.
 */
export function useCaseAutosave({
  api,
  form,
  pending,
  blocked = '',
  onFlush = false,
  save,
  deps,
}: {
  api: Pick<CaseApi, 'canEdit' | 'track' | 'reportUnsaved' | 'retry' | 'registerFlush'>;
  form: string;
  pending: boolean;
  blocked?: string;
  onFlush?: boolean;
  save: () => Promise<unknown>;
  deps: unknown[];
}) {
  const latest = useRef({ api, save, pending, blocked, onFlush });
  latest.current = { api, save, pending, blocked, onFlush };
  useEffect(() => {
    if (!api.canEdit || !pending || blocked) return;
    const timer = window.setTimeout(() => {
      const { api: current, save: send } = latest.current;
      void current.track(form, send);
    }, AUTOSAVE_DELAY);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, form, pending, blocked, api.canEdit, api.retry]);
  const { reportUnsaved, registerFlush } = api;
  useEffect(() => {
    registerFlush(form, async () => {
      const now = latest.current;
      if (!now.api.canEdit) return;
      if (now.pending && now.blocked) throw new Error(now.blocked);
      if (!now.pending && !now.onFlush) return;
      if (!(await now.api.track(form, now.save))) throw new Error('Your changes are not saved yet');
    });
    return () => registerFlush(form, null);
  }, [form, registerFlush]);
  const state: UnsavedState['state'] =
    !api.canEdit || !pending ? 'clean' : blocked ? 'blocked' : 'pending';
  useEffect(() => {
    reportUnsaved(form, state === 'blocked' ? { state, reason: blocked } : { state });
    return () => reportUnsaved(form, { state: 'clean' });
  }, [form, state, blocked, reportUnsaved]);
}
