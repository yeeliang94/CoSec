import 'dotenv/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { closeDatabase, db, writerDb } from '../src/server/db';
import * as s from '../src/server/schema';
import { defaultPreferences } from '../src/domain/model';
import {
  accountsMarkdown,
  localAccountFiles,
  parseAccountsMarkdown,
  syncLocalAccounts,
  type LocalAccount,
} from '../src/server/local-accounts';

// Fictional accounts only. A unique tag keeps these rows apart from anything else in the test db.
const tag = randomUUID().slice(0, 8);
const dir = mkdtempSync(join(tmpdir(), 'cosec-accounts-'));
const files = { dir, markdown: join(dir, 'ACCOUNTS.md'), json: join(dir, 'accounts.json') };
const original = 'original-password-1';
const account = (key: string, email: string): LocalAccount => ({
  key,
  email,
  password: original,
  id: randomUUID(),
});
const owner = account('owner', `owner-${tag}@cosec.local`);
const reviewer = account('reviewer', `reviewer-${tag}@cosec.local`);
// A real staff account that happens to use the sample domain; the seed did not create it.
const staff = account('staff', `staff-${tag}@cosec.local`);
const samples = [owner, reviewer];

async function passwordWorks(id: string, password: string) {
  const [row] = await db
    .select({ hash: s.account.password })
    .from(s.account)
    .where(and(eq(s.account.userId, id), eq(s.account.providerId, 'credential')));
  return verifyPassword({ hash: row.hash!, password });
}
async function setStoredPassword(id: string, password: string) {
  await writerDb
    .update(s.account)
    .set({ password: await hashPassword(password) })
    .where(eq(s.account.userId, id));
}
const readJson = (): LocalAccount[] => JSON.parse(readFileSync(files.json, 'utf8'));
const writeList = (accounts: LocalAccount[]) =>
  writeFileSync(files.markdown, accountsMarkdown(accounts));

