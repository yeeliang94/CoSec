/**
 * A resolution's History in words. The stored action names and details are internal and some
 * older details repeat the action ("Saved answers: Saved answers."), so each entry is read here
 * as one short phrase in the app's own words ("wording", never "clause").
 */

const LABELS: Record<string, string> = {
  created: 'Created',
  create: 'Created',
  link_job: 'Linked director change',
  update_details: 'Changed details',
  add_step: 'Added step',
  update_step: 'Updated step',
  record_decision: 'Recorded outcome',
  cancel: 'Cancelled',
  complete: 'Marked complete',
  send_for_review: 'Sent for review',
  review: 'Reviewed',
  reopen: 'Taken back for changes',
  set_custom: 'Changed company value',
  set_selection: 'Chose the wording',
  save_answers: 'Saved answers',
  accept_version: 'Updated wording version',
  switch_document: 'Switched document',
  family_created: 'Generated Word document',
  document_generated: 'Generated new version',
  resolution_attached: 'Attached to job',
};

/** Details that only repeat their action, written by older versions of the app. */
const REPEATS = new Set([
  'case opened',
  'updated case details',
  'saved answers',
  'sent for review',
  'case completed',
  'case cancelled',
  'taken back for changes',
  'generated a new version of a document',
]);

/** "Directors' written resolution — Bank account" (older titles) reads "Bank account (Directors' written resolution)". */
export function documentTitle(title: string) {
  const at = title.indexOf(' — ');
  if (at < 0) return title;
  return `${title.slice(at + 3).trim()} (${title.slice(0, at).trim()})`;
}

const wordingWords = (text: string) =>
  text.replace(/\bclauses\b/g, 'wordings').replace(/\bclause\b/g, 'wording');

/** The action in words, for an action name this file does not know. */
function fallbackLabel(action: string) {
  const words = action
    .replace(/^resolution_case\./, '')
    .replaceAll(/[_.]/g, ' ')
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * One History line: the action, then what it changed when that adds anything ("Chose the wording:
 * 2 wordings for Directors' written resolution"). `formatDates` writes ISO dates in the app's form.
 */
export function historyText(
  action: string,
  detail: string | null | undefined,
  formatDates: (text: string) => string = (text) => text,
) {
  if (action === 'review') {
    if (/^approved\.?$/i.test(detail?.trim() ?? '')) return 'Approved';
    if (/^returned for changes\.?$/i.test(detail?.trim() ?? '')) return 'Returned for changes';
  }
  const label = LABELS[action] ?? fallbackLabel(action);
  let text = (detail ?? '').trim().replace(/\.$/, '');
  if (!text || REPEATS.has(text.toLowerCase())) return label;
  if (action === 'send_for_review') return text; // "Sent to Daniel Tan for review"
  text = text
    .replace(/^Selected (\d+) clauses? for (.+)$/, (_m, n: string, rest: string) =>
      Number(n) === 1 ? `1 wording for ${rest}` : `${n} wordings for ${rest}`,
    )
    .replace(/^Started document "(.+)"$/, (_m, title: string) => documentTitle(title))
    .replace(/^Switched to preparing "(.+)"$/, '$1')
    .replace(/^Saved answers and set the resolution date to (.+)$/, 'resolution date $1')
    .replace(/^Decision recorded: (.+)$/, '$1');
  return `${label}: ${formatDates(wordingWords(text))}`;
}
