import { sql, type SQL } from 'drizzle-orm';
import { db } from '../db';
import { listOfficerEvents } from '../repository';
import { assertCompany } from '../../domain/access';
import type { Actor } from '../../domain/model';
import type { AuditEntryView } from '../../domain/resolution/records';
import {
  COMPANY_ADDRESS_GROUPS,
  COMPANY_ADDRESS_LABELS,
  COMPANY_PARTICULAR_LABELS,
} from '../../domain/ar1/company';
import { SHARE_ENTRY_LABELS, type ShareEntryKind } from '../../domain/ar1/shares';
import { AUDIT_PAGE_MAX, queryAudit } from './audit';

/** One line of a company's History tab: what changed, in plain words, when and by whom. */
export type HistoryEntry = {
  id: string;
  /** UTC ISO timestamp; shown as a Kuala Lumpur day heading and time. */
  at: string;
  change: string;
  area: HistoryArea;
  by: string;
};
export type HistoryArea =
  | 'Company'
  | 'Particulars'
  | 'Branches'
  | 'People'
  | 'Shares'
  | 'Charges'
  | 'Annual returns'
  | 'Resolutions'
  | 'Documents'
  | 'Resolution settings';
export const HISTORY_AREAS: HistoryArea[] = [
  'Company',
  'Particulars',
  'Branches',
  'People',
  'Shares',
  'Charges',
  'Annual returns',
  'Resolutions',
  'Documents',
  'Resolution settings',
];

/** The most entries the tab loads; older changes stay in the Audit log. */
export const HISTORY_MAX = 1000;

/** What the History line names: a person, a document, a resolution, a charge or a share entry. */
export type HistorySubject = {
  name?: string;
  role?: string;
  shareKind?: ShareEntryKind;
  shares?: string;
};

const ROLE_NAMES: Record<string, string> = {
  director: 'director',
  secretary: 'secretary',
  member: 'member',
  manager: 'manager',
  auditor: 'auditor',
  other: 'other officer',
};

/** Actions that read or export rather than change the company. */
const NOT_CHANGES = new Set([
  'document.download',
  'audit.exported',
  'document_generation.downloaded',
  'relationship.projection_skipped',
]);

const CASE_VERBS: Record<string, string> = {
  created: 'started',
  family_created: 'document started',
  create: 'started',
  save_answers: 'answers saved',
  update_details: 'details changed',
  set_selection: 'wording changed',
  set_citation: 'citation changed',
  record_decision: 'decision recorded',
  send_for_review: 'sent for review',
  review: 'reviewed',
  reopen: 'reopened',
  cancel: 'cancelled',
  complete: 'completed',
  archive: 'archived',
  add_step: 'step added',
  update_step: 'step changed',
  resolution_attached: 'resolution attached',
  document_generated: 'document generated',
};

const GENERATION_VERBS: Record<string, string> = {
  created: 'requested',
  ready: 'generated',
  failed: 'could not be generated',
  reviewed: 'reviewed',
  execution_recorded: 'signed copy recorded',
};

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const list = (items: string[]) =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
const count = (shares: string | undefined) => {
  if (!shares || !/^\d+$/.test(shares)) return '';
  return BigInt(shares).toLocaleString('en');
};

/** The particulars a profile change touched, as field names ("registered office and email"). */
export function particularFields(changes: AuditEntryView['changes']): string[] {
  const names = new Set<string>();
  const keys: string[] = [];
  for (const change of changes) {
    const [top, key] = change.path.split('.');
    if (top !== 'particulars') continue;
    // A first save diffs against nothing, so the whole particulars object is one change.
    if (key) keys.push(key);
    else if (change.after && typeof change.after === 'object')
      keys.push(...Object.keys(change.after));
  }
  for (const key of keys) {
    const group = COMPANY_ADDRESS_GROUPS.find((g) => key.startsWith(g));
    const label = key.endsWith('AtRegistered')
      ? 'where records are kept'
      : group
        ? COMPANY_ADDRESS_LABELS[group]
        : (COMPANY_PARTICULAR_LABELS[key as keyof typeof COMPANY_PARTICULAR_LABELS] ?? key);
    names.add(lower(label));
  }
  return [...names];
}

/**
 * One audit entry as a History line, or null when it is not a change to the company (a
 * download, an export). Pure, so every wording is tested without a database.
 */
