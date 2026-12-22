import type { FormModel } from './form';
import type { Issue } from './validate';

type Field = { id: string; source?: { kind: string; path?: string } };

// A per-person question can have a separate gap for each person, so the row is part of the key.
const issueKey = (issue: Issue) =>
  (issue.fieldId ? `${issue.unit ?? ''}:${issue.fieldId}` : issue.message + issue.location) +
  (issue.itemId ? `#${issue.itemId}` : '');

/** Each thing to fix once: a value worked out from a missing answer is that answer's gap. */
export function distinctGaps(issues: Issue[], fields: Field[]): Issue[] {
  const seen = new Set<string>();
  const unique = issues.filter((issue) => {
    const key = issueKey(issue);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.filter((issue) => {
    const path = fields.find((f) => f.id === issue.fieldId)?.source?.path ?? '';
    return !(
      path.startsWith('selection.') && unique.some((other) => other.fieldId === path.split('.')[1])
    );
  });
}

export const formFields = (form: Pick<FormModel, 'shared' | 'clauses'>): Field[] => [
  ...form.shared,
  ...form.clauses.flatMap((clause) => clause.fields),
];
