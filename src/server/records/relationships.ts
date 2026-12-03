import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { db, readSnapshot, transaction, type Transaction } from '../db';
import * as s from '../schema';
import { insertOfficerEvent, listOfficerEvents, prior, remember, requestKey } from '../repository';
import { auditChange } from '../resolution/shared';
import {
  assertPersonVisible,
  companyEvidence,
  lockCompany,
  personUnavailable,
  systemActor,
} from './scope';
import { assertCompany, DomainError, today } from '../../domain/access';
import { officersAt } from '../../domain/officers';
import type { Actor, OfficerEvent } from '../../domain/model';
import type {
  CompanyRelationship,
  DatedAppointment,
  DirectorDesignation,
  Person,
  PersonSnapshot,
  RelationshipRole,
} from '../../domain/resolution/model';
import { directorIntervals, directorRelationshipId } from '../../domain/resolution/records';
import { effectiveEntries } from '../../domain/ar1/shares';
import { readShareEntries } from './shares';

export type ProjectionResult = {
  peopleCreated: string[];
  relationshipsCreated: string[];
  relationshipsUpdated: string[];
  /** Existing people not linked because this company's events name them differently. */
  peopleSkipped: string[];
};

/**
 * Brings the company's director relationships in line with its posted officer events. Officer
 * event person ids become people ids unchanged; people are never merged by name, and an existing
 * person's (possibly corrected) name is never overwritten. An existing person who is not yet
 * related to this company is linked only when every one of this company's events names them
 * exactly as the person record does; otherwise the link is skipped and flagged in the audit. The
 * caller holds the company row lock.
 */
