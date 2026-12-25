import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { and, asc, eq, inArray, max, notInArray } from 'drizzle-orm';
import { db, transaction, type Transaction } from './db';
import { user, account, session, teams, teamMembers, auditEvents } from './schema';
import { auditChange } from './resolution/shared';
import { assertCapability, DomainError } from '../domain/access';
import {
  ACCESS_LABELS,
  ACCESS_LEVELS,
  defaultPreferences,
  levelOf,
  mayChangeAccess,
  type AccessLevel,
  type Actor,
} from '../domain/model';
/** Password length rules for every place a password is set. */
export const PASSWORD_LIMITS = { min: 12, max: 128 } as const;
const passwordField = z.string().min(PASSWORD_LIMITS.min).max(PASSWORD_LIMITS.max);
const id = z.string().min(1).max(36);
/** What an admin sets on a person: everything but the email, which never changes. */
const profile = z.object({
  name: z.string().trim().min(2).max(200),
  title: z
    .string()
    .trim()
    .max(120)
    .nullish()
    .transform((v) => v || null),
  teamIds: z
    .array(id)
    .max(100)
    .nullish()
    .transform((v) => [...new Set(v ?? [])]),
  reportsTo: id.nullish().transform((v) => v ?? null),
  access: z.enum(ACCESS_LEVELS as [AccessLevel, ...AccessLevel[]]),
});
type Profile = z.infer<typeof profile>;
type Stored = Profile & { active: boolean };

const input = z.discriminatedUnion('action', [
  profile.extend({
    action: z.literal('create'),
    email: z.email().max(255),
    password: passwordField,
  }),
  profile.extend({ action: z.literal('update'), id, expectedUpdatedAt: z.string() }),
  z.object({ action: z.literal('deactivate'), id }),
  z.object({ action: z.literal('reactivate'), id }),
  z.object({ action: z.literal('sign_out'), id }),
  z.object({ action: z.literal('set_password'), id, password: passwordField }),
]);

/** One row of the Users list. `lastActive` is the latest change, sign-in or session refresh. */
export type UserRow = {
  id: string;
  name: string;
  email: string;
  title: string | null;
  teamIds: string[];
  reportsTo: string | null;
  access: AccessLevel;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  lastActive: string | null;
};
export type TeamRow = { id: string; name: string; leadId: string | null; updatedAt: string };

const iso = (value: Date | number | null | undefined) =>
  value == null ? null : new Date(value).toISOString();

