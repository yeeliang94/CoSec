import { and, eq, inArray } from 'drizzle-orm';
import { readSnapshot, type Transaction } from '../db';
import * as s from '../schema';
import { getSettings, listCompanyIds } from '../repository';
import { readCase } from '../resolution/shared';
import { readProfile } from './profile';
import { companyRelationships, directorsAsAt } from './relationships';
import { lockCompany, systemActor, visiblePersonIds } from './scope';
import { assertCompany, DomainError, today } from '../../domain/access';
import type { Actor } from '../../domain/model';
import type {
  Answers,
  CitationKey,
  FieldDefinition,
  PersonSnapshot,
  RelationshipRole,
  ResolutionCase,
  ResolutionContext,
} from '../../domain/resolution/model';
import { CITATION_KEYS } from '../../domain/resolution/model';
import { isCalendarDate, resolveValues, valueAt } from '../../domain/resolution/records';
import { templateParticulars } from '../../domain/resolution/particulars';
import {
  ASSEMBLY_KEY,
  formatLongDate,
  type CaseAnswers,
  type Unit,
} from '../../domain/resolution/values';

const roleLabel: Record<RelationshipRole, string> = {
  director: 'Director',
  member: 'Member',
  secretary: 'Secretary',
  manager: 'Manager',
  auditor: 'Auditor',
  other: '',
};
const PROPOSED_LIMIT = 1000;

/**
 * The authorised as-at record view a resolution template may bind to. Directors come from posted
 * officer events; members from the company's member relationships in effect on the as-at date. Without `tx` it opens its own
 * read-only snapshot so every read comes from one consistent state; with `tx` it reads in the caller's.
 */
export async function loadResolutionContext(
  actor: Actor,
  caseId: string,
  asAt: string,
  tx?: Transaction,
): Promise<ResolutionContext> {
  if (!isCalendarDate(asAt)) throw new DomainError('Choose a valid as-at date.');
  if (!tx) return readSnapshot((own) => readContext(actor, caseId, asAt, own, false));
  return readContext(actor, caseId, asAt, tx, true);
}