export async function syncDirectorProjection(
  companyId: string,
  tx: Transaction,
): Promise<ProjectionResult> {
  const result: ProjectionResult = {
    peopleCreated: [],
    relationshipsCreated: [],
    relationshipsUpdated: [],
    peopleSkipped: [],
  };
  const events = await listOfficerEvents(companyId, tx);
  if (!events.length) return result;
  const intervals = directorIntervals(events);
  const now = new Date().toISOString();
  // Sorted so concurrent projections of different companies insert shared ids in the same order.
  const personIds = [...new Set(events.map((e) => e.personId))].sort();
  const existingNames = new Map(
    (
      await tx
        .select({ id: s.people.id, fullName: s.people.fullName })
        .from(s.people)
        .where(inArray(s.people.id, personIds))
    ).map((r) => [r.id, r.fullName] as const),
  );
  for (const personId of personIds) {
    if (existingNames.has(personId)) continue;
    const latest = events
      .filter((e) => e.personId === personId)
      .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))
      .at(-1)!;
    const person: Person = {
      id: personId,
      fullName: latest.personName,
      nameHistory: [],
      email: null,
      notes: '',
      customValues: {},
      createdBy: systemActor.id,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    };
    // Another company's projection may already have inserted the same id; the first insert wins.
    await tx
      .insert(s.people)
      .values({ id: personId, fullName: person.fullName, revision: 1, data: person })
      .onConflictDoNothing({ target: s.people.id });
    const [stored] = await tx
      .select({ fullName: s.people.fullName, data: s.people.data })
      .from(s.people)
      .where(eq(s.people.id, personId));
    if (stored.data.createdBy !== systemActor.id || stored.data.createdAt !== now) {
      existingNames.set(personId, stored.fullName);
      continue;
    }
    result.peopleCreated.push(personId);
    await auditChange(tx, systemActor, {
      companyId: null,
      scopeCompanyIds: [companyId],
      entityType: 'person',
      entityId: personId,
      action: 'person.projected',
      before: null,
      after: person,
      detail: { source: 'officer_events', companyId },
    });
  }
  // Re-check at posting time: an existing person only joins this company when this company's
  // events agree with the person's recorded name. A guessed id from another company never links.
  const existingIds = [...existingNames.keys()];
  const related = new Set(
    existingIds.length
      ? (
          await tx
            .selectDistinct({ personId: s.companyRelationships.personId })
            .from(s.companyRelationships)
            .where(
              and(
                eq(s.companyRelationships.companyId, companyId),
                inArray(s.companyRelationships.personId, existingIds),
              ),
            )
        ).map((r) => r.personId)
      : [],
  );
  const skipped = new Set(
    existingIds.filter(
      (personId) =>
        !related.has(personId) &&
        events.some((e) => e.personId === personId && e.personName !== existingNames.get(personId)),
    ),
  );
  for (const personId of [...skipped].sort()) {
    result.peopleSkipped.push(personId);
    const officerEventIds = events.filter((e) => e.personId === personId).map((e) => e.id);
    const [flagged] = await tx
      .select({ id: s.auditEvents.id })
      .from(s.auditEvents)
      .where(
        and(
          eq(s.auditEvents.entityType, 'person'),
          eq(s.auditEvents.subjectId, personId),
          eq(s.auditEvents.companyId, companyId),
          eq(s.auditEvents.action, 'relationship.projection_skipped'),
        ),
      )
      .limit(1);
    if (flagged) continue;
    await auditChange(tx, systemActor, {
      companyId,
      entityType: 'person',
      entityId: personId,
      action: 'relationship.projection_skipped',
      detail: {
        reason:
          'Officer events name this person differently from the existing person record; the director link was not created. Review the identity.',
        officerEventIds,
      },
    });
  }
  const current = new Map(
    (
      await tx
        .select()
        .from(s.companyRelationships)
        .where(
          and(
            eq(s.companyRelationships.companyId, companyId),
            eq(s.companyRelationships.role, 'director'),
          ),
        )
    ).map((r) => [r.id, r.data]),
  );
  const evidenceByEvent = new Map(events.map((e) => [e.id, e.evidenceIds]));
  for (const interval of intervals) {
    const id = directorRelationshipId(interval.appointmentEventId);
    const evidenceIds = [
      ...new Set(interval.officerEventIds.flatMap((e) => evidenceByEvent.get(e) ?? [])),
    ];
    const existing = current.get(id);
    if (!existing) {
      if (skipped.has(interval.personId)) continue;
      const relationship: CompanyRelationship = {
        id,
        companyId,
        personId: interval.personId,
        role: 'director',
        capacity: '',
        startDate: interval.startDate,
        endDate: interval.endDate,
        projectedFrom: { officerEventIds: interval.officerEventIds },
        evidenceIds,
        createdBy: systemActor.id,
        createdAt: now,
        revision: 1,
      };
      await tx.insert(s.companyRelationships).values({
        id,
        companyId,
        personId: interval.personId,
        role: 'director',
        revision: 1,
        data: relationship,
      });
      result.relationshipsCreated.push(id);
      await auditChange(tx, systemActor, {
        companyId,
        entityType: 'company_relationship',
        entityId: id,
        action: 'relationship.projected',
        before: null,
        after: relationship,
        detail: { officerEventIds: interval.officerEventIds },
      });
      continue;
    }
    const next: CompanyRelationship = {
      ...existing,
      personId: interval.personId,
      startDate: interval.startDate,
      endDate: interval.endDate,
      projectedFrom: { officerEventIds: interval.officerEventIds },
      evidenceIds,
    };
    if (JSON.stringify(next) === JSON.stringify(existing)) continue;
    next.revision = existing.revision + 1;
    await tx
      .update(s.companyRelationships)
      .set({ personId: next.personId, revision: next.revision, data: next })
      .where(eq(s.companyRelationships.id, id));
    result.relationshipsUpdated.push(id);
    await auditChange(tx, systemActor, {
      companyId,
      entityType: 'company_relationship',
      entityId: id,
      action: 'relationship.projected',
      before: existing,
      after: next,
      detail: { officerEventIds: interval.officerEventIds },
    });
  }
  return result;
}

export type RelationshipView = CompanyRelationship & { personName: string };
/** Relationships of one company with person names. Caller has checked company access. */
export async function companyRelationships(companyId: string, tx?: Transaction) {
  return (
    await (tx ?? db)
      .select({ data: s.companyRelationships.data, personName: s.people.fullName })
      .from(s.companyRelationships)
      .innerJoin(s.people, eq(s.people.id, s.companyRelationships.personId))
      .where(eq(s.companyRelationships.companyId, companyId))
  ).map((r): RelationshipView => ({ ...r.data, personName: r.personName }));
}