/** Every account and team, for the Users and Teams tabs and each person's page. */
export async function readUsers(actor: Actor): Promise<{ users: UserRow[]; teams: TeamRow[] }> {
  assertCapability(actor, 'manage_users');
  const [rows, teamRows, members, changed, sessions] = await Promise.all([
    db.select().from(user),
    db.select().from(teams),
    db.select().from(teamMembers),
    db
      .select({ id: auditEvents.actorId, at: max(auditEvents.createdAt) })
      .from(auditEvents)
      .groupBy(auditEvents.actorId),
    db
      .select({ id: session.userId, at: max(session.updatedAt) })
      .from(session)
      .groupBy(session.userId),
  ]);
  const teamsOf = new Map<string, string[]>();
  for (const m of members) teamsOf.set(m.userId, [...(teamsOf.get(m.userId) ?? []), m.teamId]);
  const latest = new Map<string, number>();
  const seen = rows.map((u) => ({ id: u.id, at: u.lastSeenAt }));
  for (const r of [...changed, ...sessions, ...seen]) {
    const at = r.at == null ? 0 : new Date(r.at).getTime();
    if (at > (latest.get(r.id) ?? 0)) latest.set(r.id, at);
  }
  return {
    users: rows
      .map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        title: u.title,
        teamIds: teamsOf.get(u.id) ?? [],
        reportsTo: u.reportsTo,
        access: u.access,
        active: u.active,
        createdAt: iso(u.createdAt)!,
        updatedAt: iso(u.updatedAt)!,
        lastActive: iso(latest.get(u.id)),
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    teams: teamRows
      .map((t) => ({ id: t.id, name: t.name, leadId: t.leadId, updatedAt: iso(t.updatedAt)! }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** An account as the audit log reads it: names and words, not ids. */
/** Team names in alphabetical order, as the audit log shows them: "Compliance, Corporate". */
async function teamNames(tx: Transaction, teamIds: string[]) {
  if (!teamIds.length) return '';
  const named = await tx
    .select({ name: teams.name })
    .from(teams)
    .where(inArray(teams.id, teamIds))
    .orderBy(asc(teams.name));
  return named.map((t) => t.name).join(', ');
}

async function auditable(tx: Transaction, account: Stored) {
  const [manager] = account.reportsTo
    ? await tx.select({ name: user.name }).from(user).where(eq(user.id, account.reportsTo))
    : [];
  return {
    name: account.name,
    title: account.title ?? '',
    teams: await teamNames(tx, account.teamIds),
    reportsTo: manager?.name ?? '',
    access: ACCESS_LABELS[account.access],
    active: account.active,
  };
}

/**
 * The rules every change to an account obeys. Only a System admin may make, change or remove a
 * System admin, so a User admin can never lock the firm's System admins out. Nobody changes their
 * own access level or deactivates themselves.
 */
function assertMayChange(
  actor: Actor,
  target: { id: string; access: AccessLevel } | null,
  next?: AccessLevel,
) {
  const level = levelOf(actor.capabilities);
  if ((target && !mayChangeAccess(level, target.access)) || (next && !mayChangeAccess(level, next)))
    throw new DomainError('Only a System admin can change a System admin.', 'FORBIDDEN', 403);
  if (target?.id === actor.id && next && next !== target.access)
    throw new DomainError('Ask another admin to change your own access.', 'FORBIDDEN', 403);
}

/**
 * The teams exist and include every team this person leads, and the manager is another person,
 * active if newly chosen, not below this one.
 */
async function checkLinks(
  tx: Transaction,
  data: Profile,
  self: string | null,
  stored: string | null = null,
) {
  if (data.teamIds.length) {
    const found = await tx
      .select({ id: teams.id })
      .from(teams)
      .where(inArray(teams.id, data.teamIds));
    if (found.length !== data.teamIds.length)
      throw new DomainError('Choose existing teams.', 'VALIDATION', 400, 'teamIds');
  }
  if (self) {
    const [led] = await tx
      .select({ name: teams.name })
      .from(teams)
      .where(
        data.teamIds.length
          ? and(eq(teams.leadId, self), notInArray(teams.id, data.teamIds))
          : eq(teams.leadId, self),
      )
      .orderBy(asc(teams.name))
      .limit(1);
    if (led)
      throw new DomainError(
        `${data.name} leads ${led.name}. Choose another lead for it first.`,
        'VALIDATION',
        400,
        'teamIds',
      );
  }
  if (!data.reportsTo) return;
  const reports = (message: string) => new DomainError(message, 'VALIDATION', 400, 'reportsTo');
  if (data.reportsTo === self) throw reports('A person cannot report to themselves.');
  const chain = new Set<string>();
  let next: string | null = data.reportsTo;
  while (next) {
    if (next === self) throw reports(`Choose someone who does not report to ${data.name}.`);
    if (chain.has(next)) break;
    chain.add(next);
    const [row]: { reportsTo: string | null; active: boolean }[] = await tx
      .select({ reportsTo: user.reportsTo, active: user.active })
      .from(user)
      .where(eq(user.id, next));
    // A kept link to someone since deactivated stays; a new link must be to an active person.
    if (!row || (next === data.reportsTo && next !== stored && !row.active))
      throw reports('Choose an active person to report to.');
    next = row.reportsTo;
  }
}

async function readAccount(tx: Transaction, accountId: string) {
  const [current] = await tx.select().from(user).where(eq(user.id, accountId));
  if (!current) throw new DomainError('User is unavailable.', 'NOT_FOUND', 404);
  return current;
}

export async function changeUser(actor: Actor, body: unknown) {
  assertCapability(actor, 'manage_users');
  const data = input.parse(body);
  if (data.action === 'create') {
    assertMayChange(actor, null, data.access);
    const newId = randomUUID(),
      now = new Date(),
      password = await hashPassword(data.password);
    await transaction(async (tx) => {
      const [taken] = await tx
        .select({ id: user.id })
        .from(user)
        .where(eq(user.email, data.email.toLowerCase()));
      if (taken)
        throw new DomainError('Someone already uses this email.', 'DUPLICATE', 409, 'email');
      await checkLinks(tx, data, null);
      const stored: Stored = { ...pick(data), teamIds: data.teamIds, active: true };
      await tx.insert(user).values({
        id: newId,
        email: data.email.toLowerCase(),
        emailVerified: true,
        preferences: defaultPreferences,
        createdAt: now,
        updatedAt: now,
        ...pick(data),
        active: true,
      });
      await setTeams(tx, newId, data.teamIds);
      await tx.insert(account).values({
        id: randomUUID(),
        accountId: newId,
        providerId: 'credential',
        userId: newId,
        password,
        createdAt: now,
        updatedAt: now,
      });
      await auditChange(tx, actor, {
        companyId: null,
        entityType: 'user',
        entityId: newId,
        action: 'user.created',
        before: null,
        after: await auditable(tx, stored),
      });
    });
    return { id: newId };
  }
  if (data.action === 'update') {
    await transaction(async (tx) => {
      const current = await readAccount(tx, data.id);
      assertMayChange(actor, current, data.access);
      if (iso(current.updatedAt) !== iso(new Date(data.expectedUpdatedAt)))
        throw new DomainError('This user changed. Refresh before saving.', 'STALE', 409);
      await checkLinks(tx, data, data.id, current.reportsTo);
      const before = await auditable(tx, { ...current, teamIds: await teamsOf(tx, data.id) });
      const next: Stored = { ...pick(data), teamIds: data.teamIds, active: current.active };
      await tx
        .update(user)
        .set({ ...pick(data), updatedAt: new Date() })
        .where(eq(user.id, data.id));
      await setTeams(tx, data.id, data.teamIds);
      await auditChange(tx, actor, {
        companyId: null,
        entityType: 'user',
        entityId: data.id,
        action: 'user.updated',
        before,
        after: await auditable(tx, next),
      });
    });
    return { id: data.id };
  }
  const hashed = data.action === 'set_password' ? await hashPassword(data.password) : null;
  await transaction(async (tx) => {
    const current = await readAccount(tx, data.id);
    assertMayChange(actor, current);
    if (data.action === 'deactivate' || data.action === 'reactivate') {
      const active = data.action === 'reactivate';
      if (data.id === actor.id)
        throw new DomainError('Ask another admin to deactivate your account.', 'FORBIDDEN', 403);
      await tx.update(user).set({ active, updatedAt: new Date() }).where(eq(user.id, data.id));
      // People who reported to a deactivated person keep the link; it shows as deactivated.
      await auditChange(tx, actor, {
        companyId: null,
        entityType: 'user',
        entityId: data.id,
        action: active ? 'user.reactivated' : 'user.deactivated',
        before: { active: current.active },
        after: { active },
      });
    }
    if (hashed)
      await tx
        .update(account)
        .set({ password: hashed, updatedAt: new Date() })
        .where(eq(account.userId, data.id));
    // A new password, a deactivation and "Sign out everywhere" all end every open session.
    if (data.action !== 'reactivate') await tx.delete(session).where(eq(session.userId, data.id));
    if (data.action === 'sign_out' || hashed)
      await auditChange(tx, actor, {
        companyId: null,
        entityType: 'user',
        entityId: data.id,
        action: hashed ? 'user.password_set' : 'user.signed_out_everywhere',
      });
  });
  return { id: data.id };
}

/** The fields stored on the person; their teams are stored apart, in `team_members`. */
function pick(data: Profile) {
  return {
    name: data.name,
    title: data.title,
    reportsTo: data.reportsTo,
    access: data.access,
  };
}

async function teamsOf(tx: Transaction, userId: string) {
  const rows = await tx
    .select({ id: teamMembers.teamId })
    .from(teamMembers)
    .where(eq(teamMembers.userId, userId));
  return rows.map((r) => r.id);
}

/**
 * Adds a person to one team, as choosing them to lead it does. Their record counts as changed, so
 * an edit form opened earlier must be refreshed before it can save over the new team.
 */
export async function joinTeam(tx: Transaction, actor: Actor, userId: string, teamId: string) {
  const before = await teamsOf(tx, userId);
  if (before.includes(teamId)) return;
  await tx.insert(teamMembers).values({ teamId, userId });
  await tx.update(user).set({ updatedAt: new Date() }).where(eq(user.id, userId));
  await auditChange(tx, actor, {
    companyId: null,
    entityType: 'user',
    entityId: userId,
    action: 'user.updated',
    before: { teams: await teamNames(tx, before) },
    after: { teams: await teamNames(tx, [...before, teamId]) },
  });
}

/** Makes the person's teams exactly these. */
async function setTeams(tx: Transaction, userId: string, teamIds: string[]) {
  await tx.delete(teamMembers).where(eq(teamMembers.userId, userId));
  if (teamIds.length)
    await tx.insert(teamMembers).values(teamIds.map((teamId) => ({ teamId, userId })));
}
