import { compileDocument } from '@/domain/resolution/compile';
import { buildForm, type CaseInput } from '@/domain/resolution/form';
import type { Answers, ResolvedDocument, SignerSelection } from '@/domain/resolution/model';
import { formDateWarnings, type DateWarning } from '@/domain/resolution/director-change';
import { distinctGaps } from '@/domain/resolution/gaps';
import { errorsOnly } from '@/domain/resolution/validate';
import { issueFields, type Issue, type IssueField } from './api';

export type Draft = {
  shared: Answers;
  clauses: Record<string, Answers>;
  signers: SignerSelection;
};

/** The answers as they stand on screen, shared with the preview without re-rendering the page. */
export function createDraftStore() {
  let draft: Draft | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => draft,
    set(next: Draft | null) {
      if (next === draft) return;
      draft = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
export type DraftStore = ReturnType<typeof createDraftStore>;

export type DocumentState = {
  resolved: ResolvedDocument | null;
  /** Exactly what generating this document would refuse. */
  gaps: Issue[];
  fields: IssueField[];
  /** Dates earlier than the chosen person's appointment. */
  early: DateWarning[];
};

/** The document and what it still needs, worked out in the browser by the server's own rules. */
export function documentState(saved: CaseInput, draft: Draft | null): DocumentState {
  const input: CaseInput = draft
    ? {
        ...saved,
        answers: { shared: draft.shared, clauses: draft.clauses },
        signers: draft.signers,
      }
    : saved;
  try {
    // Only what names a field, so an unchanged list stays equal while its answers change.
    const form = buildForm(input);
    const fields = issueFields(form).map(({ id, label, valueType, source, unit }) => ({
      id,
      label,
      valueType,
      source,
      unit,
    }));
    return {
      resolved: compileDocument(input, 'preview').resolved,
      gaps: distinctGaps(errorsOnly(compileDocument(input, 'final').issues), fields),
      fields,
      early: formDateWarnings(form),
    };
  } catch (error) {
    return {
      resolved: null,
      gaps: [{ message: error instanceof Error ? error.message : 'No preview', location: '' }],
      fields: [],
      early: [],
    };
  }
}
