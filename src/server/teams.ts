import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { and, eq, ne, sql } from 'drizzle-orm';
import { transaction, type Transaction } from './db';
import { teamMembers, teams, user } from './schema';
import { joinTeam } from './users';
import { auditChange } from './resolution/shared';
import { assertCapability, DomainError } from '../domain/access';
import type { Actor } from '../domain/model';

const id = z.string().min(1).max(36);
const fields = z.object({
  name: z.string().trim().min(2).max(120),
  leadId: id.nullish().transform((v) => v ?? null),
});
const input = z.discriminatedUnion('action', [
  fields.extend({ action: z.literal('create') }),
  fields.extend({ action: z.literal('update'), id, expectedUpdatedAt: z.string() }),
  z.object({ action: z.literal('delete'), id }),
]);

/** A team as the audit log reads it: its name and its lead's name. */
async function auditable(tx: Transaction, team: { name: string; leadId: string | null }) {
  const [lead] = team.leadId
    ? await tx.select({ name: user.name }).from(user).where(eq(user.id, team.leadId))
    : [];
  return { name: team.name, lead: lead?.name ?? '' };
}

/** A newly chosen lead must be active; a kept lead who was since deactivated stays. */
async function checkLead(tx: Transaction, leadId: string | null, stored: string | null = null) {
  if (!leadId || leadId === stored) return;
  const [lead] = await tx.select({ active: user.active }).from(user).where(eq(user.id, leadId));
  if (!lead?.active)
    throw new DomainError('Choose an active person to lead the team.', 'VALIDATION', 400, 'leadId');
}

/** Team names are unique whatever their capitals, as the database index also holds. */
async function checkName(tx: Transaction, name: string, self: string | null) {
  const same = sql`lower(${teams.name}) = lower(${name})`;
  const [taken] = await tx
    .select({ id: teams.id })
    .from(teams)
    .where(self ? and(same, ne(teams.id, self)) : same);
  if (taken)
    throw new DomainError('A team with this name already exists.', 'DUPLICATE', 409, 'name');
}

/**
 * Adds, renames or deletes a team. Choosing a lead adds them to the team. A team with people in it
 * is not deleted.
 */
export async function changeTeam(actor: Actor, body: unknown) {
  assertCapability(actor, 'manage_users');
  const data = input.parse(body);
  return transaction(async (tx) => {
    if (data.action === 'create') {
      await checkName(tx, data.name, null);
      await checkLead(tx, data.leadId);
      const now = new Date(),
        teamId = randomUUID();
      await tx.insert(teams).values({
        id: teamId,
        name: data.name,
        leadId: data.leadId,
        createdAt: now,
        updatedAt: now,
      });
      // The lead is always one of the team's members.
      if (data.leadId) await joinTeam(tx, actor, data.leadId, teamId);
      await auditChange(tx, actor, {
        companyId: null,
        entityType: 'team',
        entityId: teamId,
        action: 'team.created',
        before: null,
        after: await auditable(tx, data),
        detail: { name: data.name },
      });
      return { id: teamId };
    }
    const [current] = await tx.select().from(teams).where(eq(teams.id, data.id));
    if (!current) throw new DomainError('Team is unavailable.', 'NOT_FOUND', 404);
    if (data.action === 'delete') {
      const [member] = await tx
        .select({ id: teamMembers.userId })
        .from(teamMembers)
        .where(eq(teamMembers.teamId, data.id))
        .limit(1);
      if (member) throw new DomainError('Remove its people from the team first.');
      await tx.delete(teams).where(eq(teams.id, data.id));
      await auditChange(tx, actor, {
        companyId: null,
        entityType: 'team',
        entityId: data.id,
        action: 'team.deleted',
        before: await auditable(tx, current),
        after: null,
        detail: { name: current.name },
      });
      return { id: data.id };
    }
    if (
      new Date(current.updatedAt).toISOString() !== new Date(data.expectedUpdatedAt).toISOString()
    )
      throw new DomainError('This team changed. Refresh before saving.', 'STALE', 409);
    await checkName(tx, data.name, data.id);
    await checkLead(tx, data.leadId, current.leadId);
    const before = await auditable(tx, current);
    await tx
      .update(teams)
      .set({ name: data.name, leadId: data.leadId, updatedAt: new Date() })
      .where(eq(teams.id, data.id));
    if (data.leadId) await joinTeam(tx, actor, data.leadId, data.id);
    await auditChange(tx, actor, {
      companyId: null,
      entityType: 'team',
      entityId: data.id,
      action: 'team.updated',
      before,
      after: await auditable(tx, data),
      detail: { name: data.name },
    });
    return { id: data.id };
  });
}
