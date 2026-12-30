import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { closeDatabase, db, writerDb } from '../src/server/db';
import * as s from '../src/server/schema';
import { changeUser } from '../src/server/users';
import { queryAudit } from '../src/server/records/audit';
import {
  CAPABILITY_LABELS,
  defaultPreferences,
  ROLE_CAPABILITIES,
  type Actor,
} from '../src/domain/model';

const tag = randomBytes(4).toString('hex');
const admin: Actor = {
  id: randomUUID(),
  name: 'Users admin (test)',
  email: `ua-admin-${tag}@example.invalid`,
  capabilities: ROLE_CAPABILITIES.admin,
  companyIds: [],
  preferences: defaultPreferences,
};
beforeAll(async () => {
  await writerDb.insert(s.user).values({
    ...admin,
    emailVerified: true,
    active: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
});
afterAll(() => closeDatabase());

describe('user accounts', () => {
  it('set identity numbers per user and record what changed', async () => {
    const { id } = await changeUser(admin, {
      action: 'create',
      name: `Staff ${tag}`,
      email: `ua-staff-${tag}@example.invalid`,
      password: randomBytes(12).toString('hex'),
      role: 'user',
      viewIdentity: false,
      companyIds: [],
    });
    const read = async () => (await db.select().from(s.user).where(eq(s.user.id, id)))[0];
    expect((await read()).capabilities).not.toContain('view_identity');

    // An edit that leaves the choice out keeps it; one that ticks it grants it.
    await changeUser(admin, {
      action: 'update',
      id,
      expectedUpdatedAt: new Date((await read()).updatedAt).toISOString(),
      name: `Staff ${tag}`,
      role: 'user',
      viewIdentity: true,
      active: true,
      companyIds: [],
    });
    expect((await read()).capabilities).toContain('view_identity');
    await changeUser(admin, {
      action: 'update',
      id,
      expectedUpdatedAt: new Date((await read()).updatedAt).toISOString(),
      name: `Staff ${tag} Renamed`,
      role: 'user',
      active: true,
      companyIds: [],
    });
    expect((await read()).capabilities).toContain('view_identity');

    const updates = (await queryAudit(admin, { entityId: id, action: 'user.updated' })).entries;
    const [renamed, granted] = updates;
    expect(granted.changes).toEqual([
      {
        path: `permissions.${CAPABILITY_LABELS.view_identity}`,
        before: false,
        after: true,
      },
    ]);
    expect(renamed.changes).toEqual([
      { path: 'name', before: `Staff ${tag}`, after: `Staff ${tag} Renamed` },
    ]);
  });
});
