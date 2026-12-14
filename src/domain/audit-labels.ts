import type { RelationshipRole } from './resolution/model';

/**
 * Readable labels for stored audit actions, shared by the Audit page and the server's search over
 * the whole log.
 */
const AUDIT_ENTITY_LABELS: Record<string, string> = Object.fromEntries([
  ['person', 'Person'],
  ['company_relationship', 'Company relationship'],
  ['company_profile', 'Company profile'],
  ['record_field', 'Custom field definition'],
  ['resolution_case', 'Resolution'],
  ['clause_template', 'Wording'],
  ['clause_version', 'Wording version'],
  ['assembly', 'Layout'],
  ['assembly_version', 'Layout version'],
  ['output_type', 'Document type'],
  ['document_generation', 'Generated document'],
  ['user', 'User'],
  ['team', 'Team'],
  ['relationship', 'Company relationship'],
  ['director', 'Director'],
  ['document', 'Document'],
  ['company', 'Company'],
  ['job', 'Job'],
  ['record', 'Record'],
  ['settings', 'Settings'],
  ['preferences', 'Preferences'],
]);

const AUDIT_ACTION_LABELS: Record<string, string> = {
  'person.projected': 'Person added from officer register',
  'relationship.projected': 'Directorship updated from officer register',
  'relationship.projection_skipped': 'Directorship not updated from officer register',
  'resolution_case.family_created': 'Resolution document started',
  'document_generation.execution_recorded': 'Signed document recorded',
  'document.stored': 'Document uploaded',
  'record.posted': 'Record entry posted',
  'audit.exported': 'Audit log exported',
  'bo.register.read': 'Beneficial ownership register viewed',
  'document.download': 'Document downloaded',
  'person.particulars_upgraded': 'Particulars converted to mTool wording',
  'relationship.appointment_set': 'Director designation recorded',
  'user.signed_out_everywhere': 'User signed out everywhere',
  'user.password_set': 'User password set',
};
/**
 * Past-tense wording for the verb part of an action ("save_answers"). The one verb table: the
 * Audit log, its search and a company's History all read it.
 */
export const AUDIT_VERBS: Record<string, string> = {
  save_answers: 'answers saved',
  set_selection: 'wording changed',
  set_citation: 'citation changed',
  set_capacity: 'capacity changed',
  set_custom: 'custom value recorded',
  link_job: 'linked to job',
  record_decision: 'decision recorded',
  send_for_review: 'sent for review',
  review: 'reviewed',
  reopen: 'reopened',
  cancel: 'cancelled',
  complete: 'completed',
  archive: 'archived',
  create: 'created',
  update: 'updated',
  update_details: 'details changed',
  add: 'added',
  end: 'ended',
  add_step: 'step added',
  update_step: 'step changed',
  resolution_attached: 'resolution attached',
  document_generated: 'document generated',
  family_created: 'document started',
  read: 'viewed',
};

/** A role's name as the app writes it everywhere: tables, dropdowns and History lines. */
export const ROLE_NAMES: Record<RelationshipRole, string> = {
  director: 'Director',
  member: 'Member (shareholder)',
  secretary: 'Secretary',
  manager: 'Manager',
  auditor: 'Auditor',
  other: 'Other',
};

/**
 * The label tables as plain data, for the server's search: it turns them into one SQL expression
 * so a search never has to read every stored action first.
 */
export const AUDIT_LABEL_TABLES = {
  actions: AUDIT_ACTION_LABELS,
  entities: AUDIT_ENTITY_LABELS,
  verbs: AUDIT_VERBS,
} as const;

/** Turns an identifier such as "draft_saved" or "fullName" into sentence case. */
export function sentenceCase(text: string) {
  const words = text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replaceAll(/[._]+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Whether a stored audit row records a file the app made rather than one a person uploaded: both
 * are stored as `document.stored`; generated ones carry `generated` (or, written before that
 * marker, a `generationId`) in their detail.
 */
export function isGeneratedDocument(action: string, detail: unknown) {
  if (action !== 'document.stored' || !detail || typeof detail !== 'object') return false;
  const d = detail as Record<string, unknown>;
  return d.generated === true || typeof d.generationId === 'string';
}
export const GENERATED_DOCUMENT_LABEL = 'Document generated';

/** The label for an Audit log row: its action, or "Document generated" for a file the app made. */
export function auditEntryLabel(entry: { action: string; generated?: boolean }) {
  return entry.generated ? GENERATED_DOCUMENT_LABEL : auditActionLabel(entry.action);
}

/** A readable, sentence-case label for a stored audit action such as "assembly_version.draft_saved". */
export function auditActionLabel(action: string) {
  if (AUDIT_ACTION_LABELS[action]) return AUDIT_ACTION_LABELS[action];
  const dot = action.indexOf('.');
  if (dot < 0) return sentenceCase(action);
  const entity = AUDIT_ENTITY_LABELS[action.slice(0, dot)];
  const rest = action.slice(dot + 1);
  const verb = AUDIT_VERBS[rest] || sentenceCase(rest).toLowerCase();
  return entity ? `${entity} ${verb}` : sentenceCase(action);
}
