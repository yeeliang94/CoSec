import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { assertCompany, DomainError } from '../../domain/access';
import type { Actor } from '../../domain/model';
import { buildForm } from '../../domain/resolution/form';
import type { ResolutionCase } from '../../domain/resolution/model';
import {
  directorChangeOf,
  registerMatches,
  type RegisterStatus,
} from '../../domain/resolution/director-change';
import { isCalendarDate } from '../../domain/resolution/records';
import { atomically, readSnapshot, type Transaction } from '../db';
import { prior, remember, requestKey } from '../repository';
import * as s from '../schema';
import { loadResolutionContext } from '../records/context';
import { companyRelationships, recordDirectorChange } from '../records/relationships';
import { lockCompany, visiblePersonIds } from '../records/scope';
import { caseAsAt, loadCaseTemplate } from './selection';
import { mutateCase, readCase, requestId } from './shared';

/** The person and date a director resolution records, read from its own saved answers. */
async function changeOf(actor: Actor, rc: ResolutionCase, tx: Transaction) {
  if (rc.kind === 'board' || !rc.selection) return null;
  const template = await loadCaseTemplate(tx, rc.selection);
  const ctx = await loadResolutionContext(actor, rc.id, caseAsAt(rc), tx);
  const form = buildForm({ ...template, ctx, answers: rc.answers, signers: rc.signers });
  return directorChangeOf(rc.kind, form);
}

async function statusIn(actor: Actor, rc: ResolutionCase, tx: Transaction) {
  const change = rc.state === 'Complete' ? await changeOf(actor, rc, tx) : null;
  if (!change) return { change: null, matches: true } satisfies RegisterStatus;
  const rows = await companyRelationships(rc.companyId, tx);
  const confirmed = rc.registerUpdate;
  const dated =
    confirmed &&
    confirmed.kind === change.kind &&
    confirmed.personId === change.personId &&
    confirmed.sourceDate === change.date
      ? { ...change, date: confirmed.date }
      : change;
  const { choices: _choices, ...rest } = dated;
  return { change: rest, matches: registerMatches(dated, rows) } satisfies RegisterStatus;
}

/** Whether a completed director resolution's change is on the company's director list. */
export async function caseRegisterStatus(actor: Actor, caseId: string): Promise<RegisterStatus> {
  return readSnapshot(async (tx) => statusIn(actor, await readCase(actor, caseId, tx), tx));
}

/**
 * The resolution's own signed copy and outcome documents, where they are General documents of the
 * company (the only kind an officer event may cite).
 */
async function caseEvidence(rc: ResolutionCase, tx: Transaction) {
  const ids = [...new Set(rc.decision.evidenceIds)];
  if (!ids.length) return [];
  const rows = await tx
    .select({ id: s.documents.id, data: s.documents.data })
    .from(s.documents)
    .where(and(inArray(s.documents.id, ids), eq(s.documents.companyId, rc.companyId)));
  return rows.filter((r) => r.data.classification === 'General').map((r) => r.id);
}

const applyInput = z.strictObject({
  requestId,
  /** The date to record when the resolution answered none, or a correction of it. */
  date: z.string().refine(isCalendarDate, 'Enter a calendar date.').optional(),
});

/**
 * Brings the company's director list in line with a completed director resolution: one officer
 * event for the person it appointed or accepted the resignation of, citing the resolution and its
 * documents. Nothing is recorded when the list already shows the change, so it is never added twice.
 */
export async function applyCaseToRegister(
  actor: Actor,
  caseId: string,
  body: unknown,
): Promise<RegisterStatus> {
  const input = applyInput.parse(body);
  return atomically(async (tx) => {
    const rc = await readCase(actor, caseId, tx);
    assertCompany(actor, rc.companyId, 'manage_people');
    await lockCompany(rc.companyId, tx);
    const key = requestKey(actor, `register:${caseId}`, input.requestId);
    if (await prior(tx, key)) return statusIn(actor, rc, tx);
    if (rc.state !== 'Complete')
      throw new DomainError('Complete the resolution before updating the director list.');
    const change = await changeOf(actor, rc, tx);
    if (!change) throw new DomainError('This resolution records no director change.');
    const status = await statusIn(actor, rc, tx);
    const date = input.date ?? status.change?.date;
    if (!date) throw new DomainError('Enter the date of the change.');
    const dated = { ...change, date };
    const matches = registerMatches(dated, await companyRelationships(rc.companyId, tx));
    if (
      !matches &&
      change.kind === 'appointment' &&
      !(await visiblePersonIds(actor, { ids: [change.personId] }, tx)).length
    )
      throw new DomainError(
        'Only someone who can open this person can add them to the director list.',
      );
    if (!matches)
      await recordDirectorChange(
        actor,
        rc.companyId,
        {
          kind: change.kind,
          personId: change.personId,
          date,
          reason: `Resolution: ${rc.title}`,
          evidenceIds: await caseEvidence(rc, tx),
        },
        tx,
      );
    const confirmation = {
      kind: change.kind,
      personId: change.personId,
      sourceDate: change.date,
      date,
    };
    const saved = rc.registerUpdate;
    const next =
      saved &&
      saved.kind === confirmation.kind &&
      saved.personId === confirmation.personId &&
      saved.sourceDate === confirmation.sourceDate &&
      saved.date === confirmation.date
        ? rc
        : await mutateCase(
            actor,
            caseId,
            rc.revision,
            input.requestId,
            'register_updated',
            async (current) => ({
              next: { ...current, registerUpdate: confirmation },
              detail: `${change.personName}, ${date}`,
            }),
          );
    await remember(tx, key, { id: caseId, revision: next.revision });
    return statusIn(actor, next, tx);
  });
}
