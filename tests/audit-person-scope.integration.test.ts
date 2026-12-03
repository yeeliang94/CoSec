import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import { closeDatabase, writerDb } from '../src/server/db';
import * as s from '../src/server/schema';
import { createCompany } from '../src/server/repository';
import { changePerson } from '../src/server/records/people';
import { queryAudit } from '../src/server/records/audit';
import { defaultPreferences, ROLE_CAPABILITIES, type Actor } from '../src/domain/model';

const tag = randomBytes(4).toString('hex');
const companyId = randomUUID();
const actor = (name: string): Actor => ({
  id: randomUUID(),
  name: `${name} (test)`,
  email: `aps-${name.toLowerCase()}-${tag}@example.invalid`,
  capabilities: ROLE_CAPABILITIES.user,
  companyIds: [],
  preferences: defaultPreferences,
});
const preparer = actor('Preparer');
// Can manage people, but has no access to the company the person ends up linked to.
const outsider = actor('Outsider');
// Creates a person, then loses the right to manage people. Has no access to the company.
const creator = actor('Creator');

const company = (id: string) => ({
  id,
  name: `Audit Scope ${id.slice(0, 8)} Sdn. Bhd.`,
  registrationNumber: `2026${id.slice(0, 8)}`,
  incorporationDate: '2026-01-15',
  financialYearEnd: '12-31',
  legalStatus: 'Existing' as const,
  engagementStatus: 'Active' as const,
  address: '1 Jalan Ujian',
  industry: 'J',
  activity: '',
  verification: 'Unverified' as const,
  sourceEvidenceId: null,
  revision: 1,
});

beforeAll(async () => {
  for (const a of [preparer, outsider, creator])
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
});
afterAll(() => closeDatabase());

describe('audit rows about a person', () => {
  it('follow the person into their company once linked', async () => {
    const person = await changePerson(preparer, {
      action: 'create',
      requestId: randomUUID(),
      fullName: `Scoped Person ${tag} (fictional)`,
    });
    const created = { entityId: person.id, action: 'person.created' };
    const own = await changePerson(creator, {
      action: 'create',
      requestId: randomUUID(),
      fullName: `Own Person ${tag} (fictional)`,
    });
    const ownCreated = { entityId: own.id, action: 'person.created' };

    // Unlinked, the person is open only to their creator, and so are the rows about them.
    expect((await queryAudit(preparer, created)).entries).toHaveLength(1);
    expect((await queryAudit(outsider, created)).entries).toHaveLength(0);
    expect((await queryAudit(creator, ownCreated)).entries).toHaveLength(1);

    await createCompany(
      preparer,
      [{ personId: person.id, role: 'director', startDate: '2026-01-15' }],
      company(companyId),
    );
    await createCompany(
      creator,
      [{ personId: own.id, role: 'director', startDate: '2026-01-15' }],
      company(randomUUID()),
    );
    creator.capabilities = creator.capabilities.filter((c) => c !== 'manage_people');
    preparer.companyIds = [companyId];

    expect((await queryAudit(outsider, created)).entries).toHaveLength(0);
    expect((await queryAudit(preparer, created)).entries).toHaveLength(1);
    expect((await queryAudit(creator, ownCreated)).entries).toHaveLength(0);
  });
});

describe("rows carrying an unlinked person's particulars", () => {
  it('show only to someone who may open that person', async () => {
    const person = await changePerson(preparer, {
      action: 'create',
      requestId: randomUUID(),
      fullName: `Unlinked Person ${tag} (fictional)`,
      email: `unlinked-${tag}@example.invalid`,
    });
    const updated = await changePerson(preparer, {
      action: 'update',
      id: person.id,
      expectedRevision: person.revision,
      requestId: randomUUID(),
      fullName: `Unlinked Person ${tag} Corrected (fictional)`,
      reason: 'Spelling',
    });
    await changePerson(preparer, {
      action: 'set_other_directorships',
      id: person.id,
      expectedRevision: updated.revision,
      requestId: randomUUID(),
      directorships: [{ companyName: 'Elsewhere Sdn. Bhd.', appointedOn: null, ceasedOn: null }],
      reason: 'Declared',
    });
    const about = { entityId: person.id };
    expect((await queryAudit(preparer, about)).entries.map((e) => e.action).sort()).toEqual([
      'person.created',
      'person.other_directorships_set',
      'person.updated',
    ]);
    // The outsider manages people too, but cannot open this person: no row, and no search hit.
    expect((await queryAudit(outsider, about)).entries).toHaveLength(0);
    expect((await queryAudit(outsider, { q: 'person updated' })).entries).not.toContainEqual(
      expect.objectContaining({ entityId: person.id }),
    );
  });
});

describe('searching the whole audit log', () => {
  it('matches the action as read, who did it and the company, within what the actor may see', async () => {
    const person = await changePerson(preparer, {
      action: 'create',
      requestId: randomUUID(),
      fullName: `Searched Person ${tag} (fictional)`,
    });
    const own = { entityId: person.id };
    expect((await queryAudit(preparer, { ...own, q: 'person created' })).entries).toHaveLength(1);
    expect((await queryAudit(preparer, { ...own, q: 'PREPARER (test)' })).entries).toHaveLength(1);
    expect((await queryAudit(preparer, { ...own, q: 'archived' })).entries).toHaveLength(0);

    // A company name matches only on the actor's own companies, and visibility still applies.
    const name = `Audit Scope ${companyId.slice(0, 8)}`;
    const found = (await queryAudit(preparer, { q: name })).entries;
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((entry) => entry.companyId === companyId)).toBe(true);
    expect((await queryAudit(outsider, { q: name })).entries).toHaveLength(0);
  });
});