/** As-at directors from officer events, with names from people and capacity from projections. */
export async function directorsAsAt(
  companyId: string,
  asAt: string,
  tx?: Transaction,
  relationships?: RelationshipView[],
): Promise<PersonSnapshot[]> {
  const rels = relationships ?? (await companyRelationships(companyId, tx));
  const byEvent = new Map(rels.filter((r) => r.role === 'director').map((r) => [r.id, r] as const));
  const names = new Map(rels.map((r) => [r.personId, r.personName] as const));
  return officersAt(await listOfficerEvents(companyId, tx), asAt).map((o) => {
    // The open interval may have been opened by an earlier appointment than `o.eventId`.
    const rel =
      byEvent.get(directorRelationshipId(o.eventId)) ??
      rels.find(
        (r) =>
          r.role === 'director' &&
          r.personId === o.personId &&
          (r.startDate ?? '') <= asAt &&
          (!r.endDate || r.endDate > asAt),
      );
    return {
      id: o.personId,
      name: names.get(o.personId) ?? o.personName,
      capacity: rel?.capacity || 'Director',
      appointedOn: rel?.startDate ?? o.appointedOn,
      ceasedOn: rel?.endDate ?? null,
    };
  });
}

/**
 * A plain read: projections are refreshed when director events post (and by the people migration), so no
 * company lock or projection sync happens here. One transaction gives a consistent snapshot.
 */
export async function listCompanyRelationships(actor: Actor, companyId: string, asAt: string) {
  assertCompany(actor, companyId);
  return readSnapshot(async (tx) => {
    const relationships = await companyRelationships(companyId, tx);
    return {
      relationships,
      directorsAsAt: await directorsAsAt(companyId, asAt, tx, relationships),
    };
  });
}

type RelationshipInput =
  | {
      action: 'add';
      requestId: string;
      personId: string;
      role: RelationshipRole;
      capacity: string;
      startDate: string | null;
      evidenceIds: string[];
    }
  | {
      action: 'end';
      id: string;
      expectedRevision: number;
      requestId: string;
      endDate: string;
      reason: string;
      /** How a director's appointment ended; other roles ignore it. */
      cessation?: 'resignation' | 'removal' | 'other_cessation';
    }
  | {
      action: 'set_capacity';
      id: string;
      expectedRevision: number;
      requestId: string;
      capacity: string;
      reason: string;
    }
  | {
      action: 'set_appointment';
      id: string;
      expectedRevision: number;
      requestId: string;
      designation: DirectorDesignation;
      alternateTo: string | null;
      nominee: boolean;
      /**
       * When a value is already recorded: the date the new one applies from. On or before the
       * appointment date (or null) it corrects the value from the start.
       */
      effectiveDate?: string | null;
      reason: string;
    };

