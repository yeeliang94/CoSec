import { useEffect, useRef } from 'react';
import type { CaseApi } from './case-workspace';

export const AUTOSAVE_DELAY = 800;

/** What the header shows for a form: nothing pending, a save coming, or a change that cannot be saved yet. */
export type UnsavedState =
  { state: 'clean' } | { state: 'pending' } | { state: 'blocked'; reason: string };

/** One form's part in saving everything before an action relies on it. */
export type FormFlush = {
  /** The values still to save, or null when there are none. Throws when they cannot be saved yet. */
  unsaved: () => readonly unknown[] | null;
  save: () => Promise<void>;
};
const FLUSH_ROUNDS = 5;
const NOT_SAVED = 'Your changes are not saved yet';

/**
 * Saves every form, and again for whatever was typed while a save was under way, until nothing
 * is left. Refuses when edits keep coming, so the action never runs on older values. Values just
 * saved may still look unsaved until the screen catches up, so the same values go out only once.
 */
export async function flushForms(forms: () => Iterable<FormFlush>) {
  const sent = new Map<FormFlush, readonly unknown[]>();
  const newer = (form: FormFlush) => {
    const values = form.unsaved();
    const last = sent.get(form);
    return values && last?.every((value, i) => Object.is(value, values[i])) ? null : values;
  };
  for (let round = 0; round < FLUSH_ROUNDS; round++) {
    let saved = false;
    for (const form of [...forms()]) {
      const values = newer(form);
      if (!values) continue;
      await form.save();
      sent.set(form, values);
      saved = true;
    }
    if (!saved) return;
  }
  if ([...forms()].some(newer)) throw new Error(NOT_SAVED);
}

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
  const latest = useRef({ api, save, pending, blocked, onFlush, deps });
  latest.current = { api, save, pending, blocked, onFlush, deps };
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
    registerFlush(form, {
      unsaved: () => {
        const now = latest.current;
        if (!now.api.canEdit) return null;
        if (now.pending && now.blocked) throw new Error(now.blocked);
        return now.pending || now.onFlush ? now.deps : null;
      },
      save: async () => {
        const now = latest.current;
        if (!(await now.api.track(form, now.save))) throw new Error(NOT_SAVED);
      },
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