export function describeChange(
  entry: Pick<AuditEntryView, 'action' | 'changes'>,
  subject: HistorySubject = {},
): { change: string; area: HistoryArea } | null {
  const { action } = entry;
  if (NOT_CHANGES.has(action) || action.startsWith('preferences.')) return null;
  const dot = action.indexOf('.');
  const kind = dot < 0 ? action : action.slice(0, dot);
  const verb = dot < 0 ? '' : action.slice(dot + 1);
  const name = subject.name?.trim() || '';
  const role = subject.role ? (ROLE_NAMES[subject.role] ?? subject.role) : '';
  const as = (person: string, text: string) => (person ? `${person} ${text}` : sentence(text));
  switch (kind) {
    case 'company':
      if (verb === 'created') return { change: 'Company created', area: 'Company' };
      if (verb === 'opening_review')
        return { change: 'Opening record reviewed', area: 'Particulars' };
      if (verb === 'share_register_term_reconciled')
        return { change: 'Member dates matched to the share register', area: 'People' };
      break;
    case 'company_profile': {
      if (verb === 'set_particulars') {
        const fields = particularFields(entry.changes);
        return {
          change: fields.length ? sentence(`${list(fields)} changed`) : 'Particulars changed',
          area: 'Particulars',
        };
      }
      if (verb === 'set_branches') return { change: 'Branches changed', area: 'Branches' };
      if (verb === 'set_share_classes') return { change: 'Share classes changed', area: 'Shares' };
      if (verb === 'set_citation')
        return { change: 'Constitution citation changed', area: 'Resolution settings' };
      if (verb === 'set_custom')
        return { change: 'Company custom value changed', area: 'Resolution settings' };
      break;
    }
    case 'director':
      if (verb === 'added') return { change: as(name, 'appointed as director'), area: 'People' };
      if (verb === 'ended') return { change: as(name, 'ceased as director'), area: 'People' };
      break;
    case 'relationship': {
      const what = role || 'officer';
      if (verb === 'added' || verb === 'projected' || verb === 'carried_from_share_register')
        return { change: as(name, `added as ${what}`), area: 'People' };
      if (verb === 'ended' || verb === 'projection_removed')
        return { change: as(name, `ended as ${what}`), area: 'People' };
      if (verb === 'restored') return { change: as(name, `restored as ${what}`), area: 'People' };
      if (verb === 'capacity_set')
        return { change: as(name, `capacity changed as ${what}`), area: 'People' };
      if (verb === 'appointment_set')
        return { change: as(name, 'director designation recorded'), area: 'People' };
      break;
    }
    case 'person':
      if (verb === 'created' || verb === 'projected' || verb === 'carried_from_share_register')
        return { change: as(name, 'added to people'), area: 'People' };
      return { change: as(name, 'details changed'), area: 'People' };
    case 'share_entry': {
      const label = subject.shareKind ? SHARE_ENTRY_LABELS[subject.shareKind] : 'Share entry';
      const shares = count(subject.shares);
      const what = shares ? `${label} of ${shares} shares` : label;
      if (verb === 'recorded') return { change: `${what} recorded`, area: 'Shares' };
      if (verb === 'correction_recorded')
        return { change: `Correction to ${lower(what)} recorded`, area: 'Shares' };
      if (verb === 'posted') return { change: `${what} posted`, area: 'Shares' };
      if (verb === 'withdrawn') return { change: `${what} withdrawn`, area: 'Shares' };
      break;
    }
    case 'charge': {
      const what = name ? `Charge with ${name}` : 'Charge';
      if (verb === 'recorded') return { change: `${what} recorded`, area: 'Charges' };
      if (verb === 'discharged') return { change: `${what} discharged`, area: 'Charges' };
      if (verb === 'updated') return { change: `${what} corrected`, area: 'Charges' };
      break;
    }
    case 'annual_return': {
      const what = name ? `Annual return ${name}` : 'Annual return';
      const verbs: Record<string, string> = {
        started: 'started',
        answers_saved: 'answers saved',
        blank_uploaded: 'blank workbook uploaded',
        workbook_created: 'workbook created',
        downloaded: 'downloaded',
      };
      return { change: `${what} ${verbs[verb] ?? 'changed'}`, area: 'Annual returns' };
    }
    case 'resolution_case': {
      const what = name ? `Resolution "${name}"` : 'Resolution';
      return { change: `${what} ${CASE_VERBS[verb] ?? 'changed'}`, area: 'Resolutions' };
    }
    case 'document':
      if (verb === 'stored')
        return { change: name ? `${name} uploaded` : 'Document uploaded', area: 'Documents' };
      break;
    case 'document_generation': {
      const what = name ? `Document "${name}"` : 'Document';
      return { change: `${what} ${GENERATION_VERBS[verb] ?? 'changed'}`, area: 'Documents' };
    }
  }
  return { change: sentence(action.replace(/[._]+/g, ' ')), area: 'Company' };
}

function sentence(text: string) {
  const t = text.trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * Autosaves and repeated edits by one person read as one line: consecutive entries with the
 * same words, by the same person on the same day, keep only the latest.
 */
export function collapseRepeats(entries: HistoryEntry[], day: (at: string) => string) {
  const out: HistoryEntry[] = [];
  for (const entry of entries) {
    const last = out.at(-1);
    if (
      last &&
      last.change === entry.change &&
      last.by === entry.by &&
      day(last.at) === day(entry.at)
    )
      continue;
    out.push(entry);
  }
  return out;
}

const klDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kuala_Lumpur',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const dayOf = (at: string) => klDay.format(new Date(at));

const ids = (values: string[]) =>
  sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  );