export async function changeRelationship(
  actor: Actor,
  companyId: string,
  input: RelationshipInput,
): Promise<CompanyRelationship> {
  assertCompany(actor, companyId, 'manage_people');
  if (input.action === 'add') {
    const key = requestKey(actor, `relationship:${companyId}`, input.requestId);
    return transaction(async (tx) => {
      await lockCompany(companyId, tx);
      const old = await prior(tx, key);
      if (old) return readRelationship(actor, old.id, tx);
      // Checked under the company lock so a concurrent change cannot slip between check and write.
      await assertPersonVisible(actor, input.personId, tx);
      // Once the share register is in use it decides membership (see syncMemberProjection).
      if (input.role === 'member' && effectiveEntries(await readShareEntries(companyId, tx)).length)
        throw new DomainError(
          'This company keeps a share register. Record an allotment or transfer instead.',
        );
      if (input.role === 'director') {
        const relationship = await addDirector(actor, companyId, input, tx);
        await remember(tx, key, { id: relationship.id, revision: relationship.revision });
        return relationship;
      }
      const evidenceIds = await companyEvidence(actor, companyId, input.evidenceIds, tx);
      const now = new Date().toISOString();
      const relationship: CompanyRelationship = {
        id: randomUUID(),
        companyId,
        personId: input.personId,
        role: input.role,
        capacity: input.capacity.trim(),
        startDate: input.startDate,
        endDate: null,
        projectedFrom: null,
        evidenceIds,
        createdBy: actor.id,
        createdAt: now,
        revision: 1,
      };
      await tx.insert(s.companyRelationships).values({
        id: relationship.id,
        companyId,
        personId: relationship.personId,
        role: relationship.role,
        revision: 1,
        data: relationship,
      });
      await auditChange(tx, actor, {
        companyId,
        entityType: 'company_relationship',
        entityId: relationship.id,
        action: 'relationship.added',
        before: null,
        after: relationship,
        detail: { personId: relationship.personId },
        requestId: input.requestId,
      });
      await remember(tx, key, { id: relationship.id, revision: 1 });
      return relationship;
    });
  }
  const key = requestKey(actor, `relationship:${input.id}`, input.requestId);
  return transaction(async (tx) => {
    await lockCompany(companyId, tx);
    const [row] = await tx
      .select()
      .from(s.companyRelationships)
      .where(eq(s.companyRelationships.id, input.id));
    if (!row || row.companyId !== companyId)
      throw new DomainError('Relationship access is unavailable.', 'NOT_FOUND', 404);
    if (await prior(tx, key)) return row.data;
    if (row.revision !== input.expectedRevision)
      throw new DomainError('This relationship changed. Refresh and try again.', 'STALE', 409);
    const before = row.data;
    const next = structuredClone(before);
    if (before.projectedFrom && 'shareEntryIds' in before.projectedFrom)
      throw new DomainError(
        'This membership comes from the share register. Record a transfer instead.',
      );
    if (input.action === 'end') {
      if (before.endDate) throw new DomainError('This relationship has already ended.');
      if (before.startDate && input.endDate < before.startDate)
        throw new DomainError('The end date cannot be before the start date.');
      if (before.role === 'director') {
        // A director's dates come from officer events, so ending one records a cessation event.
        await postDirectorEvent(
          actor,
          companyId,
          before.personId,
          input.cessation ?? 'other_cessation',
          { effectiveDate: input.endDate, reason: input.reason },
          tx,
        );
        const [ended] = await tx
          .select()
          .from(s.companyRelationships)
          .where(eq(s.companyRelationships.id, before.id));
        await remember(tx, key, { id: before.id, revision: ended.revision });
        return ended.data;
      }
      next.endDate = input.endDate;
    } else if (input.action === 'set_appointment') {
      if (before.role !== 'director')
        throw new DomainError('Only a director has an appointment designation.');
      const alternate = input.designation === 'Alternate director';
      if (alternate && !input.alternateTo)
        throw new DomainError('Choose the director this person is alternate to.');
      if (alternate && input.alternateTo === before.personId)
        throw new DomainError('A director cannot be their own alternate.');
      if (alternate) {
        const [principal] = await tx
          .select({ id: s.companyRelationships.id })
          .from(s.companyRelationships)
          .where(
            and(
              eq(s.companyRelationships.companyId, companyId),
              eq(s.companyRelationships.role, 'director'),
              eq(s.companyRelationships.personId, input.alternateTo!),
            ),
          )
          .limit(1);
        if (!principal) throw new DomainError('The principal must be a director of this company.');
      }
      const value = {
        designation: input.designation,
        alternateTo: alternate ? input.alternateTo : null,
        nominee: input.nominee,
      };
      // Earlier returns read the value in force on their own return date, so a change is saved
      // with the date it applies from rather than over the recorded value.
      const history: DatedAppointment[] =
        before.appointmentHistory ??
        (before.appointment ? [{ ...before.appointment, from: null }] : []);
      let from: string | null = null;
      if (history.length) {
        if (!input.effectiveDate) throw new DomainError('Enter the date the change applies from.');
        if (before.endDate && input.effectiveDate > before.endDate)
          throw new DomainError('The date is after the appointment ended.');
        if (!before.startDate || input.effectiveDate > before.startDate) from = input.effectiveDate;
      }
      // A dated change replaces values from that date on; a correction from the start replaces all.
      const kept = history.filter((a) => from !== null && (a.from === null || a.from < from));
      const nextHistory = [...kept, { ...value, from }];
      if (JSON.stringify(nextHistory) === JSON.stringify(history))
        throw new DomainError('No change to save.');
      next.appointmentHistory = nextHistory;
      next.appointment = value;
    } else {
      next.capacity = input.capacity.trim();
      if (next.capacity === before.capacity) throw new DomainError('No change to save.');
    }
    next.revision = before.revision + 1;
    await tx
      .update(s.companyRelationships)
      .set({ revision: next.revision, data: next })
      .where(eq(s.companyRelationships.id, next.id));
    await auditChange(tx, actor, {
      companyId,
      entityType: 'company_relationship',
      entityId: next.id,
      action:
        input.action === 'end'
          ? 'relationship.ended'
          : input.action === 'set_appointment'
            ? 'relationship.appointment_set'
            : 'relationship.capacity_set',
      before,
      after: next,
      reason: input.reason,
      requestId: input.requestId,
      detail: { fromRevision: before.revision, toRevision: next.revision },
    });
    await remember(tx, key, { id: next.id, revision: next.revision });
    return next;
  });
}

