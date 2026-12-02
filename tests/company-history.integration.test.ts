import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import { closeDatabase, writerDb } from '../src/server/db';
import * as s from '../src/server/schema';
import { createCompany } from '../src/server/repository';
import { changeProfile, readProfile } from '../src/server/records/profile';
import { companyHistory } from '../src/server/records/company-history';
import { companyLog, queryAudit } from '../src/server/records/audit';
import { defaultPreferences, ROLE_CAPABILITIES, type Actor } from '../src/domain/model';

const tag = randomBytes(4).toString('hex');
const companyId = randomUUID();
const actor = (name: string): Actor => ({
  id: randomUUID(),
  name: `${name} (test)`,
  email: `ch-${name.toLowerCase()}-${tag}@example.invalid`,
  capabilities: ROLE_CAPABILITIES.user,
  companyIds: [],
  preferences: defaultPreferences,
});
const preparer = actor('Preparer');
const outsider = actor('Outsider');

beforeAll(async () => {
  for (const a of [preparer, outsider])
    await writerDb.insert(s.user).values({
      id: a.id,
      name: a.name,
      email: a.email,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      capabilities: a.capabilities,
      companyIds: [],
      preferences: a.preferences,
      active: true,
    });
  await createCompany(preparer, [], {
    id: companyId,
    name: `History ${tag} Sdn. Bhd.`,
    registrationNumber: `2026${tag}`,
    incorporationDate: '2026-01-15',
    financialYearEnd: '12-31',
    legalStatus: 'Existing',
    engagementStatus: 'Active',
    address: '1 Jalan Ujian',
    industry: 'J',
    activity: '',
    verification: 'Unverified',
    sourceEvidenceId: null,
    revision: 1,
  });
  preparer.companyIds = [companyId];
});
afterAll(() => closeDatabase());

describe('company history', () => {
  it('shows every change to the company, not only director events', async () => {
    const profile = await readProfile(companyId);
    await changeProfile(preparer, companyId, {
      action: 'set_particulars',
      expectedRevision: profile.revision,
      requestId: randomUUID(),
      reason: 'Test',
      effectiveDate: '2026-01-15',
      values: { email: 'office@example.invalid' },
    });
    const { entries } = await companyHistory(preparer, companyId);
    const changes = entries.map((e) => e.change);
    expect(changes).toContain('Company created');
    expect(changes).toContain('Email changed');
    expect(entries[0].by).toBe(preparer.name);
  });

  it('reads the company rows and the rows shared with it through their scope, once', async () => {
    const otherCompany = randomUUID();
    const row = (id: string, companyIdValue: string | null, scope: string[] | null) => ({
      id,
      actorId: preparer.id,
      companyId: companyIdValue,
      action: 'resolution_case.update_details',
      subjectId: randomUUID(),
      detail: {},
      createdAt: new Date(),
      entityType: 'resolution_case',
      scopeCompanyIds: scope,
    });
    const shared = randomUUID();
    const elsewhere = randomUUID();
    await writerDb
      .insert(s.auditEvents)
      .values([row(shared, null, [companyId]), row(elsewhere, otherCompany, [otherCompany])]);
    const log = await companyLog(preparer, companyId, 1000);
    const ids = log.entries.map((e) => e.id);
    expect(ids).toContain(shared);
    expect(ids).not.toContain(elsewhere);
    expect(new Set(ids).size).toBe(ids.length);
    expect(log.truncated).toBe(false);
    const one = await companyLog(preparer, companyId, 1);
    expect(one.entries).toHaveLength(1);
    expect(one.truncated).toBe(true);
    const { entries } = await companyHistory(preparer, companyId);
    expect(entries.map((e) => e.id)).toContain(shared);
  });

  it('searches the action as the Audit page reads it', async () => {
    const hit = await queryAudit(preparer, { companyId, q: 'resolution details changed' });
    expect(hit.entries.some((e) => e.action === 'resolution_case.update_details')).toBe(true);
    const created = await queryAudit(preparer, { companyId, q: 'company created' });
    expect(created.entries.map((e) => e.action)).toContain('company.created');
    const none = await queryAudit(preparer, { companyId, q: 'no such words here' });
    expect(none.entries).toHaveLength(0);
  });

  it('follows the Audit log access rules', async () => {
    await expect(companyHistory(outsider, companyId)).rejects.toThrow();
    await expect(companyLog(outsider, companyId, 10)).rejects.toThrow();
  });
});