/** Names for the records the entries point at, read in one query per kind of record. */
async function subjects(companyId: string, entries: AuditEntryView[]) {
  const by = (test: (e: AuditEntryView) => boolean) => [
    ...new Set(entries.filter(test).map((e) => e.entityId)),
  ];
  const prefix = (p: string) => (e: AuditEntryView) => e.action.startsWith(p);
  const out = new Map<string, HistorySubject>();
  const read = async <R extends { id: string }>(
    wanted: string[],
    query: (list: SQL) => SQL,
    map: (row: R) => HistorySubject,
  ) => {
    if (!wanted.length) return;
    for (const row of db.all<R>(query(ids(wanted)))) out.set(row.id, map(row));
  };
  // Every lookup is limited to this company, so a stray id can never name another company's record.
  await read<{ id: string; name: string; role: string }>(
    by(prefix('relationship.')),
    (l) => sql`SELECT r.id, p.full_name AS name, r.role FROM company_relationships r
      JOIN people p ON p.id = r.person_id WHERE r.company_id = ${companyId} AND r.id IN (${l})`,
    (r) => ({ name: r.name, role: r.role }),
  );
  await read<{ id: string; name: string }>(
    by((e) => e.action.startsWith('director.') || e.action.startsWith('person.')),
    (l) => sql`SELECT p.id, p.full_name AS name FROM people p WHERE p.id IN (${l})
      AND EXISTS (SELECT 1 FROM company_relationships r
        WHERE r.person_id = p.id AND r.company_id = ${companyId})`,
    (r) => ({ name: r.name }),
  );
  await read<{ id: string; kind: ShareEntryKind; shares: string }>(
    by(prefix('share_entry.')),
    (l) => sql`SELECT id, json_extract(data, '$.kind') AS kind,
      json_extract(data, '$.shares') AS shares FROM share_entries
      WHERE company_id = ${companyId} AND id IN (${l})`,
    (r) => ({ shareKind: r.kind, shares: String(r.shares) }),
  );
  await read<{ id: string; name: string }>(
    by(prefix('charge.')),
    (l) => sql`SELECT id, json_extract(data, '$.chargee') AS name FROM charges
      WHERE company_id = ${companyId} AND id IN (${l})`,
    (r) => ({ name: r.name }),
  );
  await read<{ id: string; name: string }>(
    by(prefix('resolution_case.')),
    (l) => sql`SELECT id, json_extract(data, '$.title') AS name FROM resolution_cases
      WHERE company_id = ${companyId} AND id IN (${l})`,
    (r) => ({ name: r.name }),
  );
  await read<{ id: string; name: string }>(
    by(prefix('document.')),
    (l) => sql`SELECT id, json_extract(data, '$.title') AS name FROM documents
      WHERE company_id = ${companyId} AND id IN (${l})`,
    (r) => ({ name: r.name }),
  );
  await read<{ id: string; name: string }>(
    by(prefix('document_generation.')),
    (l) => sql`SELECT g.id, json_extract(c.data, '$.title') AS name FROM document_generations g
      JOIN resolution_cases c ON c.id = g.case_id
      WHERE g.company_id = ${companyId} AND g.id IN (${l})`,
    (r) => ({ name: r.name ?? undefined }),
  );
  await read<{ id: string; name: string }>(
    by(prefix('annual_return.')),
    (l) => sql`SELECT id, substr(return_date, 1, 4) AS name FROM annual_returns
      WHERE company_id = ${companyId} AND id IN (${l})`,
    (r) => ({ name: r.name }),
  );
  return out;
}

/**
 * Every change to one company, newest first, in plain words. The rows are the Audit log's rows
 * for that company, read through the same visibility rules (`queryAudit`). Someone who cannot
 * read the Audit log sees the director appointments and cessations the tab always showed.
 */
export async function companyHistory(actor: Actor, companyId: string) {
  assertCompany(actor, companyId);
  if (!actor.capabilities.includes('view_audit')) {
    const events = await listOfficerEvents(companyId);
    const entries: HistoryEntry[] = events
      .map((e) => ({
        id: e.id,
        at: e.recordedAt,
        change: `${e.personName} ${e.route === 'appointment' ? 'appointed as director' : 'ceased as director'}`,
        area: 'People' as const,
        by: '',
      }))
      .sort((a, b) => b.at.localeCompare(a.at));
    return { entries, truncated: false };
  }
  const rows: AuditEntryView[] = [];
  let cursor: string | undefined;
  do {
    const page = await queryAudit(actor, { companyId }, { cursor, limit: AUDIT_PAGE_MAX });
    rows.push(...page.entries);
    cursor = page.nextCursor ?? undefined;
  } while (cursor && rows.length < HISTORY_MAX);
  const names = await subjects(companyId, rows);
  const entries: HistoryEntry[] = [];
  for (const row of rows) {
    const line = describeChange(row, names.get(row.entityId));
    if (line) entries.push({ id: row.id, at: row.at, by: row.actorName, ...line });
  }
  return { entries: collapseRepeats(entries, dayOf), truncated: Boolean(cursor) };
}