beforeAll(async () => {
  const now = new Date();
  for (const p of [...samples, staff]) {
    await writerDb.insert(s.user).values({
      id: p.id,
      name: `Sync test ${p.key}`,
      email: p.email,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
      capabilities: [],
      companyIds: [],
      preferences: defaultPreferences,
      active: true,
    });
    await writerDb.insert(s.account).values({
      id: randomUUID(),
      userId: p.id,
      accountId: p.id,
      providerId: 'credential',
      password: await hashPassword(original),
      createdAt: now,
      updatedAt: now,
    });
  }
});
// Each test starts from the state the seed leaves: both files list the samples as created.
beforeEach(async () => {
  for (const p of [...samples, staff]) await setStoredPassword(p.id, original);
  writeFileSync(files.json, JSON.stringify(samples, null, 2));
  writeList(samples);
});
afterAll(async () => {
  const ids = [...samples, staff].map((p) => p.id);
  await writerDb.delete(s.auditEvents).where(inArray(s.auditEvents.subjectId, ids));
  await writerDb.delete(s.user).where(inArray(s.user.id, ids));
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

describe('sample account sign-in list', () => {
  it('reads the list the seed writes, with any dash as separator, and hides unreadable lines', () => {
    const text =
      accountsMarkdown([owner]) +
      `- reviewer: ${reviewer.email} – en dash password\n` +
      `- other: other@cosec.local - has spaces inside  \n` +
      `- broken line secret-password\n`;
    const { entries, problems } = parseAccountsMarkdown(text);
    expect(entries).toEqual([
      { key: 'owner', email: owner.email, password: original },
      { key: 'reviewer', email: reviewer.email, password: 'en dash password' },
      { key: 'other', email: 'other@cosec.local', password: 'has spaces inside' },
    ]);
    expect(problems).toEqual([expect.stringMatching(/^Could not read line \d+\./)]);
    expect(problems[0]).not.toContain('secret');
  });

  it('places a throwaway database list beside that database', () => {
    expect(localAccountFiles('.local/cosec.db').markdown).toMatch(/\.local[\\/]ACCOUNTS\.md$/);
    expect(localAccountFiles('/tmp/x/check.db').json).toMatch(/check\.accounts\.json$/);
  });

  it('does nothing when no password changed', async () => {
    const before = readFileSync(files.json, 'utf8');
    expect(await syncLocalAccounts(files)).toEqual({ changed: [], problems: [] });
    expect(readFileSync(files.json, 'utf8')).toBe(before);
    expect(await passwordWorks(owner.id, original)).toBe(true);
  });

  it('applies an edited password, signs the account out and updates accounts.json', async () => {
    await writerDb.insert(s.session).values({
      id: randomUUID(),
      token: randomUUID(),
      userId: owner.id,
      expiresAt: new Date(Date.now() + 3_600_000),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    writeList([{ ...owner, password: 'a brand new password' }, reviewer]);
    expect(await syncLocalAccounts(files)).toEqual({ changed: ['owner'], problems: [] });
    expect(await passwordWorks(owner.id, 'a brand new password')).toBe(true);
    expect(await db.select().from(s.session).where(eq(s.session.userId, owner.id))).toHaveLength(0);
    expect(readJson().map((a) => a.password)).toEqual(['a brand new password', original]);
    const events = await db
      .select()
      .from(s.auditEvents)
      .where(eq(s.auditEvents.subjectId, owner.id));
    const event = events.find((e) => e.action === 'user.password_set_from_file');
    expect(event?.actorId).toBe('system');
    // Listed with other user changes when the Audit log is filtered by record type.
    expect(event?.entityType).toBe('user');
  });

  it('keeps a password set on the Settings page when the file was not edited', async () => {
    await setStoredPassword(owner.id, 'set on the settings page');
    expect(await syncLocalAccounts(files)).toEqual({ changed: [], problems: [] });
    expect(await passwordWorks(owner.id, 'set on the settings page')).toBe(true);
  });

  it('refuses a short password, keeps the old one and leaves the file as typed', async () => {
    const typed = accountsMarkdown([owner, { ...reviewer, password: 'short' }]);
    writeFileSync(files.markdown, typed);
    const result = await syncLocalAccounts(files);
    expect(result.changed).toEqual([]);
    expect(result.problems).toEqual([
      expect.stringMatching(/^reviewer: the password must be 12 to 128 characters/),
    ]);
    expect(await passwordWorks(reviewer.id, original)).toBe(true);
    expect(readFileSync(files.markdown, 'utf8')).toBe(typed);
  });

  it('skips a line whose account no longer matches and still applies the others', async () => {
    // The reviewer's account no longer matches, as after an email change on the Settings page.
    writeFileSync(files.json, JSON.stringify([owner, { ...reviewer, id: randomUUID() }], null, 2));
    writeList([
      { ...owner, password: 'a brand new password' },
      { ...reviewer, password: 'another new password' },
    ]);
    const result = await syncLocalAccounts(files);
    expect(result.changed).toEqual(['owner']);
    expect(result.problems).toEqual([expect.stringContaining('no account uses')]);
    expect(await passwordWorks(reviewer.id, original)).toBe(true);
    expect(readJson().map((a) => a.password)).toEqual(['a brand new password', original]);
  });

  it('never changes an account the seed did not create, even on the sample domain', async () => {
    writeList([...samples, { ...staff, password: 'staff takeover attempt' }]);
    const result = await syncLocalAccounts(files);
    expect(result.changed).toEqual([]);
    expect(result.problems).toEqual([expect.stringContaining('is not a sample account')]);
    expect(await passwordWorks(staff.id, original)).toBe(true);
  });

  it('uses only the first line when an account is listed twice', async () => {
    writeList([
      { ...owner, password: 'first edited password' },
      { ...owner, password: 'second edited password' },
    ]);
    const result = await syncLocalAccounts(files);
    expect(result.changed).toEqual(['owner']);
    expect(result.problems).toEqual([expect.stringContaining('listed twice')]);
    expect(await passwordWorks(owner.id, 'first edited password')).toBe(true);
    expect(readJson()[0].password).toBe('first edited password');
  });

  it('changes nothing when accounts.json is unreadable or not a list', async () => {
    writeList([{ ...owner, password: 'a brand new password' }]);
    for (const bad of ['{}', 'not json', '[{"key":"owner"}]']) {
      writeFileSync(files.json, bad);
      const result = await syncLocalAccounts(files);
      expect(result.changed).toEqual([]);
      expect(result.problems).toEqual([expect.stringContaining('missing or unreadable')]);
    }
    expect(await passwordWorks(owner.id, original)).toBe(true);
  });

  it('does nothing when the list is missing', async () => {
    const missing = { ...files, markdown: join(dir, 'none.md') };
    expect(await syncLocalAccounts(missing)).toEqual({ changed: [], problems: [] });
  });
});
