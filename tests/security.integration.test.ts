import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq, inArray, like } from 'drizzle-orm';
import { closeDatabase, writerDb } from '../src/server/db';
import * as tables from '../src/server/schema';
import { defaultPreferences, type Actor, type Company } from '../src/domain/model';
import { createCase, getCaseDetail } from '../src/server/records/cases';
import { getActorById } from '../src/server/repository';
import { readUsers } from '../src/server/users';

const companyIds = [randomUUID(), randomUUID()];
const actor: Actor = {
  id: randomUUID(),
  name: 'Security regression executive',
  email: `security-${randomUUID()}@example.test`,
  companyIds,
  capabilities: ['prepare_job'],
  preferences: defaultPreferences,
};
const company = (id: string, index: number): Company => ({
  id,
  name: `Fictional scope regression ${index}`,
  registrationNumber: `SEC-${randomUUID()}`,
  incorporationDate: '2020-01-15',
  financialYearEnd: '2026-12-31',
  legalStatus: 'Existing',
  engagementStatus: 'Active',
  address: `Private scoped address ${index}`,
  activity: 'Private scoped activity',
  verification: 'Unverified',
  sourceEvidenceId: null,
  revision: 1,
});
const companyFixtures = companyIds.map(company);
const input = (companyId: string, requestId: string) => ({
  requestId,
  companyId,
  kind: 'board' as const,
  title: 'Scope regression resolution',
});

describe('scope regression security against SQLite', () => {
  beforeAll(async () => {
    const now = new Date();
    await writerDb.insert(tables.user).values({
      id: actor.id,
      name: actor.name,
      email: actor.email,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
      access: 'member',
      preferences: actor.preferences,
      active: true,
    });
    for (const data of companyFixtures)
      await writerDb.insert(tables.companies).values({ id: data.id, data });
  });
  afterAll(async () => {
    await writerDb
      .delete(tables.resolutionCases)
      .where(inArray(tables.resolutionCases.companyId, companyIds));
    await writerDb.delete(tables.requests).where(like(tables.requests.id, `${actor.id}:%`));
    await writerDb.delete(tables.auditEvents).where(eq(tables.auditEvents.actorId, actor.id));
    await writerDb.delete(tables.companies).where(inArray(tables.companies.id, companyIds));
    await writerDb.delete(tables.user).where(eq(tables.user.id, actor.id));
    closeDatabase();
  });
  it('does not replay a creation request for a different company', async () => {
    const requestId = randomUUID();
    const first = await createCase(actor, input(companyIds[0], requestId));
    const replay = await createCase(actor, input(companyIds[0], requestId));
    expect(replay.id).toBe(first.id);
    // An actor kept to one company (the scoping code still honours companyIds) cannot reuse the id.
    const restricted = { ...actor, companyIds: [companyIds[1]] };
    const second = await createCase(restricted, input(companyIds[1], requestId));
    expect(second.id).not.toBe(first.id);
    expect(second.companyId).toBe(companyIds[1]);
    await expect(createCase(restricted, input(companyIds[0], requestId))).rejects.toMatchObject({
      status: 404,
    });
    await expect(getCaseDetail(restricted, first.id)).rejects.toMatchObject({ status: 404 });
  });
  it('gives every signed-in person every company, worked out on each request', async () => {
    const loaded = await getActorById(actor.id);
    expect(loaded?.companyIds).toEqual(expect.arrayContaining(companyIds));
    expect(loaded?.capabilities).not.toContain('manage_users');
  });
  it('keeps the user list to admins', async () => {
    await expect(readUsers(actor)).rejects.toMatchObject({ status: 403 });
  });
});