/**
 * Records the director change a completed resolution made: an appointment or a resignation as an
 * officer event, with the resolution as its reason and its documents as evidence. The caller holds
 * the company lock and has checked `manage_people` and that the change is not already recorded.
 */
export async function recordDirectorChange(
  actor: Actor,
  companyId: string,
  input: {
    kind: 'appointment' | 'resignation';
    personId: string;
    date: string;
    reason: string;
    evidenceIds: string[];
  },
  tx: Transaction,
) {
  if (input.kind === 'appointment')
    return addDirector(
      actor,
      companyId,
      {
        personId: input.personId,
        capacity: '',
        startDate: input.date,
        reason: input.reason,
        evidenceIds: input.evidenceIds,
      },
      tx,
    );
  return postDirectorEvent(
    actor,
    companyId,
    input.personId,
    'resignation',
    { effectiveDate: input.date, reason: input.reason, evidenceIds: input.evidenceIds },
    tx,
  );
}

/** Records a director appointment as an officer event; the relationship follows from it. */
async function addDirector(
  actor: Actor,
  companyId: string,
  input: {
    personId: string;
    capacity: string;
    startDate: string | null;
    reason?: string;
    evidenceIds?: string[];
  },
  tx: Transaction,
) {
  const event = await postDirectorEvent(
    actor,
    companyId,
    input.personId,
    'appointment',
    {
      effectiveDate: input.startDate ?? today(),
      reason: input.reason ?? 'Added on the company record',
      evidenceIds: input.evidenceIds ?? [],
    },
    tx,
  );
  const id = directorRelationshipId(event.id);
  const [row] = await tx
    .select()
    .from(s.companyRelationships)
    .where(eq(s.companyRelationships.id, id));
  if (!row) throw new DomainError('This person could not be added as a director.');
  if (!input.capacity.trim()) return row.data;
  const next = { ...row.data, capacity: input.capacity.trim(), revision: row.revision + 1 };
  await tx
    .update(s.companyRelationships)
    .set({ revision: next.revision, data: next })
    .where(eq(s.companyRelationships.id, id));
  return next;
}

/**
 * A new appointment starts after the person's earlier terms; a cessation ends the open term.
 * Back-dating into or before an existing term would reshape it and leave a duplicate director row.
 */
function assertDirectorEventFits(
  terms: ReturnType<typeof directorIntervals>,
  route: OfficerEvent['route'],
  effectiveDate: string,
) {
  const open = terms.find((t) => !t.endDate);
  if (route === 'appointment') {
    if (open) throw new DomainError('This person is already a director of this company.');
    const lastEnd = terms
      .map((t) => t.endDate!)
      .sort()
      .at(-1);
    if (lastEnd && effectiveDate < lastEnd)
      throw new DomainError(
        'The appointment date cannot be before this person’s previous term ended.',
      );
    return;
  }
  if (!open) throw new DomainError('This person is not currently a director of this company.');
  if (effectiveDate < open.startDate)
    throw new DomainError('The end date cannot be before the appointment date.');
}