async function readContext(
  actor: Actor,
  caseId: string,
  asAt: string,
  tx: Transaction,
  callerHoldsLock: boolean,
): Promise<ResolutionContext> {
  const resolutionCase = await readCase(actor, caseId, tx);
  const companyId = resolutionCase.companyId;
  assertCompany(actor, companyId);
  const company = callerHoldsLock
    ? await lockCompany(companyId, tx)
    : (await tx.select().from(s.companies).where(eq(s.companies.id, companyId)))[0]?.data;
  if (!company) throw new DomainError('Company access is unavailable.', 'NOT_FOUND', 404);
  const profile = await readProfile(companyId, tx);
  const settings = await getSettings(tx);
  const relationships = await companyRelationships(companyId, tx);
  const directors = await directorsAsAt(companyId, asAt, tx, relationships);
  const inEffect = (r: (typeof relationships)[number]) =>
    !(r.startDate && r.startDate > asAt) && !(r.endDate && r.endDate <= asAt);

  const members = new Map<string, PersonSnapshot>();
  for (const r of relationships)
    if (r.role === 'member' && inEffect(r) && !members.has(r.personId))
      members.set(r.personId, {
        id: r.personId,
        name: r.personName,
        capacity: r.capacity || roleLabel.member,
        appointedOn: r.startDate,
        ceasedOn: r.endDate,
      });

  // Directors first so their snapshot (from events) wins over other roles of the same person.
  const companyPeople = new Map<string, PersonSnapshot>(directors.map((d) => [d.id, d]));
  for (const r of relationships) {
    if (companyPeople.has(r.personId)) continue;
    if (!inEffect(r)) continue;
    if (r.role === 'director') continue; // directors as-at already come from officer events
    companyPeople.set(r.personId, {
      id: r.personId,
      name: r.personName,
      capacity: r.capacity || roleLabel[r.role as RelationshipRole] || '',
      appointedOn: r.startDate,
      ceasedOn: r.endDate,
    });
  }

  // Only an individual can be a director. Besides the people the actor may see, the people this
  // resolution's person questions already name stay on offer, when someone working on the case
  // could legitimately choose them (for example a new person created by whoever chose them).
  const visible = await visiblePersonIds(actor, { limit: PROPOSED_LIMIT, kind: 'individual' }, tx);
  const answered = (await answeredPeople(resolutionCase, tx)).filter((id) => !visible.includes(id));
  const answeredVisible = answered.length
    ? await visiblePersonIds(actor, { ids: answered, kind: 'individual' }, tx)
    : [];
  // People on offer only through the case: the actor sees their name and nothing else.
  const throughCase = new Set(
    await reachableThroughCase(
      resolutionCase,
      answered.filter((id) => !answeredVisible.includes(id)),
      tx,
    ),
  );
  const proposedIds = [...visible, ...answeredVisible, ...throughCase];
  const proposedRows = proposedIds.length
    ? await tx
        .select({ id: s.people.id, name: s.people.fullName, data: s.people.data })
        .from(s.people)
        .where(inArray(s.people.id, proposedIds))
    : [];
  const proposedPeople: PersonSnapshot[] = proposedRows
    .filter((p) => (p.data.kind ?? 'individual') === 'individual')
    .map((p) => ({ id: p.id, name: p.name, capacity: '', appointedOn: null, ceasedOn: null }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const secretaries = new Map<string, PersonSnapshot>();
  for (const r of relationships)
    if (r.role === 'secretary' && inEffect(r) && !secretaries.has(r.personId))
      secretaries.set(r.personId, {
        id: r.personId,
        name: r.personName,
        capacity: r.capacity || roleLabel.secretary,
        appointedOn: r.startDate,
        ceasedOn: r.endDate,
      });

  // Particulars and other directorships for everyone a selector may offer, as at the record date.
  const pools = [
    directors,
    [...members.values()],
    [...companyPeople.values()],
    [...secretaries.values()],
    proposedPeople.filter((p) => !throughCase.has(p.id)),
  ];
  const personIds = [...new Set(pools.flat().map((p) => p.id))];
  const people = new Map(proposedRows.map((r) => [r.id, r.data]));
  const missingPersonIds = personIds.filter((id) => !people.has(id));
  if (missingPersonIds.length) {
    for (const r of await tx
      .select({ id: s.people.id, data: s.people.data })
      .from(s.people)
      .where(inArray(s.people.id, missingPersonIds)))
      people.set(r.id, r.data);
  }
  const elsewhere = await otherDirectorships(actor, companyId, personIds, asAt, tx);
  const enrich = (p: PersonSnapshot): PersonSnapshot => {
    const person = people.get(p.id);
    if (!person) return p;
    const lines = [
      ...(elsewhere.get(p.id) ?? []),
      ...(person.otherDirectorships ?? [])
        .filter((d) => !(d.appointedOn && d.appointedOn > asAt))
        .map((d) => directorshipLine(d.companyName, d.appointedOn, d.ceasedOn)),
    ];
    const particulars = templateParticulars(person, asAt);
    return {
      ...p,
      ...(Object.keys(particulars).length ? { particulars } : {}),
      ...(lines.length ? { otherDirectorships: lines.join('\n') } : {}),
      ...(person.email?.trim() ? { email: person.email.trim() } : {}),
    };
  };

  const citations: Partial<Record<CitationKey, string>> = {};
  for (const key of CITATION_KEYS) {
    const value = valueAt(profile.citations[key], asAt);
    if (typeof value === 'string') citations[key] = value;
  }
  return {
    asAt,
    preparedOn: today(),
    firm: {
      name: settings.firmName,
      registrationNumber: settings.firmRegistrationNumber ?? '',
      address: settings.firmAddress ?? '',
      phone: settings.firmPhone ?? '',
      email: settings.firmEmail ?? '',
    },
    company: {
      id: company.id,
      name: company.name,
      registrationNumber: company.registrationNumber,
      address: company.address,
      incorporationDate: company.incorporationDate,
      financialYearEnd: company.financialYearEnd,
      revision: company.revision,
      profileRevision: profile.revision,
      citations,
      custom: resolveValues(profile.customValues, asAt),
    },
    case: {
      id: resolutionCase.id,
      kind: resolutionCase.kind,
      title: resolutionCase.title,
      revision: resolutionCase.revision,
      instructionDate: resolutionCase.instructionDate,
      resolutionDate: resolutionCase.resolutionDate,
      effectiveDate: resolutionCase.effectiveDate,
      custom: resolveValues(resolutionCase.customValues, asAt),
    },
    directors: directors.map(enrich),
    members: [...members.values()].map(enrich).sort((a, b) => a.name.localeCompare(b.name)),
    companyPeople: [...companyPeople.values()]
      .map(enrich)
      .sort((a, b) => a.name.localeCompare(b.name)),
    secretaries: [...secretaries.values()].map(enrich).sort((a, b) => a.name.localeCompare(b.name)),
    proposedPeople: proposedPeople.map((p) => (throughCase.has(p.id) ? p : enrich(p))),
  };
}

/**
 * The people a resolution's proposed-person questions name: the answers to its person questions
 * (and per-row person answers of people still selected), plus the person making a declaration.
 * Free text and other answers are never read as person ids.
 */
async function answeredPeople(rc: ResolutionCase, tx: Transaction) {
  const ids = new Set<string>(rc.signers.subject ?? []);
  if (rc.selection) {
    const units = await templateUnits(rc.selection, tx);
    for (const id of referencedPeople(units, rc.answers)) ids.add(id);
  }
  return [...ids].slice(0, 500);
}

/** The field definitions of a case's pinned layout and wording, as template units. */
async function templateUnits(
  selection: NonNullable<ResolutionCase['selection']>,
  tx: Transaction,
): Promise<Unit[]> {
  const [assembly] = await tx
    .select({ data: s.resolutionAssemblyVersions.data })
    .from(s.resolutionAssemblyVersions)
    .where(eq(s.resolutionAssemblyVersions.id, selection.assemblyVersionId));
  const versionIds = selection.clauses.map((c) => c.clauseVersionId);
  const versions = new Map(
    versionIds.length
      ? (
          await tx
            .select({ id: s.clauseTemplateVersions.id, data: s.clauseTemplateVersions.data })
            .from(s.clauseTemplateVersions)
            .where(inArray(s.clauseTemplateVersions.id, versionIds))
        ).map((r) => [r.id, r.data.fields])
      : [],
  );
  return [
    { key: ASSEMBLY_KEY, name: '', fields: assembly?.data.fields ?? [] },
    ...selection.clauses.map((c) => ({
      key: c.key,
      name: '',
      fields: versions.get(c.clauseVersionId) ?? [],
    })),
  ];
}

/** Person ids held by proposed-person questions, read through the field definitions. */
export function referencedPeople(units: Unit[], answers: CaseAnswers): string[] {
  const shared = new Map<string, FieldDefinition>();
  for (const unit of units)
    for (const field of unit.fields)
      if ((field.scope === 'case' || unit.key === ASSEMBLY_KEY) && !shared.has(field.id))
        shared.set(field.id, field);
  const lookup = (unitKey: string, fieldId: string) => {
    const local = units.find((u) => u.key === unitKey)?.fields.find((f) => f.id === fieldId);
    if (local && local.scope === 'clause' && unitKey !== ASSEMBLY_KEY)
      return { def: local, bag: answers.clauses[unitKey] };
    const def = shared.get(fieldId);
    return def ? { def, bag: answers.shared } : null;
  };
  const strings = (value: unknown): string[] =>
    typeof value === 'string'
      ? [value]
      : Array.isArray(value)
        ? value.filter((v): v is string => typeof v === 'string')
        : [];
  const ids = new Set<string>();
  const visit = (unitKey: string, def: FieldDefinition, bag: Answers | undefined) => {
    if (def.source.kind !== 'question' || def.record?.context !== 'proposedPerson') return;
    if (def.valueType !== 'recordReference' && def.valueType !== 'recordList') return;
    const raw = bag && Object.hasOwn(bag, def.id) ? bag[def.id] : undefined;
    if (!def.repeatScope) {
      strings(raw).forEach((id) => ids.add(id));
      return;
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    // Rows are keyed by the people of the list they repeat over; stale rows are ignored.
    const list = lookup(unitKey, def.repeatScope);
    const selected = new Set(list ? strings(list.bag?.[list.def.id]) : []);
    for (const [rowId, value] of Object.entries(raw))
      if (selected.has(rowId)) strings(value).forEach((id) => ids.add(id));
  };
  for (const def of shared.values()) visit(ASSEMBLY_KEY, def, answers.shared);
  for (const unit of units)
    if (unit.key !== ASSEMBLY_KEY)
      for (const field of unit.fields)
        if (field.scope === 'clause') visit(unit.key, field, answers.clauses[unit.key]);
  return [...ids];
}

/**
 * Of these people (not visible to the actor), the ones someone working on the case could
 * legitimately choose: visible to an active user who created, owns or acted on the case. Every save checks a chosen person against the saver's offered list.
 */
async function reachableThroughCase(rc: ResolutionCase, ids: string[], tx: Transaction) {
  if (!ids.length) return [];
  const actorIds = [...new Set([rc.createdBy, rc.ownerId, ...rc.history.map((h) => h.actorId)])];
  const participants = (
    await tx
      .select({ id: s.user.id, active: s.user.active })
      .from(s.user)
      .where(inArray(s.user.id, actorIds))
  ).filter((u) => u.active);
  const found = new Set<string>();
  const companyIds = await listCompanyIds(tx);
  for (const user of participants) {
    const left = ids.filter((id) => !found.has(id));
    if (!left.length) break;
    const as: Actor = { ...systemActor, id: user.id, companyIds };
    for (const id of await visiblePersonIds(as, { ids: left, kind: 'individual' }, tx))
      found.add(id);
  }
  return [...found];
}

function directorshipLine(company: string, appointedOn: string | null, ceasedOn: string | null) {
  const dates = [
    appointedOn ? `appointed ${formatLongDate(appointedOn)}` : '',
    ceasedOn ? `ceased ${formatLongDate(ceasedOn)}` : '',
  ].filter(Boolean);
  return dates.length ? `${company} (${dates.join(', ')})` : company;
}

/**
 * Director appointments of these people at other companies the actor can see, in effect on the
 * as-at date or ended before it. Companies outside the actor's access are never named.
 */
async function otherDirectorships(
  actor: Actor,
  companyId: string,
  personIds: string[],
  asAt: string,
  tx: Transaction,
) {
  const out = new Map<string, string[]>();
  const companyIds = actor.companyIds.filter((id) => id !== companyId);
  if (!personIds.length || !companyIds.length) return out;
  const rows = (
    await tx
      .select({ data: s.companyRelationships.data })
      .from(s.companyRelationships)
      .where(
        and(
          inArray(s.companyRelationships.personId, personIds),
          inArray(s.companyRelationships.companyId, companyIds),
          eq(s.companyRelationships.role, 'director'),
        ),
      )
  )
    .map((r) => r.data)
    .filter((r) => !(r.startDate && r.startDate > asAt));
  if (!rows.length) return out;
  const names = new Map(
    (
      await tx
        .select({ id: s.companies.id, data: s.companies.data })
        .from(s.companies)
        .where(inArray(s.companies.id, [...new Set(rows.map((r) => r.companyId))]))
    ).map((c) => [c.id, c.data.name]),
  );
  for (const r of rows.sort((a, b) => (a.startDate ?? '').localeCompare(b.startDate ?? ''))) {
    const name = names.get(r.companyId);
    if (!name) continue;
    const ended = r.endDate && r.endDate <= asAt ? r.endDate : null;
    out.set(r.personId, [
      ...(out.get(r.personId) ?? []),
      directorshipLine(name, r.startDate, ended),
    ]);
  }
  return out;
}
