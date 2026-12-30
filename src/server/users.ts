import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { eq } from 'drizzle-orm';
import { db, transaction, type Transaction } from './db';
import { getActorById } from './repository';
import { user, account, session, companies } from './schema';
import { auditChange } from './resolution/shared';
import { assertCapability, DomainError } from '../domain/access';
import {
  CAPABILITY_LABELS,
  defaultPreferences,
  ROLE_CAPABILITIES,
  ROLE_LABELS,
  roleOf,
  type Actor,
  type Capability,
} from '../domain/model';
/** Password length rules for every place a password is set. */
export const PASSWORD_LIMITS = { min: 12, max: 128 } as const;
const passwordField = z.string().min(PASSWORD_LIMITS.min).max(PASSWORD_LIMITS.max);
const fields = z.object({
  name: z.string().trim().min(2).max(200),
  role: z.enum(['admin', 'user']),
  /** Sees identity numbers and dates of birth unmasked. Left out, an edit keeps what the user had. */
  viewIdentity: z.boolean().optional(),
  companyIds: z.array(z.string().min(1).max(36)).max(200),
});
/** The role's capabilities, with identity numbers only when chosen for this user. */
function capabilitiesOf(role: 'admin' | 'user', viewIdentity: boolean): Capability[] {
  const base = ROLE_CAPABILITIES[role].filter((c) => c !== 'view_identity');
  return viewIdentity ? [...base, 'view_identity'] : base;
}
type Account = { name: string; capabilities: Capability[]; companyIds: string[]; active: boolean };
/** An account as the audit log reads it: role, permissions and companies in words. */
function auditable(account: Account, companyNames: Map<string, string>) {
  return {
    name: account.name,
    role: ROLE_LABELS[roleOf(account.capabilities)],
    // One yes or no per permission, so a change reads "View identity numbers…: No, Yes".
    permissions: Object.fromEntries(
      Object.entries(CAPABILITY_LABELS).map(([c, label]) => [
        label,
        account.capabilities.includes(c as Capability),
      ]),
    ),
    companyAccess: account.companyIds
      .map((id) => companyNames.get(id) ?? id)
      .sort((a, b) => a.localeCompare(b))
      .join(', '),
    active: account.active,
  };
}
export async function readUsers(actor: Actor) {
  assertCapability(actor, 'manage_users');
  const [users, records] = await Promise.all([
    db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        capabilities: user.capabilities,
        companyIds: user.companyIds,
        active: user.active,
        updatedAt: user.updatedAt,
      })
      .from(user),
    db.select().from(companies),
  ]);
  return { users, companies: records.map((r) => ({ id: r.id, name: r.data.name })) };
}
/**
 * The actor was read before the request body arrived and the password was hashed. Checked again
 * inside the write, so an admin removed meanwhile changes nothing. As nobody can remove their own
 * Admin role, this also means one active admin always remains.
 */
async function assertStillAdmin(actor: Actor, tx: Transaction) {
  const now = await getActorById(actor.id, tx);
  if (!now) throw new DomainError('This account is unavailable.', 'UNAUTHENTICATED', 401);
  assertCapability(now, 'manage_users');
}
export async function changeUser(actor: Actor, input: unknown) {
  assertCapability(actor, 'manage_users');
  const base = z.object({ action: z.enum(['create', 'update']) }).parse(input);
  const { role, viewIdentity, ...data } = fields.parse(input);
  const companyRows = await db.select().from(companies);
  const companyNames = new Map(companyRows.map((c) => [c.id, c.data.name]));
  if (data.companyIds.some((id) => !companyNames.has(id)))
    throw new DomainError('Choose existing companies.');
  if (base.action === 'create') {
    const extra = z.object({ email: z.email().max(255), password: passwordField }).parse(input);
    const id = randomUUID(),
      now = new Date(),
      password = await hashPassword(extra.password),
      capabilities = capabilitiesOf(role, viewIdentity ?? false);
    await transaction(async (tx) => {
      await assertStillAdmin(actor, tx);
      await tx.insert(user).values({
        id,
        name: data.name,
        email: extra.email.toLowerCase(),
        emailVerified: true,
        capabilities,
        companyIds: data.companyIds,
        preferences: defaultPreferences,
        active: true,
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(account).values({
        id: randomUUID(),
        accountId: id,
        providerId: 'credential',
        userId: id,
        password,
        createdAt: now,
        updatedAt: now,
      });
      await auditChange(tx, actor, {
        companyId: null,
        entityType: 'user',
        entityId: id,
        action: 'user.created',
        before: null,
        after: auditable({ ...data, capabilities, active: true }, companyNames),
      });
    });
    return { id };
  }
  const extra = z
    .object({
      id: z.string(),
      expectedUpdatedAt: z.string(),
      active: z.boolean(),
      password: passwordField.optional(),
    })
    .parse(input);
  if (extra.id === actor.id && (!extra.active || role !== 'admin'))
    throw new DomainError(
      'Keep your own Admin role and account active. Ask another admin to change it.',
    );
  const password = extra.password ? await hashPassword(extra.password) : null;
  await transaction(async (tx) => {
    await assertStillAdmin(actor, tx);
    const [current] = await tx.select().from(user).where(eq(user.id, extra.id));
    if (!current) throw new DomainError('User is unavailable.', 'NOT_FOUND', 404);
    if (
      new Date(current.updatedAt).toISOString() !== new Date(extra.expectedUpdatedAt).toISOString()
    )
      throw new DomainError('This user changed. Refresh before saving.', 'STALE', 409);
    const capabilities = capabilitiesOf(
      role,
      viewIdentity ?? current.capabilities.includes('view_identity'),
    );
    await tx
      .update(user)
      .set({ ...data, capabilities, active: extra.active, updatedAt: new Date() })
      .where(eq(user.id, extra.id));
    if (password)
      await tx
        .update(account)
        .set({ password, updatedAt: new Date() })
        .where(eq(account.userId, extra.id));
    await tx.delete(session).where(eq(session.userId, extra.id));
    // What changed, in words: role, each permission, companies, status and a password reset.
    await auditChange(tx, actor, {
      companyId: null,
      entityType: 'user',
      entityId: extra.id,
      action: 'user.updated',
      before: auditable(current, companyNames),
      after: {
        ...auditable({ ...data, capabilities, active: extra.active }, companyNames),
        ...(password ? { passwordReset: true } : {}),
      },
    });
  });
  return { id: extra.id };
}