async function postDirectorEvent(
  actor: Actor,
  companyId: string,
  personId: string,
  route: OfficerEvent['route'],
  input: { effectiveDate: string; reason: string; evidenceIds?: string[] },
  tx: Transaction,
) {
  const [person] = await tx
    .select({ fullName: s.people.fullName })
    .from(s.people)
    .where(eq(s.people.id, personId));
  if (!person) throw personUnavailable();
  // Only someone the actor may see (anyone linked to the company is) can be appointed.
  if (route === 'appointment') await assertPersonVisible(actor, personId, tx);
  assertDirectorEventFits(
    directorIntervals(await listOfficerEvents(companyId, tx)).filter(
      (t) => t.personId === personId,
    ),
    route,
    input.effectiveDate,
  );
  const event: OfficerEvent = {
    id: randomUUID(),
    companyId,
    jobId: '',
    personId,
    personName: person.fullName,
    route,
    effectiveDate: input.effectiveDate,
    recordedAt: new Date().toISOString(),
    evidenceIds: await companyEvidence(actor, companyId, input.evidenceIds ?? [], tx),
    basis: input.reason,
    reviewerId: actor.id,
    predecessorId: null,
  };
  await insertOfficerEvent(event, tx);
  await syncDirectorProjection(companyId, tx);
  await auditChange(tx, actor, {
    companyId,
    entityType: 'person',
    entityId: personId,
    action: route === 'appointment' ? 'director.added' : 'director.ended',
    detail: { officerEventId: event.id, effectiveDate: event.effectiveDate },
    reason: input.reason,
  });
  return event;
}

/** Adds the people entered with a new company, inside its creating transaction. */
export async function addOpeningPeople(
  actor: Actor,
  companyId: string,
  entries: OpeningPerson[],
  tx: Transaction,
) {
  const now = new Date().toISOString();
  for (const entry of entries) {
    let personId = entry.personId;
    if (!personId) {
      const person: Person = {
        id: randomUUID(),
        fullName: entry.fullName!.trim(),
        nameHistory: [],
        email: null,
        notes: '',
        customValues: {},
        createdBy: actor.id,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      await tx
        .insert(s.people)
        .values({ id: person.id, fullName: person.fullName, revision: 1, data: person });
      await auditChange(tx, actor, {
        companyId,
        entityType: 'person',
        entityId: person.id,
        action: 'person.created',
        before: null,
        after: person,
      });
      personId = person.id;
    } else await assertPersonVisible(actor, personId, tx);
    if (entry.role === 'director') {
      await addDirector(
        actor,
        companyId,
        {
          personId,
          capacity: '',
          startDate: entry.startDate,
          reason: 'Entered with the new company',
        },
        tx,
      );
      continue;
    }
    const relationship: CompanyRelationship = {
      id: randomUUID(),
      companyId,
      personId,
      role: entry.role,
      capacity: '',
      startDate: entry.startDate,
      endDate: null,
      projectedFrom: null,
      evidenceIds: [],
      createdBy: actor.id,
      createdAt: now,
      revision: 1,
    };
    await tx.insert(s.companyRelationships).values({
      id: relationship.id,
      companyId,
      personId,
      role: relationship.role,
      revision: 1,
      data: relationship,
    });
    await auditChange(tx, actor, {
      companyId,
      entityType: 'company_relationship',
      entityId: relationship.id,
      action: 'relationship.added',
      before: null,
      after: relationship,
      detail: { personId },
    });
  }
}
export type OpeningPerson = {
  personId?: string;
  fullName?: string;
  role: RelationshipRole;
  startDate: string | null;
};

async function readRelationship(actor: Actor, id: string, tx: Transaction) {
  const [row] = await tx
    .select()
    .from(s.companyRelationships)
    .where(eq(s.companyRelationships.id, id));
  if (!row) throw new DomainError('Relationship access is unavailable.', 'NOT_FOUND', 404);
  assertCompany(actor, row.companyId);
  return row.data;
}
